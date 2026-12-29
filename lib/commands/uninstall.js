import { existsSync, readFileSync, readdirSync, rmSync, rmdirSync, unlinkSync, statSync } from 'fs';
import { projectPath } from '../installer/project-path.js';
import { dirname, join, relative, resolve, sep } from 'path';
import { checkExistingInstallation } from '../installer/validator.js';
import { reportInvalidState } from '../installer/validator.js';
import { loadManifest, fileStatus } from '../installer/manifest.js';
import { ENGINES } from '../installer/detector.js';
import { getWritableFolders } from '../installer/policy.js';

export function isEntryFile(relPath, engines = ENGINES) {
  const norm = String(relPath).replace(/\\/g, '/');
  if (norm === '.gitignore') return true;
  return engines.some(e => e.entryFile && e.entryFile.replace(/\\/g, '/') === norm);
}

// Runtime metadata changes during normal use, even without user edits.
function isRuntimeFile(path) {
  return ['.reversa/state.json', '.reversa/version', '.reversa/_config/manifest.yaml',
    '.reversa/_config/files-manifest.json'].includes(path.replace(/\\/g, '/'));
}

export function hasModifiedUnderReversa(modifiedFiles) {
  return modifiedFiles.some(f => f.replace(/\\/g, '/').startsWith('.reversa/'));
}

// Limpa .reversa/ no uninstall. Sem arquivo modificado pelo usuário lá dentro,
// a pasta sai inteira. Com algum, só eles ficam: os demais arquivos (inclusive
// os gerados sem registro, como _config/files-manifest.json) são apagados, assim
// como as pastas que ficarem vazias. Retorna os caminhos mantidos.
export function cleanupReversaDir(projectRoot, modifiedFiles) {
  const reversaDir = join(projectRoot, '.reversa');
  if (!existsSync(reversaDir)) return { removed: false, kept: [] };
  const keep = new Set(modifiedFiles
    .map(f => f.replace(/\\/g, '/').replace(/\/+$/, ''))
    .filter(f => f.startsWith('.reversa/') && !isRuntimeFile(f)));
  const kept = [];
  if (keep.size > 0) pruneExcept(reversaDir, '.reversa', keep, kept);
  if (kept.length === 0) {
    rmSync(reversaDir, { recursive: true, force: true });
    return { removed: true, kept };
  }
  return { removed: false, kept };
}

function pruneExcept(absDir, relDir, keep, kept) {
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    const abs = join(absDir, entry.name);
    const rel = `${relDir}/${entry.name}`;
    if (keep.has(rel)) {
      kept.push(rel);
    } else if (entry.isDirectory()) {
      pruneExcept(abs, rel, keep, kept);
      if (readdirSync(abs).length === 0) rmdirSync(abs);
    } else {
      unlinkSync(abs);
    }
  }
}

export function classifyCreatedFiles(projectRoot, createdFiles, manifest) {
  const toRemove = [];
  const modifiedFiles = [];

  for (const relPath of createdFiles) {
    const norm = relPath.replace(/\\/g, '/');
    const hash = manifest[relPath] ?? manifest[norm];
    if (hash) {
      const status = fileStatus(projectRoot, relPath, hash);
      if (status === 'modified') {
        modifiedFiles.push(relPath);
        continue;
      }
      const absPath = join(projectRoot, relPath);
      if (existsSync(absPath)) toRemove.push(relPath);
      continue;
    }

    const prefix = norm.endsWith('/') ? norm : `${norm}/`;
    const children = Object.entries(manifest).filter(([key]) => key.replace(/\\/g, '/').startsWith(prefix));
    if (children.length > 0) {
      const anyModified = children.some(([key, originalHash]) => fileStatus(projectRoot, key, originalHash) === 'modified');
      if (anyModified) {
        modifiedFiles.push(relPath);
        continue;
      }
    }

    const absPath = join(projectRoot, relPath);
    if (existsSync(absPath)) toRemove.push(relPath);
  }

  return { toRemove, modifiedFiles };
}

export default async function uninstall(args) {
  const { default: chalk } = await import('chalk');
  const { default: inquirer } = await import('inquirer');

  const projectRoot = resolve(process.cwd());

  console.log(chalk.bold('\n  Reversa: Uninstall\n'));

  const existing = checkExistingInstallation(projectRoot);
  if (existing.invalid) return reportInvalidState(existing, chalk);
  if (!existing.installed) {
    console.log(chalk.yellow('  Reversa is not installed in this directory.\n'));
    return;
  }

  const state = existing.state;
  const createdFiles = Array.isArray(state.created_files) ? state.created_files : [];
  const outputFolder = state.output_folder ?? '_reversa_sdd';

  // Classificar arquivos via manifest
  const manifest = loadManifest(projectRoot) ?? {};
  const trackedFiles = new Set(Object.keys(manifest).filter(file =>
    typeof manifest[file] === 'string' && /^[a-f0-9]{64}$/.test(manifest[file])
  ));
  const toRemove = [];
  const modifiedFiles = [];
  const leftovers = new Map();

  function reportLeftovers() {
    const count = leftovers.size;
    console.log(chalk.yellow(`\n  Uninstall incomplete. Found ${count} leftover${count === 1 ? '' : 's'}.`));
    for (const [file, reason] of leftovers) console.log(chalk.yellow(`    →  ${file} (${reason})`));
    console.log(chalk.yellow('  Kept .reversa/state.json. Check the paths and .reversa/_config/files-manifest.json before retrying.\n'));
  }

  const directories = new Set();
  const candidates = new Set();
  for (const relPath of createdFiles) {
    const path = projectPath(projectRoot, relPath);
    if (!path) {
      leftovers.set(relPath, 'unsafe path');
      continue;
    }
    if (!existsSync(path)) continue;
    if (statSync(path).isDirectory()) {
      // Skills are recorded as directories, but only their files have hashes.
      for (const file of trackedFiles) {
        const child = projectPath(projectRoot, file);
        if (!child?.startsWith(path + sep)) continue;
        candidates.add(file);
        for (let dir = dirname(child); dir !== dirname(path); dir = dirname(dir)) {
          directories.add(dir);
        }
      }
      if (!directories.has(path)) leftovers.set(relPath, 'no tracked files');
    } else if (trackedFiles.has(relPath)) {
      candidates.add(relPath);
    } else {
      leftovers.set(relPath, 'missing or invalid hash');
    }
  }
  // The installer also tracks state.json. Only remove it with .reversa/ after a complete uninstall.
  const statePath = join(projectRoot, '.reversa', 'state.json');
  for (const file of candidates) {
    const path = projectPath(projectRoot, file);
    if (!path) {
      leftovers.set(file, 'unsafe path');
      continue;
    }
    // Runtime markers (state.json, version, manifests) never hold the uninstall; .reversa/ cleanup removes them.
    if (path === statePath || isRuntimeFile(file)) continue;
    const status = fileStatus(projectRoot, relative(projectRoot, path), manifest[file]);
    if (status === 'modified') modifiedFiles.push(file);
    if (status === 'intact') toRemove.push(file);
  }

  // Report modified files even when there is nothing safe to remove.
  if (modifiedFiles.length > 0) {
    console.log(chalk.yellow(`\n  ${modifiedFiles.length} file(s) modified by you will be kept:`));
    modifiedFiles.forEach(f => console.log(chalk.gray(`    ✎  ${f}`)));
  }
  if (leftovers.size && !toRemove.length && !directories.size) return reportLeftovers();

  // Separar em categorias para exibição
  const skillEntries = toRemove.filter(f => f.replace(/\\/g, '/').includes('skills'));
  const entryFiles = toRemove.filter(f => isEntryFile(f));
  const otherFiles   = toRemove.filter(f => !skillEntries.includes(f) && !entryFiles.includes(f));

  console.log('  Files to be removed:\n');

  if (entryFiles.length > 0) {
    console.log(chalk.bold('  Entry files:'));
    entryFiles.forEach(f => console.log(chalk.red(`    ✗  ${f}`)));
  }
  if (skillEntries.length > 0) {
    const skillDirs = [...new Set(skillEntries.map(f =>
      f.replace(/\\/g, '/').split('/').slice(0, 3).join('/')
    ))];
    console.log(chalk.bold(`\n  Skills:`));
    skillDirs.forEach(d => console.log(chalk.red(`    ✗  ${d}/`)));
  }
  if (otherFiles.length > 0) {
    console.log(chalk.bold('\n  Other:'));
    otherFiles.forEach(f => console.log(chalk.red(`    ✗  ${f}`)));
  }

  console.log(chalk.bold('\n  Folders:'));
  if (leftovers.size) {
    console.log(chalk.yellow('    →  .reversa/  (kept for retry)'));
  } else if (hasModifiedUnderReversa(modifiedFiles)) {
    console.log(chalk.yellow('    ✎  .reversa/  (only the files with changes are kept)'));
  } else {
    console.log(chalk.red('    ✗  .reversa/'));
  }

  const outputDir = projectPath(projectRoot, outputFolder);
  if (!outputDir) console.warn('  Skipping unsafe output folder.');
  const hasOutputDir = !leftovers.size && outputDir && existsSync(outputDir) && statSync(outputDir).isDirectory();
  const writeableFolders = getWritableFolders({
    outputFolder,
    forwardFolder: state.forward_folder ?? '_reversa_forward',
  }).filter(f => f !== '.reversa/');
  for (const folder of writeableFolders) {
    const rel = folder.replace(/\/$/, '');
    if (!existsSync(join(projectRoot, rel))) continue;
    if (rel === outputFolder && hasOutputDir) console.log(chalk.yellow(`    ?  ${folder}  (asked separately)`));
    else console.log(chalk.yellow(`    ?  ${folder}  (kept)`));
  }

  console.log('');

  // Confirmação explícita
  const { confirmed } = await inquirer.prompt([{
    prefix: '',
    type: 'input',
    name: 'confirmed',
    message: `\nType ${chalk.red('"remove"')} to confirm uninstallation:`,
    validate: (v) => v === 'remove' || 'Type exactly "remove" to confirm.',
  }]);

  if (confirmed !== 'remove') {
    console.log(chalk.gray('\n  Uninstallation cancelled.\n'));
    return;
  }

  let removed = 0;
  let errors = 0;

  for (const relPath of toRemove) {
    const absPath = projectPath(projectRoot, relPath);
    try {
      const status = absPath && fileStatus(projectRoot, relative(projectRoot, absPath), manifest[relPath]);
      if (status === 'intact') {
        unlinkSync(absPath);
        removed++;
      } else if (status !== 'missing') {
        leftovers.set(relPath, 'path or contents changed');
      }
    } catch {
      console.error(chalk.red(`    Error removing: ${relPath}`));
      leftovers.set(relPath, 'removal failed');
    }
  }

  for (const dir of [...directories].sort((a, b) => b.length - a.length)) {
    if (projectPath(projectRoot, relative(projectRoot, dir)) !== dir) continue;
    try { rmdirSync(dir); } catch { /* Keep non-empty directories. */ }
  }

  // Recursive cleanup could erase skipped entries or the state needed for a retry.
  if (leftovers.size) return reportLeftovers();

  // Remover .reversa/ por inteiro, salvo os arquivos modificados pelo usuário
  const reversaDir = projectPath(projectRoot, '.reversa');
  try {
    if (reversaDir && existsSync(reversaDir)) {
      const reversa = cleanupReversaDir(projectRoot, modifiedFiles);
      if (reversa.removed) {
        removed++;
      } else if (reversa.kept.length > 0) {
        console.log(chalk.gray(`  → .reversa/ kept with only the ${reversa.kept.length} file(s) with changes.`));
      }
    }
  } catch {
    console.error(chalk.red('    Error removing .reversa/'));
    errors++;
  }

  // Pasta de saída — perguntar separadamente
  if (hasOutputDir) {
    console.log('');
    const { removeOutput } = await inquirer.prompt([{
      prefix: '',
      type: 'confirm',
      name: 'removeOutput',
      message: `\nAlso remove the specifications folder ${chalk.cyan(outputFolder + '/')}?`,
      default: false,
    }]);
    if (removeOutput && projectPath(projectRoot, outputFolder) === outputDir) {
      try {
        rmSync(outputDir, { recursive: true, force: true });
        console.log(chalk.red(`  ✗  ${outputFolder}/ removed.`));
      } catch {
        console.error(chalk.red(`  Error removing ${outputFolder}/`));
      }
    } else {
      console.log(chalk.gray(`  → ${outputFolder}/ kept.`));
    }
  }

  console.log('');
  if (errors === 0) {
    console.log(chalk.hex('#ffa203')('  Reversa removed successfully.\n'));
  } else {
    console.log(chalk.yellow(`  Completed with ${errors} error(s). Check the files above.\n`));
  }
}
