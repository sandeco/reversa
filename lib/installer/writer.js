import {
  existsSync, mkdirSync, writeFileSync,
  readFileSync, cpSync, appendFileSync,
  readdirSync, statSync, chmodSync, rmSync,
} from 'fs';
import { join, dirname, resolve, relative } from 'path';
import { fileURLToPath } from 'url';
import { askMergeStrategy } from './prompts.js';
import { readJsonSafe } from '../utils/json-safe.js';
import { renderPolicyBlock, getWritableFolders } from './policy.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');
const AGENTS_DIR = join(REPO_ROOT, 'agents');
const TEMPLATES_DIR = join(REPO_ROOT, 'templates');

export function tomlString(value) {
  return JSON.stringify(String(value));
}

const DEFAULT_FORWARD_FOLDER = '_reversa_forward';

// ---------------------------------------------------------------------------
// config.toml: o instalador controla apenas algumas chaves. O resto do arquivo
// pertence ao projeto — em especial a seção [specs], preenchida pelo Reversa
// depois que o usuário escolhe a organização das specs, e o doc_level de
// [analysis]. Numa reinstalação só o valor de cada chave gerenciada é trocado
// no lugar; comentários, outras chaves e seções ficam intactos.
// ---------------------------------------------------------------------------

function installerConfigEntries(answers, version) {
  return [
    ['project', 'name', answers.project_name],
    ['project', 'version', version],
    ['user', 'name', answers.user_name],
    ['user', 'chat_language', answers.chat_language],
    ['user', 'doc_language', answers.doc_language],
    ['output', 'folder', answers.output_folder],
    ['agents', 'installed', answers.agents],
    ['engines', 'installed', answers.engines],
    ['analysis', 'answer_mode', answers.answer_mode],
  ];
}

function tomlValue(value) {
  if (!Array.isArray(value)) return tomlString(value);
  if (value.length === 0) return '[]';
  return `[\n${value.map(v => `  ${tomlString(v)}`).join(',\n')}\n]`;
}

// Aplica as respostas do install sobre um config.toml: o template, numa
// instalação nova, ou o arquivo do projeto, numa reinstalação.
export function renderConfigToml(baseText, answers, version) {
  let text = baseText;
  for (const [section, key, value] of installerConfigEntries(answers, version)) {
    if (value === undefined) continue;
    text = setTomlValue(text, section, key, tomlValue(value));
  }
  return text;
}

// Substitui o valor de `key` em `[section]` preservando todo o resto do texto.
// Chave ausente é acrescentada ao fim da seção; seção ausente, ao fim do arquivo.
export function setTomlValue(text, section, key, rendered) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const value = rendered.replace(/\r?\n/g, eol);
  const { headers, entries } = tomlScan(text);

  const hit = entries.find(e => e.section === section && e.key === key);
  if (hit) return text.slice(0, hit.valueStart) + value + text.slice(hit.valueEnd);

  const line = `${key} = ${value}`;
  const last = entries.filter(e => e.section === section).at(-1);
  const header = headers.find(h => h.section === section);
  if (last || header) {
    const at = last ? tomlLineEnd(text, last.valueEnd) : header.end;
    return text.slice(0, at) + eol + line + text.slice(at);
  }
  const sep = text === '' || text.endsWith('\n') ? '' : eol;
  return `${text}${sep}${eol}[${section}]${eol}${line}${eol}`;
}

// Índice do terminador (\n ou \r\n) da linha que contém `pos`.
function tomlLineEnd(text, pos) {
  const k = text.indexOf('\n', pos);
  if (k === -1) return text.length;
  return k > 0 && text[k - 1] === '\r' ? k - 1 : k;
}

// Cabeçalhos de seção e pares chave/valor do documento, com o intervalo de
// cada valor, sem se perder dentro de valores multilinha (arrays, strings).
function tomlScan(text) {
  const headers = [];
  const entries = [];
  let section = '';
  let i = 0;
  while (i < text.length) {
    let j = i;
    while (text[j] === ' ' || text[j] === '\t') j++;
    const end = tomlLineEnd(text, j);
    if (text[j] === '[') {
      const m = /^\[\[?\s*(.*?)\s*\]\]?/.exec(text.slice(j, end));
      section = m ? m[1] : '';
      headers.push({ section, end });
    } else if (j < end && text[j] !== '#') {
      const eq = tomlKeyEnd(text, j, end);
      if (eq !== -1) {
        let v = eq + 1;
        while (text[v] === ' ' || text[v] === '\t') v++;
        const valueEnd = tomlValueEnd(text, v);
        entries.push({ section, key: text.slice(j, eq).trim(), valueStart: v, valueEnd });
        j = valueEnd;
      }
    }
    const next = text.indexOf('\n', j);
    i = next === -1 ? text.length : next + 1;
  }
  return { headers, entries };
}

// Posição do `=` que separa chave e valor (ignorando chaves entre aspas).
function tomlKeyEnd(text, start, end) {
  for (let k = start; k < end; k++) {
    if (text[k] === '"' || text[k] === "'") {
      const close = text.indexOf(text[k], k + 1);
      if (close === -1 || close >= end) return -1;
      k = close;
    } else if (text[k] === '=') {
      return k;
    }
  }
  return -1;
}

// Fim (exclusivo) do valor que começa em `i`: strings básicas e literais
// (inclusive multilinha), arrays e inline tables aninhados (com comentários e
// quebras de linha) e valores simples, que vão até o comentário ou o fim da linha.
function tomlValueEnd(text, i) {
  const n = text.length;
  const multi = text.startsWith('"""', i) ? '"""' : text.startsWith("'''", i) ? "'''" : null;
  if (multi) {
    let j = i + 3;
    while (j < n && !text.startsWith(multi, j)) j += multi === '"""' && text[j] === '\\' ? 2 : 1;
    j = Math.min(j + 3, n);
    for (let extra = 0; extra < 2 && text[j] === multi[0]; extra++) j++;
    return j;
  }
  const quote = text[i];
  if (quote === '"' || quote === "'") {
    let j = i + 1;
    while (j < n && text[j] !== quote && text[j] !== '\n') j += quote === '"' && text[j] === '\\' ? 2 : 1;
    return text[j] === quote ? j + 1 : j;
  }
  if (quote === '[' || quote === '{') {
    let depth = 0;
    let j = i;
    while (j < n) {
      const c = text[j];
      if (c === '"' || c === "'") { j = tomlValueEnd(text, j); continue; }
      if (c === '#') { while (j < n && text[j] !== '\n') j++; continue; }
      if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') depth--;
      j++;
      if (depth === 0) return j;
    }
    return n;
  }
  let j = i;
  while (j < n && text[j] !== '\n' && text[j] !== '#') j++;
  while (j > i && /\s/.test(text[j - 1])) j--;
  return j;
}

// Campos do state.json que o install pergunta e que a reinstalação atualiza.
// Todo o resto (phase, completed, checkpoints, doc_level, created_files...) é
// estado do projeto e é mantido.
const STATE_FIELDS_FROM_ANSWERS = [
  ['project', 'project_name'],
  ['user_name', 'user_name'],
  ['chat_language', 'chat_language'],
  ['doc_language', 'doc_language'],
  ['answer_mode', 'answer_mode'],
  ['output_folder', 'output_folder'],
  ['engines', 'engines'],
  ['agents', 'agents'],
];

function reinstallState(state, answers, version) {
  const next = { ...state, version };
  for (const [field, answer] of STATE_FIELDS_FROM_ANSWERS) {
    // JSON.stringify descarta undefined: atribuí-lo apagaria o valor gravado
    if (answers[answer] !== undefined) next[field] = answers[answer];
  }
  // forward_folder não é perguntado no install: mantém a pasta já registrada
  next.forward_folder = answers.forward_folder ?? state.forward_folder ?? DEFAULT_FORWARD_FOLDER;
  return next;
}

function renderInstallManifest(answers, version, installDate, lastUpdated) {
  const list = (items) => (items ?? []).map(item => `  - ${item}`).join('\n');
  return `installation:\n  version: ${version}\n  installDate: ${installDate}\n  lastUpdated: ${lastUpdated}\n\nengines:\n${list(answers.engines)}\n\nagents:\n${list(answers.agents)}\n`;
}

export class Writer {
  constructor(projectRoot) {
    this.projectRoot = projectRoot;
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

    this._mkdir(dirname(dest));
    cpSync(src, dest, { recursive: true });
    this._restoreExecutables(join(dest, 'scripts'));
    this._register(dest);              // directory → uninstall tracking
    this._registerFilesInDir(dest);    // individual files → manifest tracking
  }

  // Reinstalação: troca a skill já instalada pela versão do pacote, como no
  // update, salvo se o usuário modificou algum arquivo dela (modifiedFiles:
  // caminhos relativos POSIX do manifesto). Retorna false quando a mantém.
  async replaceSkill(agentId, skillsDir, modifiedFiles = []) {
    const dest = join(this.projectRoot, skillsDir, agentId);
    const rel = this._rel(dest);
    if (modifiedFiles.some(f => f === rel || f.startsWith(`${rel}/`))) return false;
    // Pasta compartilhada por várias engines (.agents/skills): troca uma vez só;
    // nas chamadas seguintes ela já é a cópia feita nesta execução.
    if (existsSync(join(AGENTS_DIR, agentId)) && !this.createdFiles.includes(rel)) {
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
  // sobre instalação existente), atualiza state.json, config.toml, version e
  // manifest.yaml com as novas respostas sem perder o que o projeto já decidiu.
  createReversaDir(answers, version, { reinstall = false } = {}) {
    const reversaDir = join(this.projectRoot, '.reversa');
    const configDir = join(reversaDir, '_config');

    this._mkdir(reversaDir);
    this._mkdir(configDir);
    this._mkdir(join(reversaDir, 'context'));

    // Estrutura forward (templates de corpo, scripts, hooks, setup)
    this._installForwardAssets(reversaDir, answers, version);

    // Política de edição do legado: config com default seguro + hook opcional
    this.ensureReversaConfig();
    this.installPolicyHooks();

    // state.json
    const statePath = join(reversaDir, 'state.json');
    if (reinstall && existsSync(statePath)) {
      this._overwrite(statePath, JSON.stringify(reinstallState(readJsonSafe(statePath), answers, version), null, 2));
    } else {
      const stateTemplate = readFileSync(join(TEMPLATES_DIR, 'state.json'), 'utf8');
      const state = JSON.parse(stateTemplate.replace('{{VERSION}}', version));
      state.project = answers.project_name;
      state.user_name = answers.user_name;
      state.chat_language = answers.chat_language;
      state.doc_language = answers.doc_language;
      state.answer_mode = answers.answer_mode;
      state.output_folder = answers.output_folder;
      state.forward_folder = answers.forward_folder ?? DEFAULT_FORWARD_FOLDER;
      state.engines = answers.engines;
      state.agents = answers.agents;
      this._writeNew(statePath, JSON.stringify(state, null, 2));
    }

    // config.toml — chaves do instalador renderizadas com as respostas
    const configPath = join(reversaDir, 'config.toml');
    if (reinstall && existsSync(configPath)) {
      this._overwrite(configPath, renderConfigToml(readFileSync(configPath, 'utf8'), answers, version));
    } else {
      const configTemplate = readFileSync(join(TEMPLATES_DIR, 'config.toml'), 'utf8');
      this._writeNew(configPath, renderConfigToml(configTemplate, answers, version));
    }
    this._writeNew(join(reversaDir, 'config.user.toml'),
      readFileSync(join(TEMPLATES_DIR, 'config.user.toml'), 'utf8'));

    // plan.md
    const planTemplate = readFileSync(join(TEMPLATES_DIR, 'plan.md'), 'utf8');
    const plan = planTemplate
      .replace('{{PROJECT}}', answers.project_name)
      .replace('{{DATE}}', new Date().toISOString().split('T')[0]);

    this._writeNew(join(reversaDir, 'plan.md'), plan);

    // version
    const versionPath = join(reversaDir, 'version');
    if (reinstall) this._overwrite(versionPath, version);
    else this._writeNew(versionPath, version);

    // manifest.yaml (numa reinstalação, mantém a data da instalação original)
    const installManifestPath = join(configDir, 'manifest.yaml');
    const now = new Date().toISOString();
    if (reinstall && existsSync(installManifestPath)) {
      const previous = /^\s*installDate:\s*(\S+)/m.exec(readFileSync(installManifestPath, 'utf8'));
      this._overwrite(installManifestPath, renderInstallManifest(answers, version, previous?.[1] ?? now, now));
    } else {
      this._writeNew(installManifestPath, renderInstallManifest(answers, version, now, now));
    }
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
          if (flavor === 'sh' && process.platform !== 'win32') {
            try { chmodSync(destFile, 0o755); } catch { /* ignore */ }
          }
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
      setup.paths['forward-dir'] = answers.forward_folder ?? DEFAULT_FORWARD_FOLDER;
      writeFileSync(setupDest, JSON.stringify(setup, null, 2) + '\n', 'utf8');
      this._register(setupDest);
    }
  }

  // Cria .reversa/reversa-config.json com o default seguro (allowLegacyEdits: false).
  // Só cria se ausente: o conteúdo pertence ao usuário e jamais é sobrescrito (RF-12).
  // Retorna true se o arquivo foi criado nesta chamada.
  ensureReversaConfig() {
    const src = join(TEMPLATES_DIR, 'reversa-config.json');
    if (!existsSync(src)) return false;
    const dest = join(this.projectRoot, '.reversa', 'reversa-config.json');
    return this._writeNew(dest, readFileSync(src, 'utf8'));
  }

  // Instala os hooks da política (script PreToolUse do Claude Code + README de
  // instalação) em .reversa/hooks/. Enforcement duro opcional: o wiring no
  // .claude/settings.json é passo manual documentado no README.
  installPolicyHooks() {
    const srcDir = join(TEMPLATES_DIR, 'hooks');
    if (!existsSync(srcDir)) return;
    for (const file of readdirSync(srcDir)) {
      const srcFile = join(srcDir, file);
      if (!statSync(srcFile).isFile()) continue;
      this._writeNew(join(this.projectRoot, '.reversa', 'hooks', file), readFileSync(srcFile, 'utf8'));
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
        if (flavor === 'sh' && process.platform !== 'win32') {
          try { chmodSync(destFile, 0o755); } catch { /* ignore */ }
        }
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
  updateGitignore(outputFolder, forwardFolder = '_reversa_forward') {
    const gitignorePath = join(this.projectRoot, '.gitignore');
    const folders = getWritableFolders({ outputFolder, forwardFolder });
    const lines = [
      '',
      '# Reversa',
      '.reversa/config.user.toml',
      ...folders.map(f => f.startsWith('.reversa/') ? null : f).filter(Boolean),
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
  saveCreatedFiles() {
    const statePath = join(this.projectRoot, '.reversa', 'state.json');
    if (!existsSync(statePath)) return;
    const state = readJsonSafe(statePath);
    state.created_files = [...new Set([...(state.created_files ?? []), ...this.createdFiles])];
    writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
  }
}
