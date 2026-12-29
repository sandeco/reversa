import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'reversa test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
import { readFileSync } from 'node:fs';
import inquirer from 'inquirer';
import update from '../lib/commands/update.js';
import { saveManifest } from '../lib/installer/manifest.js';

async function runUpdate(t, root, state, manifest) {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(root);
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  t.mock.method(inquirer, 'prompt', async () => ({ confirm: true }));
  saveManifest(root, manifest);
  writeFileSync('.reversa/state.json', JSON.stringify({ version: '1.0.0', ...state }));
  await update([]);
}
import { Writer } from '../lib/installer/writer.js';

test('update migrates the legacy block and reinstall refreshes it once', async t => {
  const root = project(t);
  const file = join(root, '.gitignore');
  writeFileSync(file, 'before/\n# Reversa\n.reversa/config.user.toml\nold/\nafter/\n');
  await runUpdate(t, root, { output_folder: 'specs' }, { '.reversa/plan.md': 'old' });
  const read = () => readFileSync(file, 'utf8');
  assert.match(read(), /^specs\/$/m);
  assert.doesNotMatch(read(), /^old\/$/m);
  const writer = new Writer(root);
  writer.updateGitignore('new');
  const once = read();
  writer.updateGitignore('new');
  assert.equal(read(), once);
  assert.match(once, /^before\/\n# Reversa\n/);
  assert.match(once, /\nnew\/\n/);
  assert.match(once, /\n_reversa_forward\/\n/);
  assert.match(once, /# End Reversa\nafter\/\n$/);
  assert.doesNotMatch(once, /^specs\/$/m);
});
