import test from 'node:test';
import assert from 'node:assert/strict';
import exportDiagrams from '../lib/commands/export-diagrams.js';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test('flattened Markdown names keep both diagrams', { skip: process.platform === 'win32' }, async t => {
  const root = fixture(t);
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(root);
  for (const dir of ['.reversa', '_reversa_sdd/a', 'node_modules/.bin']) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync('.reversa/state.json', '{}');
  fs.writeFileSync('node_modules/.bin/mmdc', '#!/bin/sh\ncp "$2" "$4"\n', { mode: 0o755 });
  for (const name of ['a/b', 'a-b']) {
    fs.writeFileSync('_reversa_sdd/' + name + '.md', '```mermaid\n' + name + '\n```');
  }
  await exportDiagrams([]);
  const dir = '_reversa_sdd/diagrams';
  assert.deepEqual(fs.readdirSync(dir).map(f => fs.readFileSync(join(dir, f), 'utf8')).sort(), ['a-b', 'a/b']);
});
