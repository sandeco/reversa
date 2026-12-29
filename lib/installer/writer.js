import {
  existsSync, mkdirSync, writeFileSync, lstatSync,
  readFileSync, cpSync, appendFileSync,
  readdirSync, statSync, chmodSync, rmSync,
} from 'fs';
import { join, dirname, resolve, relative } from 'path';
import { fileURLToPath } from 'url';
import { fileStatus, loadManifest } from './manifest.js';
import { askMergeStrategy } from './prompts.js';
import { renderConfigToml, reinstallState, renderInstallManifest } from './reinstall.js';
import { readJsonSafe } from '../utils/json-safe.js';
import { renderPolicyBlock } from './policy.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');
const AGENTS_DIR = join(REPO_ROOT, 'agents');
const TEMPLATES_DIR = join(REPO_ROOT, 'templates');

export class Writer {
  constructor(projectRoot) {
    this.projectRoot = projectRoot;
    this.skillParents = new Set();
    this.createdFiles = [];   // dirs + files — used by uninstall via state.json
    this.manifestPaths = [];  // files only — used to build SHA-256 manifest
  }

  // Normalises an absolute path to project-relative POSIX form
  _rel(absPath) {
    return relative(this.projectRoot, absPath).replace(/\\/g, '/');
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

  // Escreve arquivo gerenciado pelo instalador, criando ou substituindo
  _overwrite(filePath, content) {
    this._mkdir(dirname(filePath));
    writeFileSync(filePath, content, 'utf8');
    this._register(filePath);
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

    const first = mkdirSync(dirname(dest), { recursive: true });
    if (first) {
      for (let dir = dirname(dest); dir !== this.projectRoot && dir !== dirname(dir); dir = dirname(dir)) {
        this.skillParents.add(this._rel(dir));
        if (dir === first) break;
      }
    }
    cpSync(src, dest, { recursive: true });
    this._restoreExecutables(join(dest, 'scripts'));
    this._register(dest);              // directory → uninstall tracking
    this._registerFilesInDir(dest);    // individual files → manifest tracking
  }

  // Reinstalação: troca a skill já instalada pela versão do pacote, como no
  // update, salvo se o usuário modificou algum arquivo dela (modifiedFiles:
  // caminhos relativos do manifesto). Retorna false quando a mantém.
  async replaceSkill(agentId, skillsDir, modifiedFiles = []) {
    const dest = join(this.projectRoot, skillsDir, agentId);
    const rel = this._rel(dest).replace(/\\/g, '/');
    const isModified = modifiedFiles.some((file) => {
      const path = file.replace(/\\/g, '/');
      return path === rel || path.startsWith(`${rel}/`);
    });
    if (isModified) return false;
    // Pasta compartilhada por várias engines (.agents/skills): troca uma vez só;
    // nas chamadas seguintes ela já é a cópia feita nesta execução.
    if (existsSync(join(AGENTS_DIR, agentId)) && !this.createdFiles.includes(this._rel(dest))) {
      rmSync(dest, { recursive: true, force: true });
    }
    await this.installSkill(agentId, skillsDir);
    return true;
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
      .replace('{{REVERSA_POLICY}}', renderPolicyBlock({ outputFolder, forwardFolder }));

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

  // Cria a estrutura interna .reversa/. Com { reinstall: true } (reinstalação
  // sobre instalação existente), antes atualiza os arquivos que já existem.
  createReversaDir(answers, version, { reinstall = false } = {}) {
    const reversaDir = join(this.projectRoot, '.reversa');
    const configDir = join(reversaDir, '_config');

    this._mkdir(reversaDir);
    this._mkdir(configDir);
    this._mkdir(join(reversaDir, 'context'));

    // Estrutura forward (templates de corpo, scripts, hooks, setup)
    const manifest = reinstall ? loadManifest(this.projectRoot) : {};
    const refresh = path => {
      const rel = this._rel(path);
      const hash = manifest[rel] ?? manifest[rel.replaceAll('\\', '/')];
      return hash && lstatSync(path).isFile() && fileStatus(this.projectRoot, rel, hash) === 'intact';
    };
    this._installForwardAssets(reversaDir, answers, version, refresh);
    this.installSkillTemplates();

    // Política de edição do legado: config com default seguro + hook opcional
    const statePath = join(reversaDir, 'state.json');
    this.ensureReversaConfig(answers, existsSync(statePath) ? readJsonSafe(statePath) : null);
    const keptHooks = this.installPolicyHooks(reinstall ? manifest : undefined);

    if (reinstall) this._updateExistingInstall(answers, version);

    // state.json
    const stateTemplate = readFileSync(join(TEMPLATES_DIR, 'state.json'), 'utf8');
    const state = JSON.parse(stateTemplate.replace('{{VERSION}}', version));
    state.project = answers.project_name;
    state.user_name = answers.user_name;
    state.chat_language = answers.chat_language;
    state.doc_language = answers.doc_language;
    state.answer_mode = answers.answer_mode;
    state.output_folder = answers.output_folder;
    state.engines = answers.engines;
    state.agents = answers.agents;

    this._writeNew(statePath, JSON.stringify(state, null, 2));

    // config.toml — rendered with actual selections
    const configTemplate = readFileSync(join(TEMPLATES_DIR, 'config.toml'), 'utf8');
    const agentsList = answers.agents.map(a => `  "${a}"`).join(',\n');
    const enginesList = answers.engines.map(e => `  "${e}"`).join(',\n');
    const config = configTemplate
      .replace('name = ""', `name = "${answers.project_name}"`)
      .replace('name = ""', `name = "${answers.user_name}"`)
      .replace('chat_language = "pt-br"', `chat_language = "${answers.chat_language}"`)
      .replace('doc_language = "pt-br"', `doc_language = "${answers.doc_language}"`)
      .replace('folder = "_reversa_sdd"', `folder = "${answers.output_folder}"`)
      .replace(
        /\[agents\]\r?\ninstalled = \[[\s\S]*?\]/,
        `[agents]\ninstalled = [\n${agentsList}\n]`
      )
      .replace('installed = []', `installed = [\n${enginesList}\n]`)
      .replace('answer_mode = "chat"', `answer_mode = "${answers.answer_mode}"`);

    this._writeNew(join(reversaDir, 'config.toml'), config);
    this._writeNew(join(reversaDir, 'config.user.toml'),
      readFileSync(join(TEMPLATES_DIR, 'config.user.toml'), 'utf8'));

    // plan.md
    const planTemplate = readFileSync(join(TEMPLATES_DIR, 'plan.md'), 'utf8');
    const plan = planTemplate
      .replace('{{PROJECT}}', answers.project_name)
      .replace('{{DATE}}', new Date().toISOString().split('T')[0]);

    this._writeNew(join(reversaDir, 'plan.md'), plan);

    // version
    this._writeNew(join(reversaDir, 'version'), version);

    // manifest.yaml
    const now = new Date().toISOString();
    this._writeNew(join(configDir, 'manifest.yaml'), renderInstallManifest(answers, version, now, now));
    return keptHooks;
  }

  // Reinstalação: atualiza no lugar state.json, config.toml, version e
  // manifest.yaml com as novas respostas, sem perder o que o projeto já decidiu
  // ([specs] e doc_level do config.toml; fase, checkpoints e forward_folder do
  // state.json; data da instalação original). O que estiver ausente é criado
  // em seguida por createReversaDir, como numa instalação nova.
  _updateExistingInstall(answers, version) {
    const reversaDir = join(this.projectRoot, '.reversa');

    const statePath = join(reversaDir, 'state.json');
    if (existsSync(statePath)) {
      this._overwrite(statePath, JSON.stringify(reinstallState(readJsonSafe(statePath), answers, version), null, 2));
    }

    const configPath = join(reversaDir, 'config.toml');
    if (existsSync(configPath)) {
      this._overwrite(configPath, renderConfigToml(readFileSync(configPath, 'utf8'), answers, version));
    }

    const versionPath = join(reversaDir, 'version');
    if (existsSync(versionPath)) this._overwrite(versionPath, version);

    const manifestPath = join(reversaDir, '_config', 'manifest.yaml');
    if (existsSync(manifestPath)) {
      const now = new Date().toISOString();
      const installDate = /^\s*installDate:\s*(\S+)/m.exec(readFileSync(manifestPath, 'utf8'))?.[1] ?? now;
      this._overwrite(manifestPath, renderInstallManifest(answers, version, installDate, now));
    }
  }

  // Project-relative resources used by the documentation and n8n skills.
  installSkillTemplates(intact = new Set()) {
    const copy = rel => {
      const source = join(TEMPLATES_DIR, rel);
      if (statSync(source).isDirectory()) {
        for (const name of readdirSync(source)) copy(join(rel, name));
      } else {
        const dest = join(this.projectRoot, '.reversa', 'templates', rel);
        if (intact.has(this._rel(dest).replace(/\\/g, '/'))) {
          writeFileSync(dest, readFileSync(source));
          this._register(dest);
        } else {
          this._writeNew(dest, readFileSync(source));
        }
      }
    };
    for (const file of ['plan.md', 'state.json', 'documentation/viewer.html',
      'documentation/assets', 'documentation/pages', 'documentation/scripts']) copy(file);
  }

  // Copia body templates, scripts, hooks.yml e setup.json forward para .reversa/
  // Não sobrescreve arquivos pré-existentes (preserva edits do usuário em refresh)
  _installForwardAssets(reversaDir, answers, version, refresh = () => false) {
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
        if (statSync(srcFile).isFile() && (!existsSync(destFile) || refresh(destFile))) {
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
        if (statSync(srcFile).isFile() && (!existsSync(destFile) || refresh(destFile))) {
          writeFileSync(destFile, readFileSync(srcFile, 'utf8'), 'utf8');
          this._register(destFile);
        }
      }
    }

    // hooks.yml → .reversa/hooks.yml
    const hooksSrc = join(forwardSrc, 'hooks.yml');
    const hooksDest = join(reversaDir, 'hooks.yml');
    if (existsSync(hooksSrc) && (!existsSync(hooksDest) || refresh(hooksDest))) {
      writeFileSync(hooksDest, readFileSync(hooksSrc, 'utf8'), 'utf8');
      this._register(hooksDest);
    }

    // setup.json → .reversa/setup.json (com placeholders)
    const setupSrc = join(forwardSrc, 'setup.json');
    const setupDest = join(reversaDir, 'setup.json');
    if (existsSync(setupSrc) && !existsSync(setupDest)) {
      const rendered = readFileSync(setupSrc, 'utf8')
        .replace('{{VERSION}}', version)
        .replace('{{INSTALLED_AT}}', new Date().toISOString())
        .replace('{{PROJECT_NAME}}', answers.project_name ?? '');
      writeFileSync(setupDest, rendered, 'utf8');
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
      const rel = this._rel(destFile).replace(/\\/g, '/');
      const entry = lstatSync(destFile, { throwIfNoEntry: false });
      if (entry && !entry.isFile()) {
        kept.push(rel);
        continue;
      }
      if (this._writeNew(destFile, content) || !manifest) continue;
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

  // Adiciona _reversa_sdd/ e .reversa/config.user.toml ao .gitignore
  updateGitignore(outputFolder) {
    const gitignorePath = join(this.projectRoot, '.gitignore');
    const lines = [
      '',
      '# Reversa',
      '.reversa/config.user.toml',
      `${outputFolder}/`,
    ].join('\n');

    if (existsSync(gitignorePath)) {
      const existing = readFileSync(gitignorePath, 'utf8');
      if (!existing.includes('# Reversa')) {
        appendFileSync(gitignorePath, lines, 'utf8');
      }
    } else {
      writeFileSync(gitignorePath, lines.trimStart(), 'utf8');
      this._register(gitignorePath);
    }
  }

  // Salva a lista de arquivos criados em state.json
  saveCreatedFiles(removed = new Set()) {
    const statePath = join(this.projectRoot, '.reversa', 'state.json');
    if (!existsSync(statePath)) return;
    const state = readJsonSafe(statePath);
    state.skill_parents = [...new Set([...(state.skill_parents ?? []), ...this.skillParents])];
    const retained = (state.created_files ?? []).filter(path => !removed.has(path.replaceAll('\\', '/')));
    state.created_files = [...new Set([...retained, ...this.createdFiles]
      .map(path => path.replaceAll('\\', '/')))];
    writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
  }
}
