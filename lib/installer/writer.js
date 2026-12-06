import {
  existsSync, mkdirSync, writeFileSync,
  readFileSync, cpSync, appendFileSync,
  readdirSync, statSync, chmodSync, unlinkSync,
} from 'fs';
import { join, dirname, resolve, relative, isAbsolute } from 'path';
import { fileURLToPath } from 'url';
import { askMergeStrategy } from './prompts.js';
import { readJsonSafe } from '../utils/json-safe.js';
import { toPosix, isSafeFolderName, isInsideProject } from '../utils/paths.js';
import { renderPolicyBlock } from './policy.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');
const AGENTS_DIR = join(REPO_ROOT, 'agents');
const TEMPLATES_DIR = join(REPO_ROOT, 'templates');

// ID de agente válido: nome simples de pasta, sem separadores nem `..`
function isAgentId(id) {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9._-]*$/i.test(id) && !id.includes('..');
}

function listFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

// Campos de pasta para reversa-config.json: só os válidos e diferentes do padrão
function customFolders({ outputFolder, forwardFolder } = {}) {
  const out = {};
  if (isSafeFolderName(outputFolder) && outputFolder !== '_reversa_sdd') out.outputFolder = outputFolder;
  if (isSafeFolderName(forwardFolder) && forwardFolder !== '_reversa_forward') out.forwardFolder = forwardFolder;
  return out;
}

// Escapa um valor para string básica TOML ("...")
function tomlString(value) {
  return '"' + String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
    + '"';
}

export class Writer {
  constructor(projectRoot) {
    this.projectRoot = projectRoot;
    this.createdFiles = [];   // dirs + files — used by uninstall via state.json
    this.manifestPaths = [];  // files only — used to build SHA-256 manifest
  }

  // Normalises an absolute path to project-relative, always with `/`
  _rel(absPath) {
    return toPosix(relative(resolve(this.projectRoot), resolve(absPath)));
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
    // Só IDs do catálogo do pacote: nome simples, pasta existente em agents/
    if (!isAgentId(agentId) || !existsSync(join(AGENTS_DIR, agentId))) {
      console.warn(`  Agente não encontrado: ${agentId}`);
      return;
    }
    const src = join(AGENTS_DIR, agentId);
    const dest = join(this.projectRoot, skillsDir, agentId);

    if (existsSync(dest)) {
      // Pasta já existe (instalação interrompida ou reinstalação): completa os
      // arquivos do pacote que faltam e rastreia só os idênticos ao pacote.
      // Arquivos diferentes ou que não são do pacote ficam intocados.
      let tracked = 0;
      for (const file of listFiles(src)) {
        const target = join(dest, relative(src, file));
        if (!isInsideProject(this.projectRoot, target)) continue;
        const rel = this._rel(target);
        const content = readFileSync(file);
        if (!existsSync(target)) {
          this._mkdir(dirname(target));
          writeFileSync(target, content);
        } else if (!readFileSync(target).equals(content)) {
          continue;
        }
        if (!this.manifestPaths.includes(rel)) this.manifestPaths.push(rel);
        tracked++;
      }
      if (tracked > 0) {
        this._restoreExecutables(join(dest, 'scripts'));
        const destRel = this._rel(dest);
        if (!this.createdFiles.includes(destRel)) this.createdFiles.push(destRel);
      }
      return;
    }

    this._mkdir(dirname(dest));
    cpSync(src, dest, { recursive: true });
    this._restoreExecutables(join(dest, 'scripts'));
    this._register(dest);              // directory → uninstall tracking
    this._registerFilesInDir(dest);    // individual files → manifest tracking
  }

  // Atualiza uma skill instalada arquivo a arquivo (usado pelo update):
  // sobrescreve os arquivos do pacote, pula os que o usuário modificou
  // (modifiedSet), nunca sobrescreve arquivo existente que o manifest não
  // rastreia (trackedSet; vazio = instalação antiga sem manifest) e remove
  // apenas os rastreados e intactos (intactSet) que saíram do pacote.
  refreshSkill(agentId, skillsDir, { modifiedSet = new Set(), intactSet = new Set(), trackedSet = new Set() } = {}) {
    if (!isAgentId(agentId) || !existsSync(join(AGENTS_DIR, agentId))) return;
    const src = join(AGENTS_DIR, agentId);
    const dest = join(this.projectRoot, skillsDir, agentId);
    const destRel = this._rel(dest);

    const pkgFiles = new Set();
    for (const file of listFiles(src)) {
      const inSkill = toPosix(relative(src, file));
      pkgFiles.add(inSkill);
      const target = join(dest, inSkill);
      if (!isInsideProject(this.projectRoot, target)) continue;
      const rel = this._rel(target);
      if (modifiedSet.has(rel)) continue;
      const content = readFileSync(file);
      if (existsSync(target) && trackedSet.size > 0 && !trackedSet.has(rel)
          && !readFileSync(target).equals(content)) {
        continue; // arquivo do usuário com o mesmo nome de um arquivo do pacote
      }
      this._mkdir(dirname(target));
      writeFileSync(target, content);
      if (!this.manifestPaths.includes(rel)) this.manifestPaths.push(rel);
    }

    for (const rel of intactSet) {
      const abs = resolve(this.projectRoot, rel);
      const inSkill = toPosix(relative(dest, abs));
      if (!inSkill || inSkill.startsWith('..') || isAbsolute(inSkill)) continue;
      if (!isInsideProject(this.projectRoot, abs)) continue;
      if (pkgFiles.has(inSkill)) continue;
      try { unlinkSync(abs); } catch { /* já ausente */ }
    }

    this._restoreExecutables(join(dest, 'scripts'));
    if (!this.createdFiles.includes(destRel)) this.createdFiles.push(destRel);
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
    this.ensureReversaConfig({ outputFolder: answers.output_folder, forwardFolder: answers.forward_folder });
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
    state.engines = answers.engines;
    state.agents = answers.agents;

    const statePath = join(reversaDir, 'state.json');
    this._writeNew(statePath, JSON.stringify(state, null, 2));

    // config.toml — rendered with actual selections
    const configTemplate = readFileSync(join(TEMPLATES_DIR, 'config.toml'), 'utf8');
    const agentsList = answers.agents.map(a => `  ${tomlString(a)}`).join(',\n');
    const enginesList = answers.engines.map(e => `  ${tomlString(e)}`).join(',\n');
    // Replacers em função: valores do usuário não passam por padrões `$&` do replace
    const config = configTemplate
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
    this._writeNew(join(reversaDir, 'config.user.toml'),
      readFileSync(join(TEMPLATES_DIR, 'config.user.toml'), 'utf8'));

    // plan.md
    const planTemplate = readFileSync(join(TEMPLATES_DIR, 'plan.md'), 'utf8');
    const plan = planTemplate
      .replace('{{PROJECT}}', () => answers.project_name ?? '')
      .replace('{{DATE}}', new Date().toISOString().split('T')[0]);

    this._writeNew(join(reversaDir, 'plan.md'), plan);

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

    // setup.json → .reversa/setup.json (com placeholders)
    const setupSrc = join(forwardSrc, 'setup.json');
    const setupDest = join(reversaDir, 'setup.json');
    if (existsSync(setupSrc) && !existsSync(setupDest)) {
      // Monta como objeto: valores do usuário entram escapados pelo JSON.stringify
      const setup = JSON.parse(readFileSync(setupSrc, 'utf8').replace(/^﻿/, ''));
      setup['reversa-version'] = version;
      setup['installed-at'] = new Date().toISOString();
      setup['project-name'] = answers.project_name ?? '';
      if (setup.paths) {
        if (isSafeFolderName(answers.output_folder)) setup.paths['sdd-dir'] = answers.output_folder;
        if (isSafeFolderName(answers.forward_folder)) setup.paths['forward-dir'] = answers.forward_folder;
      }
      writeFileSync(setupDest, JSON.stringify(setup, null, 2) + '\n', 'utf8');
      this._register(setupDest);
    }

    // Templates compartilhados do time Docs → .reversa/documentation/
    this.installDocumentationTemplates();
  }

  // Copia templates/documentation do pacote para .reversa/documentation/ do
  // projeto (scripts, pages, assets e viewer que o time Docs usa). Com
  // modifiedSet (update), sobrescreve tudo exceto o que o usuário modificou;
  // sem ele (install), só cria o que falta.
  installDocumentationTemplates(modifiedSet, trackedSet) {
    const srcDir = join(TEMPLATES_DIR, 'documentation');
    if (!existsSync(srcDir)) return;
    const destDir = join(this.projectRoot, '.reversa', 'documentation');
    for (const file of listFiles(srcDir)) {
      const target = join(destDir, relative(srcDir, file));
      if (!isInsideProject(this.projectRoot, target)) continue;
      const rel = this._rel(target);
      const content = readFileSync(file);
      if (existsSync(target)) {
        // install: só cria o que falta; update: pula modificados e arquivos
        // existentes que o manifest não rastreia
        if (!modifiedSet || modifiedSet.has(rel)) continue;
        if (trackedSet && trackedSet.size > 0 && !trackedSet.has(rel) && !readFileSync(target).equals(content)) continue;
      }
      this._mkdir(dirname(target));
      writeFileSync(target, content);
      this._register(target);
    }
  }

  // Cria .reversa/reversa-config.json com o default seguro (allowLegacyEdits: false).
  // Só cria se ausente: o conteúdo pertence ao usuário e jamais é sobrescrito (RF-12).
  // Retorna true se o arquivo foi criado nesta chamada.
  //
  // Pastas de saída personalizadas (diferentes do padrão) são gravadas aqui, e
  // não só no state.json: o hook da política lê as pastas liberadas desta
  // config, que o agente não pode editar.
  ensureReversaConfig({ outputFolder, forwardFolder } = {}) {
    const src = join(TEMPLATES_DIR, 'reversa-config.json');
    if (!existsSync(src)) return false;
    const dest = join(this.projectRoot, '.reversa', 'reversa-config.json');
    if (existsSync(dest)) return false;
    const config = JSON.parse(readFileSync(src, 'utf8'));
    Object.assign(config, customFolders({ outputFolder, forwardFolder }));
    return this._writeNew(dest, JSON.stringify(config, null, 2) + '\n');
  }

  _readPolicyConfig() {
    const dest = join(this.projectRoot, '.reversa', 'reversa-config.json');
    if (!existsSync(dest)) return null;
    try {
      const config = readJsonSafe(dest);
      return config && typeof config === 'object' && !Array.isArray(config) ? config : null;
    } catch { return null; }
  }

  // Instalações anteriores à 1.3.7 guardavam a pasta personalizada só no
  // state.json. Devolve os campos de pasta que faltam na config. O chamador
  // pede confirmação ao usuário antes de gravá-los: o state.json é editável
  // pelo agente e não pode ampliar sozinho as pastas liberadas.
  pendingConfigFolders({ outputFolder, forwardFolder } = {}) {
    const add = customFolders({ outputFolder, forwardFolder });
    // Sem config (instalação anterior à política): todas as pastas personalizadas
    // são propostas e as aceitas entram na config criada pelo ensureReversaConfig
    if (!existsSync(join(this.projectRoot, '.reversa', 'reversa-config.json'))) return add;
    const config = this._readPolicyConfig();
    if (!config) return {};
    return Object.fromEntries(Object.entries(add).filter(([k]) => config[k] === undefined));
  }

  // Grava as pastas informadas pelo usuário na config da política, sem tocar
  // nos demais campos. Pasta igual ao padrão remove o campo correspondente.
  writeConfigFolders({ outputFolder, forwardFolder } = {}) {
    const config = this._readPolicyConfig();
    if (!config) return false;
    const custom = customFolders({ outputFolder, forwardFolder });
    if (outputFolder !== undefined) {
      if (custom.outputFolder) config.outputFolder = custom.outputFolder; else delete config.outputFolder;
    }
    if (forwardFolder !== undefined) {
      if (custom.forwardFolder) config.forwardFolder = custom.forwardFolder; else delete config.forwardFolder;
    }
    writeFileSync(join(this.projectRoot, '.reversa', 'reversa-config.json'), JSON.stringify(config, null, 2) + '\n', 'utf8');
    return true;
  }

  // Instala os hooks da política (script PreToolUse do Claude Code + README de
  // instalação) em .reversa/hooks/. Enforcement duro opcional: o wiring no
  // .claude/settings.json é passo manual documentado no README.
  // Com modifiedSet (update), atualiza os arquivos que o usuário não modificou.
  installPolicyHooks(modifiedSet) {
    const srcDir = join(TEMPLATES_DIR, 'hooks');
    if (!existsSync(srcDir)) return;
    for (const file of readdirSync(srcDir)) {
      const srcFile = join(srcDir, file);
      if (!statSync(srcFile).isFile()) continue;
      const dest = join(this.projectRoot, '.reversa', 'hooks', file);
      if (modifiedSet && existsSync(dest) && !modifiedSet.has(this._rel(dest))) {
        writeFileSync(dest, readFileSync(srcFile, 'utf8'), 'utf8');
        this._register(dest);
        continue;
      }
      this._writeNew(dest, readFileSync(srcFile, 'utf8'));
    }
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
      } else if (!existing.split(/\r?\n/).some(l => l.trim() === `${outputFolder}/`)) {
        // Reinstalação com outra pasta de saída: acrescenta só a linha nova
        appendFileSync(gitignorePath, `${existing.endsWith('\n') ? '' : '\n'}${outputFolder}/\n`, 'utf8');
      }
    } else {
      writeFileSync(gitignorePath, lines.trimStart(), 'utf8');
      this._register(gitignorePath);
    }
  }

  // Salva a lista de arquivos criados em state.json
  saveCreatedFiles() {
    const statePath = join(this.projectRoot, '.reversa', 'state.json');
    if (!existsSync(statePath)) return;
    const state = readJsonSafe(statePath);
    state.created_files = [...new Set([...(state.created_files ?? []).map(toPosix), ...this.createdFiles])];
    writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
  }
}
