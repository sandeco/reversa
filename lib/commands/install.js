import { join, resolve } from 'path';
import { readFileSync, lstatSync, readdirSync, unlinkSync, rmdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { detectEngines, ENGINES } from '../installer/detector.js';
import { checkExistingInstallation, reportInvalidState } from '../installer/validator.js';
import { runInstallPrompts, MIGRATION_AGENT_IDS, TRANSLATOR_AGENT_IDS, FORWARD_AGENT_IDS, PRICING_AGENT_IDS, DOCS_AGENT_IDS, IDEATION_AGENT_IDS, NEW_PROJECT_AGENT_IDS, BUGS_AGENT_IDS, REFACTOR_AGENT_IDS, FRONTEND_AGENT_IDS } from '../installer/prompts.js';
import { Writer } from '../installer/writer.js';
import { renderImpeccableNotice } from '../installer/bundled.js';
import { buildManifest, saveManifest, loadManifest, fileStatus, readManifest, reportInvalidManifest, untrackedSkillFiles } from '../installer/manifest.js';
import { readJsonSafe } from '../utils/json-safe.js';
import { clearTerminalForLogo, renderReversaLogo } from '../utils/banner.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');

function getVersion() {
  try {
    const pkg = readJsonSafe(join(REPO_ROOT, 'package.json'));
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

// Only retire exclusive directories. Shared skills still serve the remaining engines.
function pruneDeselectedSkills(root, state, selected, manifest, kept) {
  const dirs = engines => new Set(engines.flatMap(e => [e.skillsDir, e.universalSkillsDir]));
  const active = dirs(selected);
  const previous = dirs(ENGINES.filter(e => state.engines?.includes(e.id)));
  const removed = new Set();
  const hashes = new Map(Object.entries(manifest).map(([key, hash]) => [key.replaceAll('\\', '/'), hash]));
  for (const base of previous) {
    if (!base || active.has(base)) continue;
    // Never descend through a symlink, including the engine's parent directory.
    if (![dirname(base), base].every(dir => lstatSync(join(root, dir), { throwIfNoEntry: false })?.isDirectory())) continue;
    for (const agent of state.agents ?? []) {
      if (typeof agent !== 'string' || !/^[\w-]+$/.test(agent)) continue;
      const skill = base + '/' + agent;
      if (!state.created_files?.some(path => path.replaceAll('\\', '/') === skill)) continue;
      const files = [];
      const folders = [];
      function intact(dir) {
        if (!lstatSync(join(root, dir), { throwIfNoEntry: false })?.isDirectory()) return false;
        const entries = readdirSync(join(root, dir), { withFileTypes: true });
        if (!entries.length) return false;
        for (const entry of entries) {
          const path = dir + '/' + entry.name;
          if (entry.isDirectory()) {
            if (!intact(path)) return false;
          } else {
            if (!entry.isFile() || fileStatus(root, path, hashes.get(path)) !== 'intact') return false;
            files.push(path);
          }
        }
        folders.push(dir);
        return true;
      }
      if (!intact(skill)) {
        kept.add(skill + '/');
        continue;
      }
      for (const file of files) unlinkSync(join(root, file));
      for (const folder of folders) rmdirSync(join(root, folder));
      removed.add(skill);
    }
  }
  for (const key of Object.keys(manifest)) {
    const path = key.replaceAll('\\', '/');
    for (const skill of removed) {
      if (path.startsWith(skill + '/')) {
        delete manifest[key];
        break;
      }
    }
  }
  return removed;
}

export default async function install(args) {
  const { default: chalk } = await import('chalk');
  const { default: ora } = await import('ora');

  const projectRoot = resolve(process.cwd());
  const version = getVersion();

  clearTerminalForLogo();
  console.log(renderReversaLogo(chalk));
  console.log('');
  console.log(chalk.gray('AI-Powered Reverse Engineering Framework'));
  console.log('');
  console.log(chalk.bold('Installation'));
  console.log('');

  // Check existing installation
  const existing = checkExistingInstallation(projectRoot);
  if (existing.invalid) return reportInvalidState(existing, chalk);
  if (existing.installed) {
    console.log(chalk.yellow(`  Reversa is already installed (v${existing.version}) in this project.\n`));
    const manifestRead = readManifest(projectRoot);
    if (manifestRead.status === 'invalid') return reportInvalidManifest(manifestRead, chalk);
    const { default: inquirer } = await import('inquirer');
    const { proceed } = await inquirer.prompt([{
      prefix: '',
      type: 'confirm',
      name: 'proceed',
      message: '\nDo you want to reinstall / update the configuration?',
      default: false,
    }]);
    if (!proceed) {
      console.log(chalk.gray('\n  Installation cancelled.\n'));
      return;
    }
  }

  // Detect engines
  const detectedEngines = detectEngines(projectRoot);
  const detected = detectedEngines.filter(e => e.detected).map(e => e.name).join(', ');
  if (detected) {
    console.log(chalk.gray(`Detected: ${detected}`));
    console.log('');
  }

  // Collect answers
  let answers;
  try {
    answers = await runInstallPrompts(detectedEngines);
  } catch (err) {
    if (err.isTtyError || err.message?.includes('cancel')) {
      console.log(chalk.gray('\n  Installation cancelled.\n'));
      return;
    }
    throw err;
  }

  // forward_folder não é perguntado: numa reinstalação, herda a pasta já registrada
  // para que state.json e os entry files continuem apontando para ela.
  if (existing.installed && answers.forward_folder === undefined && existing.state?.forward_folder) {
    answers = { ...answers, forward_folder: existing.state.forward_folder };
  }

  const selectedEngines = ENGINES.filter(e => answers.engines.includes(e.id));
  const writer = new Writer(projectRoot);
  let keptHooks = [];

  // Numa reinstalação, as skills já instaladas são trocadas pelas deste pacote,
  // como no update, para que a versão gravada corresponda ao que está em disco.
  // Fica como está só a skill com arquivo modificado pelo usuário (manifesto).
  const existingManifest = existing.installed ? loadManifest(projectRoot) : {};
  const modifiedFiles = Object.keys(existingManifest)
    .filter(rel => fileStatus(projectRoot, rel, existingManifest[rel]) === 'modified');
  // Arquivo sem registro no manifest dentro da pasta da skill também a mantém (A1)
  if (existing.installed) {
    for (const files of untrackedSkillFiles(projectRoot, existingManifest, answers.agents, selectedEngines).values()) {
      modifiedFiles.push(...files);
    }
  }
  const keptSkills = new Set();
  const installOrReplaceSkill = async (agent, skillsDir) => {
    if (!existing.installed) return writer.installSkill(agent, skillsDir);
    if (!(await writer.replaceSkill(agent, skillsDir, modifiedFiles))) keptSkills.add(`${skillsDir}/${agent}/`);
  };

  const spinner = ora({ text: 'Installing agents...', color: 'cyan' }).start();

  try {
    // Install skills for each agent x engine
    for (const agent of answers.agents) {
      for (const engine of selectedEngines) {
        await installOrReplaceSkill(agent, engine.skillsDir);
        if (engine.universalSkillsDir && engine.universalSkillsDir !== engine.skillsDir) {
          await installOrReplaceSkill(agent, engine.universalSkillsDir);
        }
      }
    }

    // Stop spinner before possible interactive conflict prompts
    spinner.stop();

    // Instalar entry file de cada engine (deduplica arquivos compartilhados)
    const seenEntryFiles = new Set();
    for (const engine of selectedEngines) {
      if (!engine.entryFile) continue;
      if (seenEntryFiles.has(engine.entryFile)) continue;
      seenEntryFiles.add(engine.entryFile);
      await writer.installEntryFile(engine, {
        force: existing.state?.created_files?.includes(engine.entryFile)
          && fileStatus(projectRoot, engine.entryFile, existingManifest[engine.entryFile]) === 'intact'
          && lstatSync(join(projectRoot, engine.entryFile)).isFile(),
        outputFolder: answers.output_folder,
        forwardFolder: answers.forward_folder,
      });
    }

    spinner.start('Creating .reversa/ structure...');

    // Criar estrutura .reversa/ (numa reinstalação, atualiza state.json, config.toml,
    // version e manifest.yaml preservando o que o projeto já decidiu)
    writer.createReversaDir(answers, version, { reinstall: existing.installed });

    // .gitignore
    if (answers.git_strategy === 'gitignore') {
      writer.updateGitignore(answers.output_folder);
    }

    // Numa reinstalação, o hook da política acompanha o pacote (createReversaDir só cria o que falta)
    if (existing.installed) keptHooks = writer.installPolicyHooks(loadManifest(projectRoot));

    const removed = existing.installed
      ? pruneDeselectedSkills(projectRoot, existing.state, selectedEngines, existingManifest, keptSkills)
      : new Set();
    writer.saveCreatedFiles(removed);

    spinner.text = 'Generating manifest...';

    // Manifest com caminhos relativos, apenas arquivos (não diretórios). O que esta
    // execução não regravou (ex.: skill modificada pelo usuário) mantém o hash
    // antigo e segue protegido no update/uninstall.
    const newManifest = buildManifest(projectRoot, writer.manifestPaths);
    saveManifest(projectRoot, { ...existingManifest, ...newManifest });

    spinner.succeed(chalk.hex('#ffa203')('Installation complete!'));
  } catch (err) {
    spinner.fail(chalk.red('Error during installation.'));
    throw err;
  }
  if (keptHooks.length > 0) {
    console.log(chalk.yellow(`\n  Kept as is (it differs from what Reversa installed), so it lacks this version's fixes: ${keptHooks.join(', ')}`));
  }

  if (keptSkills.size > 0) {
    console.log(chalk.yellow(`\n  ${keptSkills.size} skill folder(s) modified by you were kept as they are:`));
    keptSkills.forEach(dir => console.log(chalk.gray(`    ✎  ${dir}`)));
  }

  // Resumo
  const engineNames = selectedEngines.map(e => e.name).join(', ');
  const migrationInstalled = answers.agents.filter(a => MIGRATION_AGENT_IDS.includes(a));
  const translatorsInstalled = answers.agents.filter(a => TRANSLATOR_AGENT_IDS.includes(a));
  const forwardInstalled = answers.agents.filter(a => FORWARD_AGENT_IDS.includes(a));
  const pricingInstalled = answers.agents.filter(a => PRICING_AGENT_IDS.includes(a));
  const docsInstalled = answers.agents.filter(a => DOCS_AGENT_IDS.includes(a));
  const ideationInstalled = answers.agents.filter(a => IDEATION_AGENT_IDS.includes(a));
  const newProjectInstalled = answers.agents.filter(a => NEW_PROJECT_AGENT_IDS.includes(a));
  const bugsInstalled = answers.agents.filter(a => BUGS_AGENT_IDS.includes(a));
  const refactorInstalled = answers.agents.filter(a => REFACTOR_AGENT_IDS.includes(a));
  const frontendInstalled = answers.agents.filter(a => FRONTEND_AGENT_IDS.includes(a));
  const discoveryInstalled = answers.agents.filter(a =>
    !MIGRATION_AGENT_IDS.includes(a) &&
    !TRANSLATOR_AGENT_IDS.includes(a) &&
    !FORWARD_AGENT_IDS.includes(a) &&
    !PRICING_AGENT_IDS.includes(a) &&
    !DOCS_AGENT_IDS.includes(a) &&
    !IDEATION_AGENT_IDS.includes(a) &&
    !NEW_PROJECT_AGENT_IDS.includes(a) &&
    !BUGS_AGENT_IDS.includes(a) &&
    !REFACTOR_AGENT_IDS.includes(a) &&
    !FRONTEND_AGENT_IDS.includes(a)
  );

  console.log('');
  console.log(chalk.bold('  Summary:'));
  console.log(`  ${chalk.cyan('Project:')}   ${answers.project_name}`);
  console.log(`  ${chalk.cyan('Engines:')}   ${engineNames}`);
  console.log(`  ${chalk.cyan('Version:')}   ${version}`);
  console.log('');
  console.log(chalk.bold('  Agents installed:'));
  console.log(`  ${chalk.cyan('Discovery Team:')}      ${discoveryInstalled.length} agent(s)`);
  if (migrationInstalled.length > 0) {
    console.log(`  ${chalk.cyan('Migration Team:')}      ${migrationInstalled.length} agent(s)`);
  }
  if (forwardInstalled.length > 0) {
    console.log(`  ${chalk.cyan('Code Forward Cycle:')}  ${forwardInstalled.length} agent(s)`);
  }
  if (ideationInstalled.length > 0) {
    console.log(`  ${chalk.cyan('Ideation Team:')}       ${ideationInstalled.length} agent(s)`);
  }
  if (newProjectInstalled.length > 0) {
    console.log(`  ${chalk.cyan('New Project Team:')}    ${newProjectInstalled.length} agent(s)`);
  }
  if (docsInstalled.length > 0) {
    console.log(`  ${chalk.cyan('Documentation Team:')}  ${docsInstalled.length} agent(s)`);
  }
  if (bugsInstalled.length > 0) {
    console.log(`  ${chalk.cyan('Bug Team:')}            ${bugsInstalled.length} agent(s)`);
  }
  if (refactorInstalled.length > 0) {
    console.log(`  ${chalk.cyan('Code Quality Team:')}   ${refactorInstalled.length} agent(s)`);
  }
  if (translatorsInstalled.length > 0) {
    console.log(`  ${chalk.cyan('Translators:')}         ${translatorsInstalled.length} agent(s)`);
  }
  if (pricingInstalled.length > 0) {
    console.log(`  ${chalk.cyan('Pricing:')}             ${pricingInstalled.length} agent(s)`);
  }
  if (frontendInstalled.length > 0) {
    console.log(`  ${chalk.cyan('Front-end Team:')}      ${frontendInstalled.length} agent(s) (Impeccable, Apache 2.0)`);
  }
  console.log('');

  if (selectedEngines.length > 0) {
    const names = selectedEngines.map(e => e.name);
    const namesStr = names.length > 1
      ? names.slice(0, -1).join(', ') + ' or ' + names.slice(-1)[0]
      : names[0];
    const hasSlashEngine = selectedEngines.some(e => e.id !== 'codex' && e.id !== 'hermes');
    const startCommand = hasSlashEngine ? '/reversa' : 'reversa';
    console.log(chalk.cyan(`  → Open ${namesStr} and type: ${startCommand} in the chat to start the discovery`));
    if (migrationInstalled.length > 0) {
      const migrateCommand = hasSlashEngine ? '/reversa-migrate' : 'reversa-migrate';
      console.log(chalk.cyan(`  → After discovery completes, run ${migrateCommand} to plan the rebuild`));
    }
    if (docsInstalled.length > 0) {
      const docsCommand = hasSlashEngine ? '/reversa-docs' : 'reversa-docs';
      console.log(chalk.cyan(`  → For a visual HTML mini-site of the project, run ${docsCommand} after discovery`));
    }
    if (newProjectInstalled.length > 0) {
      const newCommand = hasSlashEngine ? '/reversa-new' : 'reversa-new';
      console.log(chalk.cyan(`  → For a brand-new project from idea to specs, run ${newCommand}`));
    }
    if (bugsInstalled.length > 0) {
      const bugCommand = hasSlashEngine ? '/reversa-debugger' : 'reversa-debugger';
      const bugFixCommand = hasSlashEngine ? '/reversa-debugger-fix' : 'reversa-debugger-fix';
      console.log(chalk.cyan(`  → To track a defect, run ${bugCommand}; to fix a registered one, run ${bugFixCommand}`));
    }
    if (refactorInstalled.length > 0) {
      const refactorCommand = hasSlashEngine ? '/reversa-refactor' : 'reversa-refactor';
      console.log(chalk.cyan(`  → To improve existing code (refactor, optimize, prune dead code), run ${refactorCommand} after discovery`));
    }
    if (translatorsInstalled.includes('reversa-n8n')) {
      const n8nCommand = hasSlashEngine ? '/reversa-n8n' : 'reversa-n8n';
      console.log(chalk.cyan(`  → To analyze N8N workflows, drop the JSONs in n8n_json_workflows/ and run ${n8nCommand}`));
    }
    if (pricingInstalled.length > 0) {
      const pricingCommand = hasSlashEngine ? '/reversa-pricing' : 'reversa-pricing';
      console.log(chalk.cyan(`  → To price your software or a feature, run ${pricingCommand} (advisor → profile → product, or size → estimate per feature)`));
    }
    if (frontendInstalled.length > 0) {
      console.log('');
      renderImpeccableNotice(chalk, { hasSlashEngine }).forEach(line => console.log(line));
    }
  }
  console.log('');
}
