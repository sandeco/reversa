import test from 'node:test';
import assert from 'node:assert/strict';
import inquirer from 'inquirer';
import uninstall from '../lib/commands/uninstall.js';
import { Writer } from '../lib/installer/writer.js';
import { buildManifest, saveManifest } from '../lib/installer/manifest.js';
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
test('only newly created empty skill parents are pruned', async t => {
  for (const existing of [false, true]) {
    const root = fixture(t);
    const parent = join(root, '.agents/skills');
    if (existing) fs.mkdirSync(parent, { recursive: true });
    const writer = new Writer(root);
    writer.createReversaDir({ engines: [], agents: [] }, '1.0.0');
    await writer.installSkill('reversa-code-express', '.agents/skills');
    writer.saveCreatedFiles();
    saveManifest(root, buildManifest(root, writer.manifestPaths));
    await remove(t, root);
    assert.equal(fs.existsSync(parent), existing);
    assert.equal(fs.existsSync(join(root, '.agents')), existing);
  }
});
