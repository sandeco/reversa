import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import inquirer from 'inquirer';
import update from '../lib/commands/update.js';
import { buildManifest, loadManifest, saveManifest } from '../lib/installer/manifest.js';

function setup(t) {
  const cwd = process.cwd();
  const root = mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => {
    process.chdir(cwd);
    rmSync(root, { recursive: true, force: true });
  });
  process.chdir(root);
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  t.mock.method(inquirer, 'prompt', async () => ({ confirm: true }));
  mkdirSync('.reversa/_config', { recursive: true });
  writeFileSync('.reversa/state.json', '{"version":"1.3.5","engines":[]}');
  writeFileSync('.reversa/version', '1.3.5');
  return root;
}

test('offline update synchronizes all version fields and hashes', async t => {
  const root = setup(t);
  const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
  const paths = ['.reversa/config.toml', '.reversa/_config/manifest.yaml', '.reversa/setup.json'];
  writeFileSync(paths[0], '[project]\nversion = "1.3.5"\n[user]\nname = "test"\n');
  writeFileSync(paths[1], 'installation:\n  version: 1.3.5\n  installDate: old\n');
  writeFileSync(paths[2], '{"reversa-version":"1.3.5","custom":true}');
  saveManifest(root, buildManifest(root, paths));
  await update([]);
  const read = path => readFileSync(path, 'utf8');
  assert.equal(read('.reversa/version'), version);
  assert.equal(JSON.parse(read('.reversa/state.json')).version, version);
  assert.ok(read(paths[0]).includes('version = "' + version + '"\n[user]'));
  assert.ok(read(paths[1]).includes('  version: ' + version + '\n  installDate: old'));
  assert.deepEqual(JSON.parse(read(paths[2])), { 'reversa-version': version, custom: true });
  for (const [path, hash] of Object.entries(buildManifest(root, paths))) {
    assert.equal(loadManifest(root)[path], hash);
  }
});
