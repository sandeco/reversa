import test from 'node:test';
import assert from 'node:assert/strict';
import inquirer from 'inquirer';
import uninstall from '../lib/commands/uninstall.js';
import { buildManifest, saveManifest } from '../lib/installer/manifest.js';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function fixture(t) {
  const cwd = process.cwd();
  const root = fs.mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => {
    process.chdir(cwd);
    fs.rmSync(root, { recursive: true, force: true });
  });
  process.chdir(root);
  t.mock.method(inquirer, 'prompt', async () => ({ confirmed: 'remove' }));
  fs.mkdirSync('.reversa');
  return root;
}
import { Writer } from '../lib/installer/writer.js';

test('legacy Windows state and hashes work on POSIX', async t => {
  const root = await fixture(t);
  fs.mkdirSync('.github');
  const paths = ['.reversa/config.user.toml', '.reversa/reversa-config.json', '.github/copilot-instructions.md'];
  for (const path of paths) fs.writeFileSync(path, 'original');
  const legacy = paths.map(path => path.replaceAll('/', '\\'));
  const hashes = buildManifest(root, paths);
  saveManifest(root, Object.fromEntries(paths.map((path, i) => [legacy[i], hashes[path]])));
  const state = '.reversa/state.json';
  fs.writeFileSync(state, JSON.stringify({ created_files: legacy }));
  for (const path of paths.slice(0, 2)) fs.writeFileSync(path, 'edited');
  const writer = new Writer(root);
  writer.createdFiles.push(paths[0]);
  writer.saveCreatedFiles();
  const saved = JSON.parse(fs.readFileSync(state));
  // Also exercise the command with the original Windows spellings, before a rewrite.
  fs.writeFileSync(state, JSON.stringify({ created_files: legacy }));
  await uninstall([]);
  assert.equal(fs.existsSync(paths[2]), false);
  for (const path of paths.slice(0, 2)) assert.equal(fs.readFileSync(path, 'utf8'), 'edited');
  assert.deepEqual(saved.created_files, paths);
});
