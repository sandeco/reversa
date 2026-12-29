import test from 'node:test';
import assert from 'node:assert/strict';
import { saveManifest, buildManifest } from '../lib/installer/manifest.js';
import inquirer from 'inquirer';
import { checkExistingInstallation } from '../lib/installer/validator.js';
import uninstall from '../lib/commands/uninstall.js';
import { Writer } from '../lib/installer/writer.js';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

async function remove(t, root) {
  const cwd = process.cwd();
  const prompt = inquirer.prompt;
  try {
    process.chdir(root);
    inquirer.prompt = async () => ({ confirmed: 'remove' });
    await uninstall([]);
  } finally {
    process.chdir(cwd);
    inquirer.prompt = prompt;
  }
}
test('uninstall preserves personal files across installations', async t => {
  const root = fixture(t);
  const dir = join(root, '.reversa');
  fs.mkdirSync(join(dir, 'context'), { recursive: true });
  const files = ['reversa-config.json', 'context/notes.md'];
  for (const file of files) fs.writeFileSync(join(dir, file), '{}');
  for (let round = 0; round < 2; round++) {
    const writer = new Writer(root);
    writer.createReversaDir({ agents: [], engines: [] }, '1.0.0');
    writer.saveCreatedFiles();
    saveManifest(root, buildManifest(root, writer.manifestPaths));
    await remove(t, root);
    for (const file of files) assert.equal(fs.readFileSync(join(dir, file), 'utf8'), '{}');
    assert.equal(fs.existsSync(join(dir, 'state.json')), false);
    assert.equal(fs.existsSync(join(dir, '_config')), false);
  }
});

function install(root, extra = []) {
  const writer = new Writer(root);
  writer.createReversaDir({ agents: [], engines: [] }, '1.0.0');
  writer.saveCreatedFiles();
  saveManifest(root, buildManifest(root, [...writer.manifestPaths, ...extra]));
}

test('uninstall clears edited state even when personal files keep the directory', async t => {
  const root = fixture(t);
  install(root);
  const dir = join(root, '.reversa');
  const state = join(dir, 'state.json');
  fs.writeFileSync(state, JSON.stringify({ ...JSON.parse(fs.readFileSync(state)), phase: 'updated' }));
  fs.writeFileSync(join(dir, 'notes'), 'mine');
  assert.equal(checkExistingInstallation(root).installed, true);
  await remove(t, root);
  assert.equal(checkExistingInstallation(root).installed, false);
  assert.deepEqual(fs.readdirSync(dir), ['notes']);
});

test('uninstall prunes arbitrary nested tracked templates and empty parents', async t => {
  const root = fixture(t);
  const nested = '.reversa/templates/documentation/assets/deep/demo.js';
  fs.mkdirSync(join(root, '.reversa/templates/documentation/assets/deep'), { recursive: true });
  fs.writeFileSync(join(root, nested), 'bundled');
  install(root, [nested]);
  await remove(t, root);
  assert.equal(fs.existsSync(join(root, '.reversa')), false);
});
