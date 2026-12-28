import { existsSync, readdirSync, rmSync, rmdirSync, unlinkSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { checkExistingInstallation } from '../installer/validator.js';
import { loadManifest, fileStatus } from '../installer/manifest.js';
import { ENGINES } from '../installer/detector.js';
import { getWritableFolders } from '../installer/policy.js';

export function isEntryFile(relPath, engines = ENGINES) {
  const norm = String(relPath).replace(/\\/g, '/');
  if (norm === '.gitignore') return true;
  return engines.some(e => e.entryFile && e.entryFile.replace(/\\/g, '/') === norm);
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
    .filter(f => f.startsWith('.reversa/')));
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

export default async function uninstall(args) {
  const { default: chalk } = await import('chalk');
  const { default: inquirer } = await import('inquirer');

  const projectRoot = resolve(process.cwd());

  console.log(chalk.bold('\n  Reversa: Uninstall\n'));

  const existing = checkExistingInstallation(projectRoot);
  if (!existing.installed) {
    console.log(chalk.yellow('  Reversa is not installed in this directory.\n'));
    return;
  }

  const state = existing.state;
  const createdFiles = state.created_files ?? [];
  const outputFolder = state.output_folder ?? '_reversa_sdd';

  // Classificar arquivos via manifest
  const manifest = loadManifest(projectRoot);
  const { toRemove, modifiedFiles } = classifyCreatedFiles(projectRoot, createdFiles, manifest);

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
  if (hasModifiedUnderReversa(modifiedFiles)) {
    console.log(chalk.yellow('    ✎  .reversa/  (only the files modified by you are kept)'));
  } else {
    console.log(chalk.red('    ✗  .reversa/'));
  }

  const writeableFolders = getWritableFolders({
    outputFolder,
    forwardFolder: state.forward_folder ?? '_reversa_forward',
  }).filter(f => f !== '.reversa/');
  const outputDir = join(projectRoot, outputFolder);
  const hasOutputDir = existsSync(outputDir);
  for (const folder of writeableFolders) {
    const rel = folder.replace(/\/$/, '');
    if (!existsSync(join(projectRoot, rel))) continue;
    if (rel === outputFolder) console.log(chalk.yellow(`    ?  ${folder}  (asked separately)`));
    else console.log(chalk.yellow(`    ?  ${folder}  (kept)`));
  }

  // Warn about modified files
  if (modifiedFiles.length > 0) {
    console.log(chalk.yellow(`\n  ${modifiedFiles.length} file(s) modified by you will be kept:`));
    modifiedFiles.forEach(f => console.log(chalk.gray(`    ✎  ${f}`)));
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
    const absPath = join(projectRoot, relPath);
    try {
      if (existsSync(absPath)) {
        if (statSync(absPath).isDirectory()) {
          rmSync(absPath, { recursive: true, force: true });
        } else {
          unlinkSync(absPath);
        }
        removed++;
      }
    } catch {
      console.error(chalk.red(`    Error removing: ${relPath}`));
      errors++;
    }
  }

  // Remover .reversa/ por inteiro, salvo os arquivos modificados pelo usuário
  try {
    const reversa = cleanupReversaDir(projectRoot, modifiedFiles);
    if (reversa.removed) {
      removed++;
    } else if (reversa.kept.length > 0) {
      console.log(chalk.gray(`  → .reversa/ kept with only the ${reversa.kept.length} file(s) modified by you.`));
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
    if (removeOutput) {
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
