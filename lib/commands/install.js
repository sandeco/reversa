import { join, resolve } from 'path';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { detectEngines, ENGINES } from '../installer/detector.js';
import { checkExistingInstallation } from '../installer/validator.js';
import { runInstallPrompts, MIGRATION_AGENT_IDS, TRANSLATOR_AGENT_IDS, FORWARD_AGENT_IDS, PRICING_AGENT_IDS, DOCS_AGENT_IDS, IDEATION_AGENT_IDS, NEW_PROJECT_AGENT_IDS, BUGS_AGENT_IDS, REFACTOR_AGENT_IDS, FRONTEND_AGENT_IDS } from '../installer/prompts.js';
import { Writer } from '../installer/writer.js';
import { renderImpeccableNotice } from '../installer/bundled.js';
import { buildManifest, saveManifest, classifyFiles } from '../installer/manifest.js';
import { readJsonSafe } from '../utils/json-safe.js';
import { stopIfCorrupt, stopIfEscaping, reportKept } from '../utils/guards.js';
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
  if (stopIfCorrupt(existing, chalk)) return;
  if (existing.installed) {
    console.log(chalk.yellow(`  Reversa is already installed (v${existing.version}) in this project.\n`));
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

  const selectedEngines = ENGINES.filter(e => answers.engines.includes(e.id));
  if (stopIfEscaping(projectRoot, selectedEngines, answers.agents, chalk)) return;
  const writer = new Writer(projectRoot);
  // Os prompts não perguntam a pasta forward: vale a que o usuário registrou na config
  answers.forward_folder = writer._readPolicyConfig()?.forwardFolder;
  // Reinstalação: arquivos intactos são atualizados, modificados ficam
  const sets = existing.installed ? classifyFiles(projectRoot, existing.manifest) : null;

  const spinner = ora({ text: 'Installing agents...', color: 'cyan' }).start();

  try {
    // Install skills for each agent x engine
    for (const agent of answers.agents) {
      for (const engine of selectedEngines) {
        for (const dir of new Set([engine.skillsDir, engine.universalSkillsDir].filter(Boolean))) {
          if (sets && existsSync(join(projectRoot, dir, agent))) writer.refreshSkill(agent, dir, sets);
          else await writer.installSkill(agent, dir);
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
        force: sets?.intactSet.has(engine.entryFile) ?? false,
        outputFolder: answers.output_folder,
        forwardFolder: answers.forward_folder,
      });
    }

    spinner.start('Creating .reversa/ structure...');

    // Criar estrutura .reversa/
    writer.createReversaDir(answers, version);

    // Se reinstall: atualizar engines/agents/config no state.json existente
    if (sets) {
      writer.refreshForwardAssets(sets);
      writer.installDocumentationTemplates(sets.modifiedSet, sets.trackedSet);
      writer.installPolicyHooks(sets);
      writer.refreshProjectFiles(answers, version, sets, { userAnswers: true });

      const statePath = join(projectRoot, '.reversa', 'state.json');
      if (existsSync(statePath)) {
        const s = readJsonSafe(statePath);
        s.version = version;
        s.project = answers.project_name;
        s.user_name = answers.user_name;
        s.chat_language = answers.chat_language;
        s.doc_language = answers.doc_language;
        s.engines = answers.engines;
        s.agents = answers.agents;
        s.answer_mode = answers.answer_mode;
        s.output_folder = answers.output_folder;
        writeFileSync(statePath, JSON.stringify(s, null, 2), 'utf8');
      }
      // A pasta digitada pelo usuário nesta reinstalação passa a ser a liberada pela política
      writer.writeConfigFolders({ outputFolder: answers.output_folder });
    }

    // .gitignore
    if (answers.git_strategy === 'gitignore') {
      writer.updateGitignore(answers.output_folder);
    }

    writer.saveCreatedFiles();

    spinner.text = 'Generating manifest...';

    // Manifest com caminhos relativos, apenas arquivos (não diretórios)
    const existingManifest = existing.manifest ?? {};
    const newManifest = buildManifest(projectRoot, writer.manifestPaths);
    saveManifest(projectRoot, { ...existingManifest, ...newManifest });

    spinner.succeed(chalk.hex('#ffa203')('Installation complete!'));
  } catch (err) {
    spinner.fail(chalk.red('Error during installation.'));
    throw err;
  }

  reportKept(writer, chalk);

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
      console.log(chalk.cyan(`  → To analyze N8N workflows, drop the JSONs in _reversa_n8n/workflows/ and run ${n8nCommand}`));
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
