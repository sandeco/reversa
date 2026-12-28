import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

test('agents-help mentions every agent directory', () => {
  const help = readFileSync(new URL('../agents/reversa-agents-help/SKILL.md', import.meta.url), 'utf8');
  for (const name of readdirSync(new URL('../agents', import.meta.url), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)) {
    assert.ok(help.includes('/' + name), `missing ${name}`);
  }
});

test('all engine templates list the main flows', () => {
  for (const name of ['amazonq','clinerules','cursorrules','roorules','windsurf','AGENTS.md']) {
    const txt = readFileSync(new URL('../templates/engines/' + name, import.meta.url), 'utf8');
    for (const flow of ['reversa', 'reversa-new', 'reversa-forward', 'reversa-migrate', 'reversa-docs', 'impeccable', 'reversa-agents-help']) {
      assert.ok(txt.includes(flow), `${name} missing ${flow}`);
    }
  }
});
