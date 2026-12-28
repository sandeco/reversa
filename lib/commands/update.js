import { existsSync, readFileSync, writeFileSync, appendFileSync, rmSync } from 'fs';
import { join, resolve } from 'path';
import { checkExistingInstallation } from '../installer/validator.js';
import { renderLegacyEditPolicyParagraph } from '../installer/policy.js';
import { loadManifest, saveManifest, buildManifest, fileStatus } from '../installer/manifest.js';
import { Writer } from '../installer/writer.js';
import { ENGINES } from '../installer/detector.js';
import { listAllAgents } from '../installer/prompts.js';
import { renderImpeccableNotice, IMPECCABLE_AGENT_ID } from '../installer/bundled.js';
import { applyOrangeTheme, ORANGE_PREFIX } from '../installer/orange-prompts.js';
import { readJsonSafe } from '../utils/json-safe.js';

export function mergeManifestAfterUpdate({ intact = [], modified = [], manifest = {}, newManifest = {} } = {}) {
  const intactEntries = Object.fromEntries(intact.map(r => [r, manifest[r]]));
  const modifiedEntries = Object.fromEntries(modified.map(r => [r, manifest[r]]));
  return { ...intactEntries, ...modifiedEntries, ...newManifest };
}

export function isPathUnder(relPath, relDir) {
  const file = String(relPath).replace(/\\/g, '/');
  const dir = String(relDir).replace(/\\/g, '/').replace(/\/+$/, '');
  return file === dir || file.startsWith(dir + '/');
}

export function getLocalPackageVersion() {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    return pkg.version ?? null;
  } catch {
    return null;
  }
}

// Registra o resultado do update em .reversa/version e state.json: a versão é a
// do pacote local, que é quem copiou os arquivos. A anunciada pelo registry não
// entra aqui, porque pode estar à frente do pacote em execução (npx em cache) ou
// faltar (modo offline). Sem versão válida, só a lista de agentes é atualizada.
export function writeUpdatedVersion(projectRoot, { packageVersion, allAgents }) {
  const statePath = join(projectRoot, '.reversa', 'state.json');
  const state = readJsonSafe(statePath);
  state.agents = allAgents;
  if (packageVersion) {
    writeFileSync(join(projectRoot, '.reversa', 'version'), packageVersion, 'utf8');
    state.version = packageVersion;
  }
  writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
}

// Destinos únicos de skill (agente × pasta). Várias engines compartilham
// .agents/skills (como skillsDir ou universalSkillsDir): cada destino deve ser
// apagado e recopiado uma única vez, não uma vez por engine.
export function planSkillTargets(agents, engines) {
  const seen = new Set();
  const targets = [];
  for (const agent of agents) {
    for (const engine of engines) {
      for (const skillsDir of [engine.skillsDir, engine.universalSkillsDir]) {
        if (!skillsDir) continue;
        const relDir = join(skillsDir, agent).replace(/\\/g, '/');
        if (seen.has(relDir)) continue;
        seen.add(relDir);
        targets.push({ agent, skillsDir, relDir });
      }
    }
  }
  return targets;
}

// Uma engine por entry file: AGENTS.md é compartilhado por Codex, Antigravity,
// Opencode e Hermes e deve ser atualizado uma única vez.
export function uniqueEntryFileEngines(engines) {
  const seen = new Set();
  return engines.filter((engine) => {
    if (!engine.entryFile || seen.has(engine.entryFile)) return false;
    seen.add(engine.entryFile);
    return true;
  });
}

async function fetchLatestVersion(packageName) {
  try {
    const res = await fetch(`https://registry.npmjs.org/${packageName}/latest`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = await res.json();
    return data.version ?? null;
  } catch {
    return null;
  }
}

export default async function update(args) {
  const { default: chalk } = await import('chalk');
  const { default: ora } = await import('ora');
  const { default: semver } = await import('semver');

  const projectRoot = resolve(process.cwd());

  console.log(chalk.bold('\n  Reversa: Update\n'));

  const existing = checkExistingInstallation(projectRoot);
  if (!existing.installed) {
    console.log(chalk.yellow('  Reversa is not installed in this directory.'));
    console.log('  Run ' + chalk.bold('npx reversa install') + ' to install.\n');
    return;
  }

  const installedVersion = existing.version;
  const packageVersion = getLocalPackageVersion();

  // Validate installed version before comparing
  if (!semver.valid(installedVersion)) {
    console.log(chalk.yellow(`  Invalid installed version: "${installedVersion}". Run npx reversa install to fix it.\n`));
    return;
  }

  // Check version on npm
  const spinner = ora({ text: 'Checking for latest version...', color: 'cyan' }).start();
  const latestVersion = await fetchLatestVersion('reversa');
  spinner.stop();

  if (latestVersion && semver.valid(latestVersion)) {
    if (!semver.lt(installedVersion, latestVersion)) {
      console.log(chalk.hex('#ffa203')(`  You are already on the latest version (v${installedVersion}).\n`));
      return;
    }
    console.log(`  Installed version:  ${chalk.yellow('v' + installedVersion)}`);
    console.log(`  Available version:  ${chalk.hex('#ffa203')('v' + latestVersion)}\n`);
    if (packageVersion && semver.valid(packageVersion) && semver.lt(packageVersion, latestVersion)) {
      console.log(chalk.yellow(`  This package is v${packageVersion}; run \`npx reversa@latest update\` to update using the latest package.\n`));
    }
  } else {
    console.log(chalk.gray(`  Installed version: v${installedVersion}`));
    console.log(chalk.gray('  Could not check version on npm. Continuing offline.\n'));
  }

  // Carregar manifest e classificar arquivos
  const manifest = loadManifest(projectRoot);
  const state = existing.state;
  // Update instala todos os agentes do pacote, incluindo os novos
  const allAgents = listAllAgents();
  const installedEngineIds = state.engines ?? [];
  const installedEngines = ENGINES.filter(e => installedEngineIds.includes(e.id));

  const modified = [];
  const intact = [];
  const missing = [];

  for (const [relPath, hash] of Object.entries(manifest)) {
    const status = fileStatus(projectRoot, relPath, hash);
    if (status === 'modified') modified.push(relPath);
    else if (status === 'missing') missing.push(relPath);
    else intact.push(relPath);
  }

  if (modified.length > 0) {
    console.log(chalk.yellow(`  ${modified.length} file(s) modified by you, will be kept:`));
    modified.forEach(f => console.log(chalk.gray(`    ✎  ${f}`)));
    console.log('');
  }
  if (missing.length > 0) {
    console.log(chalk.cyan(`  ${missing.length} missing file(s), will be restored:`));
    missing.forEach(f => console.log(chalk.gray(`    +  ${f}`)));
    console.log('');
  }

  const toUpdate = intact.length + missing.length;
  console.log(`  ${toUpdate} file(s) will be updated.`);
  if (toUpdate === 0 && !latestVersion) {
    console.log(chalk.gray('  No files to update.\n'));
    return;
  }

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
  let configCreated = false;
  const appendedTo = [];
  const updateSpinner = ora({ text: 'Updating agents...', color: 'cyan' }).start();

  try {
    // Reinstalar skills (intactos + ausentes; pular modificados), uma vez por destino
    for (const { agent, skillsDir, relDir } of planSkillTargets(allAgents, installedEngines)) {
      if (modified.some(f => isPathUnder(f, relDir))) continue;
      const dest = join(projectRoot, skillsDir, agent);
      if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
      await writer.installSkill(agent, skillsDir);
    }

    updateSpinner.text = 'Refreshing forward assets...';

    // Refrescar body templates, scripts e hooks.yml respeitando modificações do usuário
    const modifiedSet = new Set(modified.map(f => f.replace(/\\/g, '/')));
    writer.refreshForwardAssets(modifiedSet);

    updateSpinner.text = 'Updating entry files...';

    const entryEngines = uniqueEntryFileEngines(installedEngines);

    // Atualizar entry files intactos ou ausentes
    for (const engine of entryEngines) {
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
    configCreated = writer.ensureReversaConfig();
    writer.installPolicyHooks();

    // Entry files modificados pelo usuário recebem o parágrafo padrão por append,
    // sem apagar conteúdo (os intactos já foram reescritos com o template novo acima)
    for (const engine of entryEngines) {
      const entryPath = join(projectRoot, engine.entryFile);
      if (!existsSync(entryPath)) continue;
      const content = readFileSync(entryPath, 'utf8');
      if (content.includes('reversa-config.json')) continue;
      appendFileSync(
        entryPath,
        '\n\n## Política de edição do legado (Reversa)\n\n' + renderLegacyEditPolicyParagraph() + '\n',
        'utf8'
      );
      appendedTo.push(engine.entryFile);
    }

    updateSpinner.text = 'Updating version...';

    writeUpdatedVersion(projectRoot, {
      packageVersion: semver.valid(packageVersion) ? packageVersion : null,
      allAgents,
    });

    updateSpinner.text = 'Updating manifest...';

    writer.saveCreatedFiles();
    const newManifest = buildManifest(projectRoot, writer.manifestPaths);
    // Mesclar com manifest existente (preservar entradas de arquivos não tocados)
    saveManifest(projectRoot, mergeManifestAfterUpdate({ intact, modified, manifest, newManifest }));

    updateSpinner.succeed(chalk.hex('#ffa203')('Update complete!'));
  } catch (err) {
    updateSpinner.fail(chalk.red('Error during update.'));
    throw err;
  }

  if (modified.length > 0) {
    console.log(chalk.yellow(`\n  ${modified.length} file(s) kept (modified by you).`));
  }

  console.log(chalk.bold('\n  Legacy-edit policy:'));
  if (configCreated) {
    console.log(`  ${chalk.hex('#ffa203')('+')} .reversa/reversa-config.json created with the safe default (allowLegacyEdits: false).`);
  } else {
    console.log(chalk.gray('  .reversa/reversa-config.json already exists and was kept as is.'));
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
