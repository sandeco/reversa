import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import inquirer from 'inquirer';
import update from '../lib/commands/update.js';
import { Writer } from '../lib/installer/writer.js';
import { buildManifest, loadManifest, saveManifest } from '../lib/installer/manifest.js';
import { tempProject } from './temp-project.mjs';

const policy = '.reversa/reversa-config.json';
const hook = fileURLToPath(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url));
const folders = { output_folder: 'my specs', forward_folder: 'my features' };

function fixture() {
  const root = tempProject('reversa-h3-');
  mkdirSync(join(root, '.reversa'));
  writeFileSync(join(root, '.reversa/state.json'), JSON.stringify({ ...folders, engines: [], version: '1.0.0' }));
  return root;
}

function decision(cwd, file_path, script = hook) {
  const input = JSON.stringify({ cwd, tool_name: 'Write', tool_input: { file_path } });
  const result = execFileSync(process.execPath, [script], {
    cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: undefined }, input, encoding: 'utf8',
  });
  return result ? JSON.parse(result).hookSpecificOutput.permissionDecision : 'allow';
}

test('only protected configuration can grant custom folders, including with a UTF-8 BOM', () => {
  const root = fixture();
  writeFileSync(join(root, policy), '\uFEFF{"allowLegacyEdits":false,"outputFolder":"specs"}');
  writeFileSync(join(root, '.reversa/state.json'), '{"output_folder":"src"}');
  for (const [target, blocked] of [
    ['src/app.js', true], ['specs/doc.md', false], ['.reversa/state.json', false], ['.reversa/hooks/check-legacy-policy.mjs', true],
    ['.reversa/HOOKS/new', true], ['.reversa/context/notes', false],
  ]) {
    assert.equal(decision(root, target), blocked ? 'deny' : 'allow', target);
  }
});

test('offline update migrates both folders once and the installed hook accepts them', async t => {
  const root = fixture();
  const original = { version: 1, allowLegacyEdits: false, allowedPaths: ['src/**'], custom: { a: 1 } };
  writeFileSync(join(root, policy), '\uFEFF' + JSON.stringify(original));
  const key = new Writer(root)._rel(join(root, policy));
  saveManifest(root, buildManifest(root, [key, '.reversa/state.json']));
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  t.mock.method(inquirer, 'prompt', async () => ({ confirm: true }));
  const previous = process.cwd();
  process.chdir(root);
  try {
    await update([]);
    const config = readFileSync(policy, 'utf8');
    assert.deepEqual(JSON.parse(config), { ...original, outputFolder: 'my specs', forwardFolder: 'my features' });
    assert.equal(loadManifest(root)[key], buildManifest(root, [key])[key]);
    const installed = join(root, '.reversa/hooks/check-legacy-policy.mjs');
    for (const path of ['my specs/plan.md', 'my features/tasks.md']) {
      assert.equal(decision(root, path, installed), 'allow', path);
    }

    const state = JSON.parse(readFileSync('.reversa/state.json', 'utf8'));
    writeFileSync('.reversa/state.json', JSON.stringify({ ...state, output_folder: 'src' }));
    await update([]);
    assert.equal(readFileSync(policy, 'utf8'), config);
    assert.equal(decision(root, 'src/app.js', installed), 'deny');
  } finally {
    process.chdir(previous);
  }
});

test('reinstall follows a changed selection, migrates missing keys and preserves user policy', () => {
  const root = fixture();
  const custom = { allowLegacyEdits: true, allowedPaths: ['src/**'], outputFolder: folders.output_folder };
  writeFileSync(join(root, policy), JSON.stringify(custom));
  const writer = new Writer(root);
  writer.createReversaDir({ engines: [], agents: [], output_folder: 'new specs', project_name: 'demo' }, '1.2.0', { reinstall: true });
  assert.deepEqual(JSON.parse(readFileSync(join(root, policy), 'utf8')),
    { ...custom, outputFolder: 'new specs', forwardFolder: 'my features' });
  assert.ok(!writer.manifestPaths.some(path => path.replaceAll('\\', '/') === policy));
});

test('migration leaves invalid policy content and explicitly customized folders alone', () => {
  const root = fixture();
  const writer = new Writer(root);
  for (const text of ['{', 'null', '[]', '{"outputFolder":"manual","forwardFolder":"manual-fwd"}']) {
    writeFileSync(join(root, policy), text);
    writer.ensureReversaConfig({ output_folder: 'new' }, folders);
    assert.equal(readFileSync(join(root, policy), 'utf8'), text);
  }
});

test('fresh installs record both folders and keep the safe policy default', () => {
  const root = tempProject('reversa-h3-new-');
  const writer = new Writer(root);
  writer.createReversaDir({ ...folders, engines: [], agents: [], project_name: 'demo' }, '1.0.0');
  const config = JSON.parse(readFileSync(join(root, policy), 'utf8'));
  assert.equal(config.outputFolder, folders.output_folder);
  assert.equal(config.forwardFolder, folders.forward_folder);
  assert.equal(config.allowLegacyEdits, false);
});

test('fresh install does not migrate a pre-existing personal policy without installation state', () => {
  const root = tempProject('reversa-h3-personal-');
  mkdirSync(join(root, '.reversa'));
  writeFileSync(join(root, policy), '{}');
  const writer = new Writer(root);
  writer.createReversaDir({ ...folders, engines: [], agents: [], project_name: 'demo' }, '1.0.0');
  assert.equal(readFileSync(join(root, policy), 'utf8'), '{}');
});
