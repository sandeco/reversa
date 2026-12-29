import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'reversa test-'));
  const cwd = process.cwd();
  t.after(() => {
    process.chdir(cwd);
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}
import { readFileSync } from 'node:fs';
import inquirer from 'inquirer';
import update from '../lib/commands/update.js';
import { saveManifest, loadManifest } from '../lib/installer/manifest.js';

async function runUpdate(t, root, state, manifest) {
  process.chdir(root);
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  t.mock.method(inquirer, 'prompt', async () => ({ confirm: true }));
  saveManifest(root, manifest);
  writeFileSync('.reversa/state.json', JSON.stringify({ version: '1.0.0', ...state }));
  await update([]);
}

test('update restores missing tracked project templates and hashes', async t => {
  const root = project(t);
  const plan = join('.reversa', 'plan.md');
  const config = join('.reversa', 'config.user.toml');
  // Exercise old Windows and current POSIX manifest keys on every runner.
  await runUpdate(t, root, { project: 'Demo' }, {
    '.reversa\\plan.md': 'old', '.reversa/config.user.toml': 'old',
  });
  assert.match(readFileSync(plan, 'utf8'), /Demo/);
  assert.ok(readFileSync(config, 'utf8').length);
  const manifest = loadManifest(root);
  for (const path of [plan, config]) {
    const key = path.replaceAll('\\', '/');
    assert.match(manifest[key] ?? manifest[path], /^[a-f0-9]{64}$/);
  }
});
