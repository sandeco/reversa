import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ENGINES } from '../lib/installer/detector.js';
import { Writer } from '../lib/installer/writer.js';

const ROOT = new URL('..', import.meta.url);
const HELP_SKILL = new URL('agents/reversa-agents-help/SKILL.md', ROOT);
const GENERATOR = new URL('scripts/gen-agents-help-catalog.mjs', ROOT);
const CATALOG_HEADING = '## Catálogo completo dos agentes';
const AGENTS = readdirSync(new URL('agents/', ROOT), { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => d.name)
  .sort();

// Tabelas da seção de catálogo: cada uma precisa de cabeçalho, delimitador e
// linhas com exatamente duas células (comando e descrição).
function catalogRows() {
  const help = readFileSync(HELP_SKILL, 'utf8');
  const start = help.indexOf(`\n${CATALOG_HEADING}\n`);
  assert.notEqual(start, -1, `"${CATALOG_HEADING}" missing from reversa-agents-help/SKILL.md`);
  const lines = help.slice(start).split('\n');
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('|') || (i > 0 && lines[i - 1].startsWith('|'))) continue;
    assert.equal(lines[i], '| Comando | O que faz |', `table header at catalog line ${i}`);
    assert.equal(lines[i + 1], '|---|---|', `table delimiter at catalog line ${i + 1}`);
    for (let j = i + 2; j < lines.length && lines[j].startsWith('|'); j++) {
      const row = lines[j];
      assert.ok(row.startsWith('| ') && row.endsWith(' |'), `malformed row: ${row}`);
      const cells = row.slice(1, -1).split(/(?<!\\)\|/).map(c => c.trim());
      assert.equal(cells.length, 2, `row must have 2 cells: ${row}`);
      const command = /^`\/([a-z0-9-]+)`$/.exec(cells[0]);
      assert.ok(command, `command cell must be \`/<agent>\`: ${row}`);
      rows.push({ agent: command[1], text: cells[1].replace(/\\\|/g, '|').replace(/&lt;/g, '<'), row });
    }
  }
  return rows;
}

test('catalog lists every agent once with clean, sentence-complete descriptions', async () => {
  const rows = catalogRows();
  assert.equal(AGENTS.length, 78);
  assert.deepEqual(rows.map(r => r.agent).sort(), AGENTS, 'each agent directory must appear exactly once');

  const { agentDescriptions } = await import(GENERATOR);
  const descriptions = agentDescriptions();
  for (const { agent, text, row } of rows) {
    const full = descriptions.get(agent);
    const count = (ch) => text.split(ch).length - 1;
    assert.ok(text.length > 0, `empty description: ${row}`);
    assert.ok(!/^['"]/.test(text) && !text.includes("''") && !text.includes('\\"'), `YAML quoting left over: ${row}`);
    assert.equal(count('`') % 2, 0, `unbalanced backticks: ${row}`);
    assert.equal(count('"') % 2, 0, `unbalanced double quotes: ${row}`);
    assert.equal(count('('), count(')'), `unbalanced parentheses: ${row}`);
    assert.ok(full.startsWith(text), `${agent}: description must come from its SKILL.md frontmatter (run node scripts/gen-agents-help-catalog.mjs)`);
    if (text !== full) {
      assert.match(text, /[.!?]["')\]]*$/, `${agent}: cut outside a sentence end: ${row}`);
      assert.equal(full[text.length], ' ', `${agent}: cut in the middle of a word: ${row}`);
    }
  }
});

test('catalog section is in sync with scripts/gen-agents-help-catalog.mjs', async () => {
  const { withCatalog } = await import(GENERATOR);
  const current = readFileSync(HELP_SKILL, 'utf8');
  assert.equal(current, withCatalog(current), 'run node scripts/gen-agents-help-catalog.mjs');
});

test('frontmatter parser strips YAML quoting and escapes', async () => {
  const { yamlScalar } = await import(GENERATOR);
  // Resultados conferidos com PyYAML (yaml.safe_load), espaços normalizados.
  const cases = [
    ['description: Texto simples, com crase `x` e #hashtag # comentário\nname: a', 'Texto simples, com crase `x` e'],
    ["description: 'It''s \"ok\" — `_reversa_sdd/` e \\n literal'\nname: a", 'It\'s "ok" — `_reversa_sdd/` e \\n literal'],
    ['description: "Aspas \\"internas\\", barra \\\\ e acento \\u00e9 \\x41"\nname: a', 'Aspas "internas", barra \\ e acento é A'],
    ['description: "primeira linha\n  segunda linha\\\n  colada"\nname: a', 'primeira linha segunda linhacolada'],
    ['description: >-\n  bloco dobrado\n  em duas linhas\n\nname: a', 'bloco dobrado em duas linhas'],
    ['description: |\n  linha um\n  linha dois\nmetadata:\n  description: aninhada', 'linha um linha dois'],
  ];
  for (const [yaml, expected] of cases) assert.equal(yamlScalar(yaml, 'description'), expected);
});

test('short engine templates keep the /reversa slash commands announced by install.js', async () => {
  const SHORT_TEMPLATES = ['amazonq', 'clinerules', 'cursorrules', 'roorules', 'windsurf'];
  const FLOWS = ['/reversa', '/reversa-new', '/reversa-forward', '/reversa-migrate', '/reversa-docs', '/impeccable', '/reversa-agents-help'];
  const engines = ENGINES.filter(e => SHORT_TEMPLATES.includes(e.entryTemplate));
  assert.equal(engines.length, SHORT_TEMPLATES.length);

  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug26-'));
  const writer = new Writer(dir);
  for (const engine of engines) {
    // install.js anuncia "/reversa" para toda engine diferente de codex e hermes
    assert.ok(engine.id !== 'codex' && engine.id !== 'hermes', engine.id);
    const template = readFileSync(new URL(`templates/engines/${engine.entryTemplate}`, ROOT), 'utf8');
    const lines = template.split(/\r?\n/);
    for (const flow of FLOWS) {
      assert.ok(lines.some(line => line.startsWith(`- \`${flow}\` — `)), `${engine.entryTemplate} must list ${flow}`);
    }
    assert.ok(template.includes('.agents/skills/reversa/SKILL.md'), `${engine.entryTemplate} must point to the reversa skill`);

    await writer.installEntryFile(engine, {});
    const installed = readFileSync(join(dir, engine.entryFile), 'utf8');
    assert.ok(installed.includes('`/reversa`'), `${engine.entryFile} must show /reversa`);
    assert.ok(!installed.includes('{{REVERSA_POLICY}}') && installed.includes('.reversa/reversa-config.json'),
      `${engine.entryFile} must carry the rendered policy block`);
  }
});
