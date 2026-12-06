#!/usr/bin/env node
// Hook PreToolUse (Claude Code) do Reversa: enforcement duro e opcional da
// política de edição do legado definida em .reversa/reversa-config.json.
//
// Bloqueia Write/Edit fora das pastas próprias do Reversa quando a política
// proíbe (allowLegacyEdits=false, config ausente/inválida, ou caminho fora de
// allowedPaths). Falha segura: qualquer erro de leitura ou parse = bloqueado.
//
// Alcance: cobre as ferramentas de edição de arquivo. Comandos de terminal
// (Bash) não passam por aqui; veja README.md.
//
// Instalação: ver README.md nesta pasta.

import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { join, resolve, relative, isAbsolute, dirname } from 'node:path';
import { tmpdir, homedir } from 'node:os';

const CONFIG_REL = '.reversa/reversa-config.json';

// Arquivos que configuram o próprio enforcement: o agente nunca escreve neles
const PROTECTED_FILES = [CONFIG_REL, '.claude/settings.json', '.claude/settings.local.json'];
const PROTECTED_DIRS = ['.reversa/hooks'];

// Pastas sempre graváveis do Reversa. As configuráveis vêm da config protegida,
// nunca do state.json, que o agente pode editar.
const DEFAULT_FOLDERS = ['.reversa', '_reversa_sdd', '_reversa_docs', '_reversa_forward', '_reversa_bugs', '_reversa_refactor', '_reversa_n8n'];

// Distinção de maiúsculas depende do volume (Windows e macOS costumam não
// distinguir, mas há exceções); é detectada na raiz do projeto em main()
let CASE_INSENSITIVE = process.platform === 'win32';
const fold = (s) => (CASE_INSENSITIVE ? s.toLowerCase() : s);
const toPosix = (s) => s.replace(/\\/g, '/');

function detectCaseInsensitive(projectRoot) {
  const probe = join(projectRoot, '.reversa');
  if (existsSync(probe)) return existsSync(join(projectRoot, '.REVERSA'));
  return process.platform === 'win32' || process.platform === 'darwin';
}

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
  process.exit(0);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, ''));
}

// Caminho físico: resolve links do ancestral existente mais próximo
function physical(p) {
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    rest.unshift(cur.slice(parent.length).replace(/^[\\/]/, ''));
    cur = parent;
  }
  let real = cur;
  try { real = realpathSync.native(cur); } catch { /* mantém o lexical */ }
  return rest.length ? resolve(real, ...rest) : real;
}

function isWithin(base, target) {
  const rel = relative(base, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

// Raiz do projeto: $CLAUDE_PROJECT_DIR quando o Claude Code a informa; senão o
// ancestral mais próximo do cwd que contém .reversa/ (sessão em subpasta)
function findProjectRoot(cwd) {
  if (process.env.CLAUDE_PROJECT_DIR) return resolve(process.env.CLAUDE_PROJECT_DIR);
  let cur = resolve(cwd);
  for (;;) {
    if (existsSync(join(cur, '.reversa'))) return cur;
    const parent = dirname(cur);
    if (parent === cur) return resolve(cwd);
    cur = parent;
  }
}

function isSafeFolder(name) {
  if (typeof name !== 'string') return false;
  const n = toPosix(name).trim().replace(/\/+$/, '');
  if (!n || n.startsWith('/') || /^[A-Za-z]:/.test(n)) return false;
  return n.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

// Glob simples relativo à raiz: `*` (sem `/`), `?` (um char sem `/`), `**`
// (qualquer coisa); `**/` também casa zero pastas (src/**/*.js casa src/a.js)
function globToRegex(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\u0001')
    .replace(/\*\*/g, '\u0002')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0001/g, '(?:.*/)?')
    .replace(/\u0002/g, '.*');
  return new RegExp(`^${escaped}$`, CASE_INSENSITIVE ? 'i' : '');
}

// Padrões que escapam da raiz são ignorados (EC-03)
function isValidPattern(p) {
  if (typeof p !== 'string' || p.length === 0) return false;
  if (isAbsolute(p) || /^[A-Za-z]:/.test(p)) return false;
  if (p.split('/').includes('..')) return false;
  return true;
}

function main() {
  let payload;
  try {
    payload = JSON.parse(readFileSync(0, 'utf8').replace(/^﻿/, ''));
  } catch {
    deny('A política do Reversa não conseguiu ler a requisição da ferramenta; falha segura = bloqueado.');
  }

  const toolName = payload.tool_name ?? '';
  if (!['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(toolName)) process.exit(0);

  const target = payload.tool_input?.file_path ?? payload.tool_input?.notebook_path;
  if (!target || typeof target !== 'string') process.exit(0);

  const cwd = payload.cwd ?? process.cwd();
  const projectRoot = physical(findProjectRoot(cwd));
  CASE_INSENSITIVE = detectCaseInsensitive(projectRoot);
  const abs = physical(isAbsolute(target) ? target : resolve(cwd, target));
  const rel = toPosix(relative(projectRoot, abs));

  // Fora da raiz do projeto: só a pasta temporária do sistema e ~/.claude
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    const allowedOutside = [physical(tmpdir()), physical(join(homedir(), '.claude'))];
    if (allowedOutside.some((base) => isWithin(base, abs))) process.exit(0);
    deny(`A política do Reversa proíbe escrever fora da raiz do projeto (\`${toPosix(abs)}\`). Fora dela só a pasta temporária do sistema e ~/.claude são liberadas.`);
  }

  const relKey = fold(rel);

  // Arquivos do enforcement só mudam pela mão do usuário (EC-07). Compara pelo
  // caminho pedido e pelo destino físico, caso algum deles seja um link
  const requested = toPosix(relative(projectRoot, resolve(isAbsolute(target) ? target : resolve(cwd, target))));
  const protectedReal = PROTECTED_FILES.map((f) => fold(toPosix(relative(projectRoot, physical(join(projectRoot, f))))));
  const isProtected = (r) => {
    const k = fold(r);
    return PROTECTED_FILES.some((f) => k === fold(f)) || protectedReal.includes(k)
      || PROTECTED_DIRS.some((d) => k.startsWith(fold(d) + '/'));
  };
  if (isProtected(rel) || isProtected(requested)) {
    deny(`A política do Reversa proíbe o agente de criar ou editar \`${rel}\`. Esse arquivo configura a própria política; alterações nele são ato exclusivo do usuário.`);
  }

  const configPath = join(projectRoot, '.reversa', 'reversa-config.json');
  let config = null;
  let configError = null;
  if (existsSync(configPath)) {
    try {
      config = readJson(configPath);
      if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('não é um objeto JSON');
    } catch (err) {
      configError = err.message;
      config = null;
    }
  }

  // Pastas próprias do Reversa: sempre graváveis (RF-07)
  const folders = [...DEFAULT_FOLDERS];
  if (config && isSafeFolder(config.outputFolder)) folders.push(toPosix(config.outputFolder).replace(/\/+$/, ''));
  if (config && isSafeFolder(config.forwardFolder)) folders.push(toPosix(config.forwardFolder).replace(/\/+$/, ''));
  for (const folder of folders) {
    const key = fold(folder);
    if (relKey === key || relKey.startsWith(`${key}/`)) process.exit(0);
  }

  const howToFree = `Para liberar, edite \`${CONFIG_REL}\` com {"version": 1, "allowLegacyEdits": true, "allowedPaths": ["<globs desejados>"]}.`;

  if (!existsSync(configPath)) {
    deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: \`${CONFIG_REL}\` ausente (equivale a allowLegacyEdits=false). ${howToFree}`);
  }

  if (configError) {
    deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: \`${CONFIG_REL}\` inválido (${configError}); falha segura = bloqueado. Peça ao usuário para corrigir o JSON.`);
  }

  if (config.allowLegacyEdits !== true) {
    const shown = typeof config.allowLegacyEdits === 'boolean' ? config.allowLegacyEdits : `${JSON.stringify(config.allowLegacyEdits)} (tipo inválido, tratado como false)`;
    deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: allowLegacyEdits=${shown}. ${howToFree}`);
  }

  if (config.allowedPaths !== undefined && !Array.isArray(config.allowedPaths)) {
    deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: allowedPaths com tipo inválido (${JSON.stringify(config.allowedPaths)}); falha segura = bloqueado. Use uma lista de globs em \`${CONFIG_REL}\`.`);
  }

  const rawList = config.allowedPaths ?? [];
  const patterns = rawList.filter(isValidPattern);

  // allowLegacyEdits=true sem allowedPaths: liberação irrestrita
  if (rawList.length === 0) process.exit(0);

  // Lista preenchida mas 100% inválida (padrões que escapam da raiz): falha segura
  if (patterns.length === 0) {
    deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: allowLegacyEdits=true, mas todos os padrões de allowedPaths são inválidos (caminho absoluto ou \`..\`) e foram ignorados. Corrija os globs em \`${CONFIG_REL}\` (relativos à raiz, com /).`);
  }

  for (const pattern of patterns) {
    if (globToRegex(pattern).test(rel)) process.exit(0);
  }

  deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: allowLegacyEdits=true, allowedPaths=${JSON.stringify(patterns)}, e o caminho não casa com nenhum padrão. Para liberar, adicione o glob correspondente em allowedPaths de \`${CONFIG_REL}\`.`);
}

main();
