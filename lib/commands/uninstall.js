import { existsSync, lstatSync, readdirSync, rmSync, rmdirSync, unlinkSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { checkExistingInstallation } from '../installer/validator.js';
import { loadManifest, fileStatus } from '../installer/manifest.js';

// Runtime metadata changes during normal use, even without user edits.
function isRuntimeFile(path) {
  return ['.reversa/state.json', '.reversa/version', '.reversa/_config/manifest.yaml',
    '.reversa/_config/files-manifest.json'].includes(path.replace(/\\/g, '/'));
}

export function hasModifiedUnderReversa(modifiedFiles) {
  return modifiedFiles.some(f => f.replace(/\\/g, '/').startsWith('.reversa/'));
}

// Walk the actual tree, including templates added after the original installation.
// A manifest entry is proof of ownership only while the file is unchanged.
export function cleanupReversaDir(projectRoot, modifiedFiles, manifest = loadManifest(projectRoot)) {
  const root = join(projectRoot, '.reversa');
  if (!existsSync(root)) return { removed: false, kept: [] };
  if (!lstatSync(root).isDirectory()) return { removed: false, kept: ['.reversa'] };

  const keep = new Set(modifiedFiles.map(file => file.replace(/\\/g, '/')));
  const kept = [];
  function prune(dir, relDir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, entry.name);
      const rel = `${relDir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (keep.has(rel)) kept.push(rel);
        else prune(abs, rel);
        continue;
      }
      const hash = manifest?.[rel] ?? manifest?.[join(relDir, entry.name)];
      if (isRuntimeFile(rel) || (entry.isFile() && !keep.has(rel) && hash &&
          fileStatus(projectRoot, rel, hash) === 'intact')) {
        unlinkSync(abs);
      } else {
        kept.push(rel);
      }
    }
    try {
      rmdirSync(dir);
      return true;
    } catch (err) {
      if (err.code !== 'ENOTEMPTY' && err.code !== 'EEXIST') throw err;
      return false;
    }
  }
  return { removed: prune(root, '.reversa'), kept };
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
  const createdFiles = (state.created_files ?? []).map(path => path.replaceAll('\\', '/'));
  const outputFolder = state.output_folder ?? '_reversa_sdd';

  // Classificar arquivos via manifest
  const manifest = loadManifest(projectRoot) ?? {};
  const toRemove = [];
  const modifiedFiles = [];

  for (const relPath of createdFiles) {
    const hash = manifest[relPath];
    if (hash && !isRuntimeFile(relPath)) {
      const status = fileStatus(projectRoot, relPath, hash);
      if (status === 'modified') {
        modifiedFiles.push(relPath);
        continue; // será tratado separadamente
      }
    }
    // Internal files are removed only by the manifest-aware traversal after confirmation.
    if (/^\.reversa(?:[\\/]|$)/.test(relPath)) continue;
    const absPath = join(projectRoot, relPath);
    if (existsSync(absPath)) toRemove.push(relPath);
  }

  // Separar em categorias para exibição
  const skillEntries = toRemove.filter(f => f.replace(/\\/g, '/').includes('skills'));
  const entryFiles   = toRemove.filter(f =>
    ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.cursorrules', '.windsurfrules', '.gitignore']
      .some(name => f.endsWith(name))
  );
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
    console.log(chalk.yellow('    ✎  .reversa/  (modified and untracked files are kept)'));
  } else {
    console.log(chalk.gray('    ·  .reversa/  (untracked files are kept)'));
  }

  const outputDir = join(projectRoot, outputFolder);
  const hasOutputDir = existsSync(outputDir);
  if (hasOutputDir) {
    console.log(chalk.yellow(`    ?  ${outputFolder}/  (asked separately)`));
  }

  // Warn about modified files
  if (modifiedFiles.length > 0) {
    console.log(chalk.yellow(`\n  ${modifiedFiles.length} file(s) with changes will be kept:`));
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

  // Remover marcadores de execução e arquivos intactos, depois as pastas vazias.
  try {
    const reversa = cleanupReversaDir(projectRoot, modifiedFiles, manifest);
    if (reversa.removed) {
      removed++;
    } else if (reversa.kept.length > 0) {
      console.log(chalk.gray(`  → .reversa/ kept with ${reversa.kept.length} modified or untracked file(s).`));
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
