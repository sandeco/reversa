import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'fs';
import { join, resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { checkExistingInstallation } from '../installer/validator.js';
import { renderLegacyEditPolicyParagraph } from '../installer/policy.js';
import { saveManifest, buildManifest, fileStatus, classifyFiles } from '../installer/manifest.js';
import { Writer } from '../installer/writer.js';
import { ENGINES } from '../installer/detector.js';
import { listAllAgents } from '../installer/prompts.js';
import { renderImpeccableNotice, IMPECCABLE_AGENT_ID } from '../installer/bundled.js';
import { applyOrangeTheme, ORANGE_PREFIX } from '../installer/orange-prompts.js';
import { readJsonSafe } from '../utils/json-safe.js';
import { stopIfCorrupt, stopIfEscaping, reportKept } from '../utils/guards.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function getPackageVersion() {
  try {
    return readJsonSafe(join(REPO_ROOT, 'package.json')).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

async function fetchLatestVersion(packageName) {
  try {
    const res = await fetch(`https://registry.npmjs.org/${packageName}/latest`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.version ?? null;
  } catch {
    return null;
  }
}

// Conteúdo do Reversa colocado por "merge" num arquivo que já existia; no arquivo
// que o usuário mandou pular ("skip") esse título não aparece
const ENTRY_MARK = 'Framework de Engenharia Reversa';

export default async function update(args) {
  const { default: chalk } = await import('chalk');
  const { default: ora } = await import('ora');
  const { default: semver } = await import('semver');

  const projectRoot = resolve(process.cwd());

  console.log(chalk.bold('\n  Reversa: Update\n'));

  const existing = checkExistingInstallation(projectRoot);
  if (stopIfCorrupt(existing, chalk)) return;
  if (!existing.installed) {
    console.log(chalk.yellow('  Reversa is not installed in this directory.'));
    console.log('  Run ' + chalk.bold('npx reversa install') + ' to install.\n');
    return;
  }

  const installedVersion = existing.version;

  // Validate installed version before comparing
  if (!semver.valid(installedVersion)) {
    console.log(chalk.yellow(`  Invalid installed version: "${installedVersion}". Run npx reversa install to fix it.\n`));
    return;
  }

  // Os agentes copiados vêm do pacote em execução; é a versão dele que fica gravada
  const packageVersion = getPackageVersion();

  // Check version on npm
  const spinner = ora({ text: 'Checking for latest version...', color: 'cyan' }).start();
  const latestVersion = await fetchLatestVersion('reversa');
  spinner.stop();

  if (latestVersion && semver.valid(latestVersion) && semver.valid(packageVersion)
      && semver.lt(packageVersion, latestVersion)) {
    console.log(chalk.yellow(`  This package is v${packageVersion}, but v${latestVersion} is available.`));
    console.log('  Run ' + chalk.bold('npx reversa@latest update') + ' to install the latest agents.\n');
  }

  if (semver.valid(packageVersion) && !semver.lt(installedVersion, packageVersion)) {
    console.log(chalk.hex('#ffa203')(`  You are already on this package's version (v${installedVersion}).\n`));
    return;
  }
  console.log(`  Installed version:  ${chalk.yellow('v' + installedVersion)}`);
  console.log(`  Package version:    ${chalk.hex('#ffa203')('v' + packageVersion)}\n`);

  // Carregar manifest e classificar arquivos
  const manifest = existing.manifest;
  const state = existing.state;
  // Update instala todos os agentes do pacote, incluindo os novos
  const allAgents = listAllAgents();
  const installedEngineIds = state.engines ?? [];
  const installedEngines = ENGINES.filter(e => installedEngineIds.includes(e.id));

  if (stopIfEscaping(projectRoot, installedEngines, allAgents, chalk)) return;

  const sets = classifyFiles(projectRoot, manifest);
  const { modified, intact, missing } = sets;

  if (modified.length > 0) {
    console.log(chalk.yellow(`  ${modified.length} file(s) modified by you, will be kept:`));
    modified.forEach(f => console.log(chalk.gray(`    ✎  ${f}`)));
    console.log('');
  }
  if (missing.length > 0) {
    console.log(chalk.cyan(`  ${missing.length} missing file(s), will be restored if still part of Reversa:`));
    missing.forEach(f => console.log(chalk.gray(`    +  ${f}`)));
    console.log('');
  }

  const toUpdate = intact.length + missing.length;
  console.log(`  ${toUpdate} file(s) will be updated.`);

  const { default: inquirer } = await import('inquirer');
  applyOrangeTheme();
  const { confirm } = await inquirer.prompt([{
    prefix: ORANGE_PREFIX,
    type: 'confirm',
    name: 'confirm',
    message: '\nConfirm update?',
    default: true,
  }]);
  if (!confirm) {
    console.log(chalk.gray('\n  Update cancelled.\n'));
    return;
  }

  const writer = new Writer(projectRoot);

  // Pastas personalizadas que só existem no state.json (instalações antigas):
  // o state.json é editável pelo agente, então ampliar as pastas liberadas
  // pela política exige confirmação explícita do usuário
  const folders = { outputFolder: state.output_folder, forwardFolder: state.forward_folder };
  const acceptedFolders = {};
  for (const [key, value] of Object.entries(writer.pendingConfigFolders(folders))) {
    const { allow } = await inquirer.prompt([{
      prefix: ORANGE_PREFIX,
      type: 'confirm',
      name: 'allow',
      message: `\n.reversa/state.json sets ${key === 'outputFolder' ? 'the specs folder' : 'the forward folder'} to "${value}". Allow Reversa (and the policy hook) to write in ${value}/?`,
      default: false,
    }]);
    if (allow) acceptedFolders[key] = value;
  }
  let configCreated = false;
  let migratedFolders = [];
  const appendedTo = [];
  const updateSpinner = ora({ text: 'Updating agents...', color: 'cyan' }).start();

  try {
    // Atualizar skills arquivo a arquivo: modificados pelo usuário e arquivos
    // que o Reversa não rastreia ficam intocados
    for (const agent of allAgents) {
      for (const engine of installedEngines) {
        const dirs = [engine.skillsDir];
        if (engine.universalSkillsDir && engine.universalSkillsDir !== engine.skillsDir) {
          dirs.push(engine.universalSkillsDir);
        }
        for (const skillsDir of dirs) {
          if (existsSync(join(projectRoot, skillsDir, agent))) {
            writer.refreshSkill(agent, skillsDir, sets);
          } else {
            await writer.installSkill(agent, skillsDir);
          }
        }
      }
    }

    updateSpinner.text = 'Refreshing forward assets...';

    // Refrescar body templates, scripts, hooks.yml e templates do time Docs
    // respeitando modificações do usuário
    writer.refreshForwardAssets(sets);
    writer.installDocumentationTemplates(sets.modifiedSet, sets.trackedSet);

    updateSpinner.text = 'Updating entry files...';

    // Atualizar entry files intactos ou ausentes
    for (const engine of installedEngines) {
      const relEntry = engine.entryFile;
      const hash = manifest[relEntry];
      if (!hash) continue; // não foi instalado pelo Reversa — não tocar
      const status = fileStatus(projectRoot, relEntry, hash);
      if (status === 'intact' || status === 'missing') {
        await writer.installEntryFile(engine, {
          force: true,
          outputFolder: existing.state.output_folder,
          forwardFolder: existing.state.forward_folder,
        });
      }
    }

    updateSpinner.text = 'Configuring legacy-edit policy...';

    // Política de edição do legado: config com default seguro quando ausente + hook opcional
    configCreated = writer.ensureReversaConfig(acceptedFolders);
    if (!configCreated && Object.keys(acceptedFolders).length > 0) {
      writer.writeConfigFolders(acceptedFolders);
      migratedFolders = Object.keys(acceptedFolders);
    }
    writer.installPolicyHooks(sets);

    // Recria o que falta em .reversa/ (plan.md, config.toml...). Só depois da
    // config da política: aqui as pastas vêm do state.json, sem confirmação
    const answers = {
      project_name: state.project ?? '',
      user_name: state.user_name ?? '',
      chat_language: state.chat_language ?? 'pt-br',
      doc_language: state.doc_language ?? 'Português',
      answer_mode: state.answer_mode ?? 'chat',
      output_folder: state.output_folder ?? '_reversa_sdd',
      forward_folder: state.forward_folder,
      engines: installedEngineIds,
      agents: allAgents,
    };
    writer.createReversaDir(answers, packageVersion);
    writer.refreshProjectFiles(answers, packageVersion, sets);

    // Entry files modificados pelo usuário recebem o parágrafo padrão por append,
    // sem apagar conteúdo (os intactos já foram reescritos com o template novo acima).
    // Arquivo sem registro e sem conteúdo do Reversa foi pulado na instalação: não tocar
    for (const engine of installedEngines) {
      if (!engine.entryFile) continue;
      const entryPath = join(projectRoot, engine.entryFile);
      if (!existsSync(entryPath)) continue;
      const content = readFileSync(entryPath, 'utf8');
      if (content.includes('reversa-config.json')) continue;
      if (!manifest[engine.entryFile] && !content.includes(ENTRY_MARK)) continue;
      appendFileSync(
        entryPath,
        '\n\n## Política de edição do legado (Reversa)\n\n' + renderLegacyEditPolicyParagraph() + '\n',
        'utf8'
      );
      appendedTo.push(engine.entryFile);
    }

    updateSpinner.text = 'Updating version...';

    {
      const statePath = join(projectRoot, '.reversa', 'state.json');
      const s = readJsonSafe(statePath);
      s.agents = allAgents;
      if (semver.valid(packageVersion)) s.version = packageVersion;
      writeFileSync(statePath, JSON.stringify(s, null, 2), 'utf8');
    }

    updateSpinner.text = 'Updating manifest...';

    writer.saveCreatedFiles();
    const newManifest = buildManifest(projectRoot, writer.manifestPaths);
    // Mesclar com o manifest existente: arquivos modificados mantêm o hash
    // original (continuam reconhecidos como modificados); intactos que saíram
    // do pacote e foram removidos deixam o manifest
    const kept = Object.fromEntries(
      Object.entries(manifest).filter(([r]) => existsSync(join(projectRoot, r)))
    );
    saveManifest(projectRoot, { ...kept, ...newManifest });

    updateSpinner.succeed(chalk.hex('#ffa203')('Update complete!'));
  } catch (err) {
    updateSpinner.fail(chalk.red('Error during update.'));
    throw err;
  }

  if (modified.length > 0) {
    console.log(chalk.yellow(`\n  ${modified.length} file(s) kept (modified by you).`));
  }

  const notRestored = missing.filter(f => !existsSync(join(projectRoot, f)));
  if (notRestored.length > 0) {
    console.log(chalk.yellow(`\n  ${notRestored.length} missing file(s) not restored:`));
    notRestored.forEach(f => console.log(chalk.gray(`    -  ${f}`)));
  }
  reportKept(writer, chalk);

  console.log(chalk.bold('\n  Legacy-edit policy:'));
  if (configCreated) {
    console.log(`  ${chalk.hex('#ffa203')('+')} .reversa/reversa-config.json created with the safe default (allowLegacyEdits: false).`);
  } else {
    console.log(chalk.gray('  .reversa/reversa-config.json already exists and was kept as is.'));
  }
  if (migratedFolders.length > 0) {
    console.log(`  ${chalk.hex('#ffa203')('+')} Custom folder(s) recorded in .reversa/reversa-config.json: ${migratedFolders.join(', ')}.`);
  }
  if (appendedTo.length > 0) {
    console.log(`  ${chalk.hex('#ffa203')('+')} Policy paragraph appended to: ${appendedTo.join(', ')} (your content was preserved).`);
  }
  console.log('  To let Reversa write in the legacy code, edit the file: allowLegacyEdits: true + allowedPaths with the desired globs.');
  console.log('  If your entry files carry manual exceptions, consider migrating them to allowedPaths.');
  console.log('  Optional hard enforcement for Claude Code: see .reversa/hooks/README.md');
  console.log('');

  if (allAgents.includes(IMPECCABLE_AGENT_ID)) {
    const hasSlashEngine = installedEngines.some(e => e.id !== 'codex' && e.id !== 'hermes');
    renderImpeccableNotice(chalk, { hasSlashEngine }).forEach(line => console.log(line));
    console.log('');
  }
}
