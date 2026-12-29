#!/usr/bin/env node
// Gera a seção "Catálogo completo dos agentes" de
// agents/reversa-agents-help/SKILL.md a partir do frontmatter YAML de cada
// agents/<agente>/SKILL.md, agrupando os agentes pelos times de
// lib/installer/prompts.js.
//
//   node scripts/gen-agents-help-catalog.mjs           reescreve o catálogo
//   node scripts/gen-agents-help-catalog.mjs --check   só confere (exit 1 se desatualizado)

import { readFileSync, writeFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DISCOVERY_AGENT_IDS, IDEATION_AGENT_IDS, NEW_PROJECT_AGENT_IDS, FORWARD_AGENT_IDS,
  MIGRATION_AGENT_IDS, PRICING_AGENT_IDS, FRONTEND_AGENT_IDS, TRANSLATOR_AGENT_IDS,
  DOCS_AGENT_IDS, BUGS_AGENT_IDS, REFACTOR_AGENT_IDS,
} from '../lib/installer/prompts.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AGENTS_DIR = join(REPO_ROOT, 'agents');
export const HELP_SKILL_PATH = join(AGENTS_DIR, 'reversa-agents-help', 'SKILL.md');
export const CATALOG_HEADING = '## Catálogo completo dos agentes';

// Descrições curtas o bastante ganham a frase seguinte, até este tamanho.
const SUMMARY_MIN_LENGTH = 80;

// Mesma ordem e nomes de time do README e do menu deste guia. O primeiro (core)
// recebe também os agentes que não estão em nenhum time, como no resumo do
// install, que conta como Discovery todo agente fora dos demais times.
const TEAMS = [
  ['Reversa Agents Core', DISCOVERY_AGENT_IDS],
  ['Ideation Agents', IDEATION_AGENT_IDS],
  ['Code New Project Agents', NEW_PROJECT_AGENT_IDS],
  ['Code Forward Agents', FORWARD_AGENT_IDS],
  ['Migration Agents', MIGRATION_AGENT_IDS],
  ['Pricing and Size Agents', PRICING_AGENT_IDS],
  ['Front-end Team (Impeccable)', FRONTEND_AGENT_IDS],
  ['Translators', TRANSLATOR_AGENT_IDS],
  ['Documentation Agents', DOCS_AGENT_IDS],
  ['Bug Agents', BUGS_AGENT_IDS],
  ['Code Quality Agents', REFACTOR_AGENT_IDS],
];

const INTRO = 'Todos os agentes instalados pelo Reversa, por time. A descrição de cada um vem do `SKILL.md` do próprio agente, resumida às primeiras frases.';

// --- YAML -------------------------------------------------------------------

export function frontmatterOf(markdown) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(markdown);
  if (!m) throw new Error('frontmatter YAML ausente');
  return m[1];
}

const YAML_ESCAPES = {
  0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r',
  e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: ' ', P: ' ',
};
const YAML_HEX_ESCAPES = { x: 2, u: 4, U: 8 };

function parseSingleQuoted(raw) {
  let out = '';
  for (let i = 1; i < raw.length; i++) {
    if (raw[i] !== "'") { out += raw[i] === '\n' ? ' ' : raw[i]; continue; }
    if (raw[i + 1] !== "'") return out;
    out += "'";
    i++;
  }
  throw new Error(`string YAML entre aspas simples sem fechamento: ${raw}`);
}

function parseDoubleQuoted(raw) {
  let out = '';
  for (let i = 1; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') return out;
    if (c === '\n') { out += ' '; continue; }
    if (c !== '\\') { out += c; continue; }
    const e = raw[++i];
    if (e === '\n') continue; // quebra de linha escapada: junta sem espaço
    if (e in YAML_HEX_ESCAPES) {
      const hex = raw.slice(i + 1, i + 1 + YAML_HEX_ESCAPES[e]);
      if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== YAML_HEX_ESCAPES[e]) throw new Error(`escape YAML inválido: \\${e}${hex}`);
      out += String.fromCodePoint(parseInt(hex, 16));
      i += hex.length;
    } else if (e in YAML_ESCAPES) {
      out += YAML_ESCAPES[e];
    } else {
      throw new Error(`escape YAML desconhecido: \\${e}`);
    }
  }
  throw new Error(`string YAML entre aspas duplas sem fechamento: ${raw}`);
}

// Valor escalar de uma chave de primeiro nível do frontmatter: plain,
// 'aspas simples', "aspas duplas" (com escapes) ou bloco (| e >), inclusive
// continuado em linhas indentadas. Espaços em branco são normalizados.
export function yamlScalar(frontmatter, key) {
  const lines = frontmatter.split(/\r?\n/);
  const start = lines.findIndex(line => line.startsWith(`${key}:`));
  if (start === -1) return undefined;
  const first = lines[start].slice(key.length + 1).trim();
  const more = [];
  for (let i = start + 1; i < lines.length && (lines[i].trim() === '' || /^\s/.test(lines[i])); i++) {
    more.push(lines[i].trim());
  }
  while (more.length && more[more.length - 1] === '') more.pop();

  let value;
  if (first[0] === '|' || first[0] === '>') value = more.join(first[0] === '>' ? ' ' : '\n');
  else if (first[0] === "'") value = parseSingleQuoted([first, ...more].join('\n'));
  else if (first[0] === '"') value = parseDoubleQuoted([first, ...more].join('\n'));
  else value = [first, ...more].join(' ').replace(/\s#.*$/, '');
  return value.replace(/\s+/g, ' ').trim();
}

// --- Catálogo ---------------------------------------------------------------

export function agentDescriptions() {
  const agents = readdirSync(AGENTS_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort();
  return new Map(agents.map((agent) => {
    const skill = join(AGENTS_DIR, agent, 'SKILL.md');
    if (!existsSync(skill)) throw new Error(`agents/${agent}/SKILL.md ausente`);
    const description = yamlScalar(frontmatterOf(readFileSync(skill, 'utf8')), 'description');
    if (!description) throw new Error(`agents/${agent}/SKILL.md sem description no frontmatter`);
    return [agent, description];
  }));
}

function isBalanced(text) {
  const count = (ch) => text.split(ch).length - 1;
  return count('`') % 2 === 0 && count('"') % 2 === 0
    && count('(') === count(')') && count('[') === count(']');
}

// Início da descrição em frases completas: acumula frases até
// SUMMARY_MIN_LENGTH caracteres e só corta em fim de frase (pontuação seguida
// de espaço e maiúscula) fora de crases, aspas, parênteses e colchetes.
export function summarize(description, minLength = SUMMARY_MIN_LENGTH) {
  for (const m of description.matchAll(/[.!?]["')\]]*(?= \p{Lu})/gu)) {
    const candidate = description.slice(0, m.index + m[0].length);
    if (candidate.length >= minLength && isBalanced(candidate)) return candidate;
  }
  return description;
}

// Célula de tabela Markdown: `|` quebraria a tabela e `<` fora de crases
// seria lido como tag HTML.
function tableCell(text) {
  return text
    .split('`')
    .map((part, i) => {
      const escaped = part.replace(/\|/g, '\\|');
      return i % 2 === 0 ? escaped.replace(/</g, '&lt;') : escaped;
    })
    .join('`');
}

export function renderCatalog(descriptions = agentDescriptions()) {
  const placed = new Set();
  const groups = TEAMS.map(([team, ids]) => {
    const members = ids.filter(id => descriptions.has(id) && !placed.has(id));
    members.forEach(id => placed.add(id));
    return [team, members];
  });
  groups[0][1].push(...[...descriptions.keys()].filter(id => !placed.has(id)));

  const lines = [CATALOG_HEADING, '', INTRO];
  for (const [team, members] of groups) {
    if (!members.length) continue;
    lines.push('', `### ${team}`, '', '| Comando | O que faz |', '|---|---|');
    for (const id of members) lines.push(`| \`/${id}\` | ${tableCell(summarize(descriptions.get(id)))} |`);
  }
  return lines.join('\n') + '\n';
}

// Conteúdo de SKILL.md com o catálogo atualizado (substitui do cabeçalho do
// catálogo até o fim; na primeira vez, acrescenta ao final). Mantém o fim de
// linha do arquivo: com CRLF, o catálogo existente também é encontrado.
export function withCatalog(skillMarkdown, catalog = renderCatalog()) {
  const eol = skillMarkdown.includes('\r\n') ? '\r\n' : '\n';
  const text = skillMarkdown.replace(/\r\n/g, '\n');
  const at = text.indexOf(`\n${CATALOG_HEADING}\n`);
  const next = at !== -1
    ? text.slice(0, at + 1) + catalog
    : `${text.replace(/\s*$/, '')}\n\n---\n\n${catalog}`;
  return next.replace(/\n/g, eol);
}

// Rodando como script, também por um caminho com link simbólico (o Node resolve
// o link em import.meta.url, mas não em argv[1]); importado pelos testes, não.
function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  const current = readFileSync(HELP_SKILL_PATH, 'utf8');
  const next = withCatalog(current);
  if (process.argv.includes('--check')) {
    if (current !== next) {
      console.error('agents/reversa-agents-help/SKILL.md desatualizado: rode node scripts/gen-agents-help-catalog.mjs');
      process.exit(1);
    }
    console.log('Catálogo de agentes em dia.');
  } else {
    writeFileSync(HELP_SKILL_PATH, next, 'utf8');
    console.log(`Catálogo gerado em ${HELP_SKILL_PATH}`);
  }
}
