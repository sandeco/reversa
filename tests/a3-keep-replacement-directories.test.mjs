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

test('uninstall preserves a directory replacing an entry file', async t => {
  const root = await fixture(t);
  fs.writeFileSync('.reversa/state.json', JSON.stringify({ created_files: ['AGENTS.md'] }));
  fs.writeFileSync('AGENTS.md', 'original');
  saveManifest(root, buildManifest(root, ['AGENTS.md']));
  fs.unlinkSync('AGENTS.md');
  fs.mkdirSync('AGENTS.md');
  fs.writeFileSync('AGENTS.md/user', 'keep');
  await uninstall([]);
  assert.equal(fs.readFileSync('AGENTS.md/user', 'utf8'), 'keep');
});
