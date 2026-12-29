import {
  existsSync, mkdirSync, writeFileSync, lstatSync,
  readFileSync, cpSync, appendFileSync,
  readdirSync, statSync, chmodSync,
} from 'fs';
import { join, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { fileStatus, loadManifest } from './manifest.js';
import { askMergeStrategy } from './prompts.js';
import { readJsonSafe } from '../utils/json-safe.js';
import { renderPolicyBlock, getWritableFolders } from './policy.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');
const AGENTS_DIR = join(REPO_ROOT, 'agents');
const TEMPLATES_DIR = join(REPO_ROOT, 'templates');

export function tomlString(value) {
  return JSON.stringify(String(value)).replace(/\x7f/g, '\\u007f');
}

export class Writer {
  constructor(projectRoot) {
    this.projectRoot = projectRoot;
    this.createdFiles = [];   // dirs + files — used by uninstall via state.json
    this.manifestPaths = [];  // files only — used to build SHA-256 manifest
  }

  // Normalises an absolute path to project-relative
  _rel(absPath) {
    return absPath
      .replace(this.projectRoot + '\\', '')
      .replace(this.projectRoot + '/', '');
  }

  // Registers a path for uninstall tracking (dirs or files)
  _register(absPath) {
    const rel = this._rel(absPath);
    if (!this.createdFiles.includes(rel)) this.createdFiles.push(rel);
    // If it is a regular file, also track for manifest
    try {
      if (!statSync(absPath).isDirectory()) {
        if (!this.manifestPaths.includes(rel)) this.manifestPaths.push(rel);
      }
    } catch { /* ignore */ }
  }

  // Recursively registers individual files inside a directory for manifest
  _registerFilesInDir(dirPath) {
    try {
      const entries = readdirSync(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        const full = join(dirPath, entry.name);
        if (entry.isDirectory()) {
          this._registerFilesInDir(full);
        } else {
          const rel = this._rel(full);
          if (!this.manifestPaths.includes(rel)) this.manifestPaths.push(rel);
        }
      }
    } catch { /* ignore */ }
  }

  // Cria diretório de forma segura
  _mkdir(dir) {
    mkdirSync(dir, { recursive: true });
  }

  // Escreve arquivo apenas se não existir
  _writeNew(filePath, content) {
    if (existsSync(filePath)) return false;
    this._mkdir(dirname(filePath));
    writeFileSync(filePath, content, 'utf8');
    this._register(filePath);
    return true;
  }

  // Instala os skills de um agente para uma engine
  async installSkill(agentId, skillsDir) {
    const src = join(AGENTS_DIR, agentId);
    const dest = join(this.projectRoot, skillsDir, agentId);

    if (!existsSync(src)) {
      console.warn(`  Agente não encontrado: ${agentId}`);
      return;
    }

    if (existsSync(dest)) return; // já instalado

    this._mkdir(dirname(dest));
    cpSync(src, dest, { recursive: true });
    this._restoreExecutables(join(dest, 'scripts'));
    this._register(dest);              // directory → uninstall tracking
    this._registerFilesInDir(dest);    // individual files → manifest tracking
  }

  // Pacotes npm publicados a partir do Windows perdem o bit de execução.
  // Launchers sem extensão em scripts/ (ex.: impeccable) precisam dele no
  // macOS/Linux para `<skill>/scripts/<launcher> <verb>` funcionar.
  _restoreExecutables(scriptsDir) {
    if (process.platform === 'win32' || !existsSync(scriptsDir)) return;
    for (const entry of readdirSync(scriptsDir, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name.includes('.')) continue;
      try { chmodSync(join(scriptsDir, entry.name), 0o755); } catch { /* ignore */ }
    }
  }

  // Instala o arquivo de entrada de uma engine (CLAUDE.md, AGENTS.md, etc.)
  // force=true: sobrescreve silenciosamente (usado pelo update em arquivos intactos)
  async installEntryFile(engine, { force = false, outputFolder, forwardFolder } = {}) {
    if (!engine.entryFile || !engine.entryTemplate) return;

    const templatePath = join(TEMPLATES_DIR, 'engines', engine.entryTemplate);
    const destPath = join(this.projectRoot, engine.entryFile);

    if (!existsSync(templatePath)) return;

    const content = readFileSync(templatePath, 'utf8')
      .replace('{{REVERSA_POLICY}}', () => renderPolicyBlock({ outputFolder, forwardFolder }));

    if (!existsSync(destPath)) {
      this._mkdir(dirname(destPath));
      writeFileSync(destPath, content, 'utf8');
      this._register(destPath);
      return;
    }

    if (force) {
      this._mkdir(dirname(destPath));
      writeFileSync(destPath, content, 'utf8');
      this._register(destPath);
      return;
    }

    // Arquivo já existe — perguntar ao usuário (apenas merge ou skip)
    const strategy = await askMergeStrategy(engine.entryFile);

    if (strategy === 'merge') {
      appendFileSync(destPath, '\n\n---\n\n' + content, 'utf8');
      // Não registra em createdFiles — arquivo pré-existente
    }
    // 'skip' → não faz nada
  }

  // Cria a estrutura interna .reversa/
  createReversaDir(answers, version) {
    const reversaDir = join(this.projectRoot, '.reversa');
    const configDir = join(reversaDir, '_config');

    this._mkdir(reversaDir);
    this._mkdir(configDir);
    this._mkdir(join(reversaDir, 'context'));

    // Estrutura forward (templates de corpo, scripts, hooks, setup)
    this._installForwardAssets(reversaDir, answers, version);

    // Política de edição do legado: config com default seguro + hook opcional
    const statePath = join(reversaDir, 'state.json');
    this.ensureReversaConfig(answers, existsSync(statePath) ? readJsonSafe(statePath) : null);
    this.installPolicyHooks();

    // state.json
    const stateTemplate = readFileSync(join(TEMPLATES_DIR, 'state.json'), 'utf8');
    const state = JSON.parse(stateTemplate.replace('{{VERSION}}', version));
    state.project = answers.project_name;
    state.user_name = answers.user_name;
    state.chat_language = answers.chat_language;
    state.doc_language = answers.doc_language;
    state.answer_mode = answers.answer_mode;
    state.output_folder = answers.output_folder;
    // forward_folder não é perguntado pelo CLI: sem resposta, fica o padrão do template
    state.forward_folder = answers.forward_folder ?? state.forward_folder;
    state.engines = answers.engines;
    state.agents = answers.agents;

    this._writeNew(statePath, JSON.stringify(state, null, 2));

    // config.toml — rendered with actual selections
    const configTemplate = readFileSync(join(TEMPLATES_DIR, 'config.toml'), 'utf8');
    const agentsList = answers.agents.map(a => `  ${tomlString(a)}`).join(',\n');
    const enginesList = answers.engines.map(e => `  ${tomlString(e)}`).join(',\n');
    const config = configTemplate
      .replace('version = "1.0.0"', () => `version = ${tomlString(version)}`)
      .replace('name = ""', () => `name = ${tomlString(answers.project_name)}`)
      .replace('name = ""', () => `name = ${tomlString(answers.user_name)}`)
      .replace('chat_language = "pt-br"', () => `chat_language = ${tomlString(answers.chat_language)}`)
      .replace('doc_language = "pt-br"', () => `doc_language = ${tomlString(answers.doc_language)}`)
      .replace('folder = "_reversa_sdd"', () => `folder = ${tomlString(answers.output_folder)}`)
      .replace(
        /\[agents\]\r?\ninstalled = \[[\s\S]*?\]/,
        () => `[agents]\ninstalled = [\n${agentsList}\n]`
      )
      .replace('installed = []', () => `installed = [\n${enginesList}\n]`)
      .replace('answer_mode = "chat"', () => `answer_mode = ${tomlString(answers.answer_mode)}`);

    this._writeNew(join(reversaDir, 'config.toml'), config);
    this.writeProjectTemplate('config.user.toml', answers.project_name);
    this.writeProjectTemplate('plan.md', answers.project_name);

    // version
    this._writeNew(join(reversaDir, 'version'), version);

    // manifest.yaml
    this._writeNew(join(configDir, 'manifest.yaml'),
      `installation:\n  version: ${version}\n  installDate: ${new Date().toISOString()}\n  lastUpdated: ${new Date().toISOString()}\n\nengines:\n${answers.engines.map(e => `  - ${e}`).join('\n')}\n\nagents:\n${answers.agents.map(a => `  - ${a}`).join('\n')}\n`
    );
  }

  // Copia body templates, scripts, hooks.yml e setup.json forward para .reversa/
  // Não sobrescreve arquivos pré-existentes (preserva edits do usuário em refresh)
  _installForwardAssets(reversaDir, answers, version) {
    const forwardSrc = join(TEMPLATES_DIR, 'forward');
    if (!existsSync(forwardSrc)) return;

    // Body templates → .reversa/templates/
    const bodySrc = join(forwardSrc, 'body');
    const bodyDest = join(reversaDir, 'templates');
    if (existsSync(bodySrc)) {
      this._mkdir(bodyDest);
      for (const file of readdirSync(bodySrc)) {
        const srcFile = join(bodySrc, file);
        const destFile = join(bodyDest, file);
        if (statSync(srcFile).isFile() && !existsSync(destFile)) {
          writeFileSync(destFile, readFileSync(srcFile, 'utf8'), 'utf8');
          this._register(destFile);
        }
      }
    }

    // Scripts sh + ps → .reversa/scripts/{sh,ps}/
    for (const flavor of ['sh', 'ps']) {
      const scriptSrc = join(forwardSrc, 'scripts', flavor);
      const scriptDest = join(reversaDir, 'scripts', flavor);
      if (!existsSync(scriptSrc)) continue;
      this._mkdir(scriptDest);
      for (const file of readdirSync(scriptSrc)) {
        const srcFile = join(scriptSrc, file);
        const destFile = join(scriptDest, file);
        if (statSync(srcFile).isFile() && !existsSync(destFile)) {
          writeFileSync(destFile, readFileSync(srcFile, 'utf8'), 'utf8');
          this._register(destFile);
        }
      }
    }

    // hooks.yml → .reversa/hooks.yml
    const hooksSrc = join(forwardSrc, 'hooks.yml');
    const hooksDest = join(reversaDir, 'hooks.yml');
    if (existsSync(hooksSrc) && !existsSync(hooksDest)) {
      writeFileSync(hooksDest, readFileSync(hooksSrc, 'utf8'), 'utf8');
      this._register(hooksDest);
    }

    // setup.json → .reversa/setup.json. O template é lido como JSON e os valores
    // do projeto entram como propriedades (não por substituição de texto), então
    // nomes com aspas, barras invertidas ou quebras de linha não corrompem o arquivo.
    const setupSrc = join(forwardSrc, 'setup.json');
    const setupDest = join(reversaDir, 'setup.json');
    if (existsSync(setupSrc) && !existsSync(setupDest)) {
      const setup = readJsonSafe(setupSrc);
      setup['reversa-version'] = version;
      setup['installed-at'] = new Date().toISOString();
      setup['project-name'] = answers.project_name ?? '';
      setup.paths ??= {};
      if (answers.output_folder !== undefined) setup.paths['sdd-dir'] = answers.output_folder;
      if (answers.forward_folder !== undefined) setup.paths['forward-dir'] = answers.forward_folder;
      writeFileSync(setupDest, JSON.stringify(setup, null, 2) + '\n', 'utf8');
      this._register(setupDest);
    }
  }

  // Só migra chaves ausentes. Na reinstalação, acompanha uma escolha nova
  // apenas se a pasta protegida ainda corresponde à seleção anterior.
  // Retorna true somente quando a configuração é criada.
  ensureReversaConfig(answers = {}, state = null) {
    const src = join(TEMPLATES_DIR, 'reversa-config.json');
    const dest = join(this.projectRoot, '.reversa', 'reversa-config.json');
    const entry = lstatSync(dest, { throwIfNoEntry: false });
    if (entry && (!entry.isFile() || !state)) return false;
    if (!entry && !existsSync(src)) return false;

    let policy;
    try {
      policy = readJsonSafe(entry ? dest : src);
      if (!policy || typeof policy !== 'object' || Array.isArray(policy)) return false;
    } catch (error) {
      if (entry && error instanceof SyntaxError) return false;
      throw error;
    }

    let changed = false;
    for (const [key, field, fallback] of [
      ['outputFolder', 'output_folder', '_reversa_sdd'],
      ['forwardFolder', 'forward_folder', '_reversa_forward'],
    ]) {
      const next = answers[field] ?? state?.[field] ?? fallback;
      if (typeof next !== 'string' || !next.trim()) continue;
      if (Object.hasOwn(policy, key) && (answers[field] == null || policy[key] !== state?.[field])) continue;
      if (policy[key] !== next) {
        policy[key] = next;
        changed = true;
      }
    }

    const content = JSON.stringify(policy, null, 2) + '\n';
    if (!entry) return this._writeNew(dest, content);
    if (!changed) return false;

    // Uma migração não torna o arquivo do usuário propriedade do instalador.
    const manifest = loadManifest(this.projectRoot);
    const rel = this._rel(dest);
    const hash = manifest[rel] ?? manifest[rel.replaceAll('\\', '/')];
    const intact = hash && fileStatus(this.projectRoot, rel, hash) === 'intact';
    writeFileSync(dest, content, 'utf8');
    if (intact) this._register(dest);
    return false;
  }

  // Instala os hooks da política (script PreToolUse do Claude Code + README de
  // instalação) em .reversa/hooks/. Enforcement duro opcional: o wiring no
  // .claude/settings.json é passo manual documentado no README.
  installPolicyHooks(manifest) {
    // Sem manifest (instalação nova), só cria o que falta. Com o manifest anterior
    // (update e reinstalação), o hook acompanha o pacote: o arquivo registrado como
    // intacto é sobrescrito. O que difere do que o Reversa instalou fica como está
    // e volta na lista, para o aviso.
    const kept = [];
    const srcDir = join(TEMPLATES_DIR, 'hooks');
    if (!existsSync(srcDir)) return kept;
    for (const file of readdirSync(srcDir)) {
      const srcFile = join(srcDir, file);
      if (!statSync(srcFile).isFile()) continue;
      const destFile = join(this.projectRoot, '.reversa', 'hooks', file);
      const content = readFileSync(srcFile, 'utf8');
      if (this._writeNew(destFile, content) || !manifest) continue;
      const rel = this._rel(destFile).replace(/\\/g, '/');
      const key = Object.keys(manifest).find(k => k.replace(/\\/g, '/') === rel);
      const intact = key !== undefined && fileStatus(this.projectRoot, key, manifest[key]) === 'intact';
      if (!intact && readFileSync(destFile, 'utf8') !== content) {
        kept.push(rel);
        continue;
      }
      writeFileSync(destFile, content, 'utf8');
      this._register(destFile);
    }
    return kept;
  }

  // Refresca body templates, scripts e hooks.yml em .reversa/ a partir do pacote npm,
  // pulando arquivos que o usuário modificou. setup.json é sempre preservado por carregar
  // dados específicos do projeto (project-name, installed-at, prefix-format do usuário).
  //
  // modifiedSet: Set<string> com paths relativos ao projectRoot que NÃO devem ser sobrescritos.
  refreshForwardAssets(modifiedSet) {
    const forwardSrc = join(TEMPLATES_DIR, 'forward');
    if (!existsSync(forwardSrc)) return;

    const reversaDir = join(this.projectRoot, '.reversa');

    // Body templates → .reversa/templates/
    const bodySrc = join(forwardSrc, 'body');
    const bodyDest = join(reversaDir, 'templates');
    if (existsSync(bodySrc)) {
      this._mkdir(bodyDest);
      for (const file of readdirSync(bodySrc)) {
        const srcFile = join(bodySrc, file);
        if (!statSync(srcFile).isFile()) continue;
        const destFile = join(bodyDest, file);
        const rel = this._rel(destFile).replace(/\\/g, '/');
        if (modifiedSet.has(rel)) continue;
        writeFileSync(destFile, readFileSync(srcFile, 'utf8'), 'utf8');
        this._register(destFile);
      }
    }

    // Scripts sh + ps → .reversa/scripts/{sh,ps}/
    for (const flavor of ['sh', 'ps']) {
      const scriptSrc = join(forwardSrc, 'scripts', flavor);
      const scriptDest = join(reversaDir, 'scripts', flavor);
      if (!existsSync(scriptSrc)) continue;
      this._mkdir(scriptDest);
      for (const file of readdirSync(scriptSrc)) {
        const srcFile = join(scriptSrc, file);
        if (!statSync(srcFile).isFile()) continue;
        const destFile = join(scriptDest, file);
        const rel = this._rel(destFile).replace(/\\/g, '/');
        if (modifiedSet.has(rel)) continue;
        writeFileSync(destFile, readFileSync(srcFile, 'utf8'), 'utf8');
        this._register(destFile);
      }
    }

    // hooks.yml → .reversa/hooks.yml
    const hooksSrc = join(forwardSrc, 'hooks.yml');
    const hooksDest = join(reversaDir, 'hooks.yml');
    const hooksRel = this._rel(hooksDest).replace(/\\/g, '/');
    if (existsSync(hooksSrc) && !modifiedSet.has(hooksRel)) {
      writeFileSync(hooksDest, readFileSync(hooksSrc, 'utf8'), 'utf8');
      this._register(hooksDest);
    }
    // setup.json é proposital sem refresh: carrega dados do projeto.
  }

  writeProjectTemplate(name, project) {
    if (name !== 'config.user.toml' && name !== 'plan.md') return;
    let content = readFileSync(join(TEMPLATES_DIR, name), 'utf8');
    if (name === 'plan.md') {
      content = content.replace('{{PROJECT}}', () => project ?? '')
        .replace('{{DATE}}', new Date().toISOString().split('T')[0]);
    }
    this._writeNew(join(this.projectRoot, '.reversa', name), content);
  }

  updateGitignore(outputFolder, forwardFolder, existingOnly = false) {
    const path = join(this.projectRoot, '.gitignore');
    const exists = existsSync(path);
    const text = exists ? readFileSync(path, 'utf8') : '';
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const folders = getWritableFolders({ outputFolder, forwardFolder });
    if (folders.some(folder => /[\r\n]/.test(folder))) throw new Error('Invalid gitignore folder');
    const block = [
      '# Reversa', '.reversa/config.user.toml',
      ...folders.filter(folder => folder !== '.reversa/'), '# End Reversa', '',
    ].join(eol);

    // Before the end marker, only the generated config and folder lines were ours.
    const managed = /^# Reversa\r?\n\.reversa\/config\.user\.toml\r?\n(?:[^\r\n]+\/\r?\n)+# End Reversa(?:\r?\n|$)/m;
    const legacy = /^# Reversa\r?\n\.reversa\/config\.user\.toml\r?\n[^\r\n]+\/(?:\r?\n_reversa_docs\/\r?\n[^\r\n]+\/\r?\n_reversa_bugs\/\r?\n_reversa_refactor\/)?(?:\r?\n|$)/m;
    const pattern = managed.test(text) ? managed : legacy;
    if (pattern.test(text)) {
      const updated = text.replace(pattern, () => block);
      if (updated !== text) writeFileSync(path, updated);
    } else if (!existingOnly) {
      appendFileSync(path, (text && !text.endsWith('\n') ? eol : '') + block);
      if (!exists) this._register(path);
    }
  }

  // Salva a lista de arquivos criados em state.json
  saveCreatedFiles() {
    const statePath = join(this.projectRoot, '.reversa', 'state.json');
    if (!existsSync(statePath)) return;
    const state = readJsonSafe(statePath);
    state.created_files = [...new Set([...(state.created_files ?? []), ...this.createdFiles])];
    writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
  }
}
