import { existsSync, readdirSync, rmdirSync, rmSync, unlinkSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { checkExistingInstallation } from '../installer/validator.js';
import { loadManifest, fileStatus } from '../installer/manifest.js';
import { toPosix, isSafeFolderName, isInsideProject } from '../utils/paths.js';

// Lista os arquivos de um diretório, relativos à raiz do projeto, sem seguir links
function filesUnder(projectRoot, relDir) {
  const out = [];
  const walk = (rel) => {
    for (const entry of readdirSync(join(projectRoot, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else out.push(child);
    }
  };
  walk(relDir);
  return out;
}

// Decide o que o uninstall remove. Só entra o que fica dentro do projeto, que o
// Reversa rastreia e que não foi modificado; arquivos não rastreados dentro das
// pastas de skill são preservados.
export function planUninstall(projectRoot, state, manifest) {
  const toRemove = [];      // arquivos (relativos, com `/`)
  const dirs = [];          // diretórios rastreados, removidos só se ficarem vazios
  const modifiedFiles = [];
  const keptUntracked = [];
  const rejected = [];      // caminhos fora do projeto ou inválidos

  const classify = (rel) => {
    const hash = manifest[rel];
    if (hash && fileStatus(projectRoot, rel, hash) === 'modified') {
      modifiedFiles.push(rel);
      return;
    }
    if (!toRemove.includes(rel)) toRemove.push(rel);
  };

  for (const raw of state.created_files ?? []) {
    const rel = toPosix(raw).replace(/\/+$/, '');
    if (!rel || !isInsideProject(projectRoot, rel)) {
      rejected.push(raw);
      continue;
    }
    const abs = join(projectRoot, rel);
    if (!existsSync(abs)) continue;
    if (statSync(abs).isDirectory()) {
      dirs.push(rel);
      for (const file of filesUnder(projectRoot, rel)) {
        if (manifest[file]) classify(file);
        else keptUntracked.push(file);
      }
    } else {
      classify(rel);
    }
  }

  const outputFolder = state.output_folder ?? '_reversa_sdd';
  const outputValid = isSafeFolderName(outputFolder) && isInsideProject(projectRoot, outputFolder);
  if (!outputValid) rejected.push(outputFolder);

  return { toRemove, dirs, modifiedFiles, keptUntracked, rejected, outputFolder, outputValid };
}

// Remove os arquivos do plano, conferindo o hash de novo (o usuário pode ter
// editado algo enquanto o prompt esperava), e depois os diretórios vazios.
export function executeUninstall(projectRoot, plan, manifest) {
  let removed = 0;
  const errors = [];
  const keptLate = [];

  for (const rel of plan.toRemove) {
    const abs = join(projectRoot, rel);
    try {
      if (!existsSync(abs) || !isInsideProject(projectRoot, abs)) continue;
      const hash = manifest[rel];
      if (hash && fileStatus(projectRoot, rel, hash) === 'modified') {
        keptLate.push(rel);
        continue;
      }
      if (statSync(abs).isDirectory()) continue;
      unlinkSync(abs);
      removed++;
    } catch {
      errors.push(rel);
    }
  }

  // Diretórios mais profundos primeiro; só os que ficaram vazios
  const allDirs = new Set();
  for (const d of plan.dirs) {
    allDirs.add(d);
    for (const f of [...plan.toRemove, ...plan.keptUntracked, ...plan.modifiedFiles]) {
      if (!f.startsWith(d + '/')) continue;
      const parts = f.slice(d.length + 1).split('/').slice(0, -1);
      for (let i = 1; i <= parts.length; i++) allDirs.add(`${d}/${parts.slice(0, i).join('/')}`);
    }
  }
  for (const d of [...allDirs].sort((a, b) => b.length - a.length)) {
    const abs = join(projectRoot, d);
    try {
      if (existsSync(abs) && isInsideProject(projectRoot, abs) && readdirSync(abs).length === 0) {
        rmdirSync(abs);
      }
    } catch { /* mantém */ }
  }

  return { removed, errors, keptLate };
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
  const manifest = loadManifest(projectRoot);
  const plan = planUninstall(projectRoot, state, manifest);
  const { toRemove, modifiedFiles, keptUntracked, rejected, outputFolder, outputValid } = plan;

  // Separar em categorias para exibição
  const skillEntries = toRemove.filter(f => f.includes('skills'));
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
    const skillDirs = [...new Set(skillEntries.map(f => f.split('/').slice(0, 3).join('/')))];
    console.log(chalk.bold(`\n  Skills:`));
    skillDirs.forEach(d => console.log(chalk.red(`    ✗  ${d}/`)));
  }
  if (otherFiles.length > 0) {
    console.log(chalk.bold('\n  Other:'));
    otherFiles.forEach(f => console.log(chalk.red(`    ✗  ${f}`)));
  }

  console.log(chalk.bold('\n  Folders:'));
  console.log(chalk.red('    ✗  .reversa/'));

  const outputDir = join(projectRoot, outputFolder);
  const hasOutputDir = outputValid && existsSync(outputDir);
  if (hasOutputDir) {
    console.log(chalk.yellow(`    ?  ${outputFolder}/  (asked separately)`));
  }

  if (rejected.length > 0) {
    console.log(chalk.yellow(`\n  ${rejected.length} path(s) in state.json point outside the project or are invalid and will be ignored:`));
    rejected.forEach(f => console.log(chalk.gray(`    !  ${f}`)));
  }

  // Warn about modified files
  if (modifiedFiles.length > 0) {
    console.log(chalk.yellow(`\n  ${modifiedFiles.length} file(s) modified by you will be kept:`));
    modifiedFiles.forEach(f => console.log(chalk.gray(`    ✎  ${f}`)));
  }
  if (keptUntracked.length > 0) {
    console.log(chalk.yellow(`\n  ${keptUntracked.length} file(s) not created by Reversa inside its folders will be kept:`));
    keptUntracked.forEach(f => console.log(chalk.gray(`    ✎  ${f}`)));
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

  const result = executeUninstall(projectRoot, plan, manifest);
  let removed = result.removed;
  let errors = result.errors.length;
  result.errors.forEach(f => console.error(chalk.red(`    Error removing: ${f}`)));
  if (result.keptLate.length > 0) {
    console.log(chalk.yellow(`  ${result.keptLate.length} file(s) changed while waiting for confirmation and were kept:`));
    result.keptLate.forEach(f => console.log(chalk.gray(`    ✎  ${f}`)));
  }

  // Remover .reversa/ por inteiro
  const reversaDir = join(projectRoot, '.reversa');
  try {
    if (existsSync(reversaDir)) {
      rmSync(reversaDir, { recursive: true, force: true });
      removed++;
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
