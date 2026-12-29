#!/usr/bin/env node
// Hook PreToolUse (Claude Code) do Reversa: enforcement duro e opcional da
// política de edição do legado definida em .reversa/reversa-config.json.
//
// Bloqueia Write/Edit fora das pastas próprias do Reversa quando a política
// proíbe (allowLegacyEdits=false, config ausente/inválida, ou caminho fora de
// allowedPaths). Falha segura: qualquer erro de leitura ou parse = bloqueado.
//
// Instalação: ver README.md nesta pasta.

import { realpathSync, statSync, lstatSync, readFileSync, existsSync } from 'node:fs';
import { basename, dirname, sep, join, resolve, relative, isAbsolute } from 'node:path';

const CONFIG_REL = '.reversa/reversa-config.json';

function readJsonNoBom(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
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

// Pastas sempre graváveis do Reversa (configuração protegida)
function reversaFolders(projectRoot) {
  let output = '_reversa_sdd';
  let forward = '_reversa_forward';
  try {
    const policy = readJsonNoBom(join(projectRoot, CONFIG_REL));
    if (typeof policy.outputFolder === 'string' && policy.outputFolder) output = policy.outputFolder;
    if (typeof policy.forwardFolder === 'string' && policy.forwardFolder) forward = policy.forwardFolder;
  } catch { /* defaults */ }
  return ['.reversa', output, '_reversa_docs', forward, '_reversa_bugs', '_reversa_refactor'];
}

// Pasta gravável como o agente a escreve: relativa à raiz, com `/`, sem `./` nem
// barra final (F11). A que fica vazia ou sai da raiz não libera nada.
function normalizeFolder(folder) {
  const path = folder.replace(/\\/g, '/');
  if (isAbsolute(path) || /^[A-Za-z]:/.test(path)) return null;
  const parts = path.split('/').filter(part => part !== '' && part !== '.');
  if (parts.length === 0 || parts.includes('..')) return null;
  return parts.join('/');
}

// `rel` dentro de `folder`, também com outra grafia de caixa para a mesma pasta
// física (APFS e NTFS não distinguem caixa). Na `.reversa/`, que guarda a config
// protegida, vale só a grafia exata.
function insideFolder(projectRoot, rel, folder) {
  if (rel === folder || rel.startsWith(`${folder}/`)) return true;
  const depth = folder.split('/').length;
  const parts = rel.split('/');
  const head = parts.slice(0, depth).join('/');
  if (folder.toLowerCase() === '.reversa' || parts.length <= depth) return false;
  if (head.toLowerCase() !== folder.toLowerCase()) return false;
  try {
    const a = statSync(join(projectRoot, head), { bigint: true });
    const b = statSync(join(projectRoot, folder), { bigint: true });
    return a.isDirectory() && a.dev === b.dev && a.ino === b.ino;
  } catch {
    return false;
  }
}

// Glob simples relativo à raiz: `*` (sem `/`), `?` (um char sem `/`), `**` (qualquer coisa)
function globToRegex(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\u0001')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0001/g, '(?:.*/)?')
    .replace(/\u0000/g, '.*');
  return new RegExp(`^${escaped}$`);
}

// Padrões que escapam da raiz são ignorados (EC-03)
function isValidPattern(p) {
  if (typeof p !== 'string' || p.length === 0) return false;
  if (isAbsolute(p) || /^[A-Za-z]:/.test(p)) return false;
  if (p.split('/').includes('..')) return false;
  return true;
}

// Resolve links even for new files. Mount aliases can have different real paths.
function physicalRelative(root, target) {
  const identity = statSync(root, { bigint: true });
  const parts = [];
  let current = target;
  while (!lstatSync(current, { throwIfNoEntry: false })) {
    if (dirname(current) === current) throw new Error('Missing root');
    parts.unshift(basename(current));
    current = dirname(current);
  }
  current = realpathSync(current);
  while (true) {
    const entry = statSync(current, { bigint: true });
    if (entry.dev === identity.dev && entry.ino === identity.ino) return parts.join('/');
    if (dirname(current) === current) return null;
    parts.unshift(basename(current));
    current = dirname(current);
  }
}

function isPolicyConfig(root, rel, abs) {
  const normalized = rel.normalize('NFKC').toLowerCase().split('/')
    .map(part => part.replace(/:.*$/, '').replace(/[. ]+$/, '')).join('/');
  if (normalized === CONFIG_REL) return true;

  try {
    const config = statSync(join(root, CONFIG_REL), { bigint: true });
    const target = statSync(abs, { bigint: true });
    return config.dev === target.dev && config.ino === target.ino;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    deny('Não foi possível verificar a identidade do arquivo de configuração.');
  }
}

function main() {
  const payload = JSON.parse(readFileSync(0, 'utf8'));
  const toolName = payload?.tool_name;
  if (typeof toolName !== 'string' || !toolName.trim()) deny('Ferramenta inválida.');
  if (!['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(toolName)) process.exit(0);

  const target = payload.tool_input?.file_path ?? payload.tool_input?.notebook_path;
  if (!target || typeof target !== 'string') deny('Caminho de escrita inválido.');

  let projectRoot, rel, abs;
  try {
    const cwd = realpathSync(payload.cwd ?? process.cwd());
    projectRoot = process.env.CLAUDE_PROJECT_DIR;
    if (!projectRoot) {
      projectRoot = cwd;
      while (!existsSync(join(projectRoot, '.reversa'))) {
        const parent = dirname(projectRoot);
        if (parent === projectRoot) deny('Não foi possível localizar a raiz do projeto Reversa.');
        projectRoot = parent;
      }
    }
    projectRoot = realpathSync(projectRoot);
    abs = resolve(cwd, target);
    rel = physicalRelative(projectRoot, abs);
    if (rel === null) {
      const logical = relative(projectRoot, abs);
      if (logical === '..' || logical.startsWith('..' + sep) || isAbsolute(logical)) process.exit(0);
      deny('O destino aponta para fora do projeto.');
    }
  } catch {
    deny('Não foi possível verificar o caminho físico do destino.');
  }

  // A config só muda pela mão do usuário (EC-07): agente nunca escreve nela
  if (isPolicyConfig(projectRoot, rel, abs)) {
    deny(`A política do Reversa proíbe o agente de criar ou editar \`${CONFIG_REL}\`. Alterações nesse arquivo são ato exclusivo do usuário.`);
  }

  // Proteja a implementação da política antes de liberar .reversa/.
  const path = rel.toLowerCase();
  if (path === '.reversa/hooks' || path.startsWith('.reversa/hooks/')) {
    deny(`O agente não pode alterar arquivos de controle da política: ${rel}.`);
  }

  // Pastas próprias do Reversa: sempre graváveis (RF-07)
  for (const folder of reversaFolders(projectRoot).map(normalizeFolder)) {
    if (folder && insideFolder(projectRoot, rel, folder)) process.exit(0);
  }

  const configPath = join(projectRoot, '.reversa', 'reversa-config.json');
  const howToFree = `Para liberar, edite \`${CONFIG_REL}\` com {"version": 1, "allowLegacyEdits": true, "allowedPaths": ["<globs desejados>"]}.`;

  if (!existsSync(configPath)) {
    deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: \`${CONFIG_REL}\` ausente (equivale a allowLegacyEdits=false). ${howToFree}`);
  }

  let config;
  try {
    config = readJsonNoBom(configPath);
  } catch (err) {
    deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: \`${CONFIG_REL}\` inválido (${err.message}); falha segura = bloqueado. Peça ao usuário para corrigir o JSON.`);
  }

  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: \`${CONFIG_REL}\` com tipo inválido (esperado objeto JSON); falha segura = bloqueado. ${howToFree}`);
  }

  if (config.allowLegacyEdits !== true) {
    const shown = typeof config.allowLegacyEdits === 'boolean' ? config.allowLegacyEdits : `${JSON.stringify(config.allowLegacyEdits)} (tipo inválido, tratado como false)`;
    deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: allowLegacyEdits=${shown}. ${howToFree}`);
  }

  if (config.allowedPaths !== undefined && !Array.isArray(config.allowedPaths)) {
    deny(`A política do Reversa proíbe alterar \`${rel}\`. Estado atual: allowedPaths=${JSON.stringify(config.allowedPaths)} (tipo inválido; esperado array). Falha segura = bloqueado. ${howToFree}`);
  }

  const rawList = Array.isArray(config.allowedPaths) ? config.allowedPaths : [];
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

try {
  main();
} catch {
  deny('Não foi possível avaliar a política de edição do Reversa.');
}
