import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, '.reversa'));
  return cwd;
}
import inquirer from 'inquirer';
import addEngine from '../lib/commands/add-engine.js';
import { Writer } from '../lib/installer/writer.js';

test('adding an engine updates generated lists without changing agent selections', async t => {
  const root = project(t);
  const writer = new Writer(root);
  writer.createReversaDir({ engines: ['claude-code'], agents: ['reversa'], project_name: 'app',
    user_name: 'Ana', output_folder: '_reversa_sdd', chat_language: 'en',
    doc_language: 'English', answer_mode: 'chat' }, '1.0.0');
  const cwd = process.cwd();
  t.mock.method(inquirer, 'prompt', async () => ({ selected: ['cursor'] }));
  try {
    process.chdir(root);
    await addEngine([]);
  } finally {
    process.chdir(cwd);
  }
  const read = name => readFileSync(join(root, '.reversa', name), 'utf8');
  assert.deepEqual(JSON.parse(read('state.json')).engines, ['claude-code', 'cursor']);
  assert.match(read('config.toml'), /\[engines\]\s+installed = \[\s*"claude-code",\s*"cursor"\s*\]/);
  assert.match(read('config.toml'), /\[agents\]\s+installed = \[\s*"reversa"\s*\]/);
  assert.match(read('_config/manifest.yaml'), /engines:\n  - claude-code\n  - cursor\n\nagents:\n  - reversa/);
});
