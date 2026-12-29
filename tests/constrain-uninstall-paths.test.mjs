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
import { existsSync, symlinkSync } from 'node:fs';
import inquirer from 'inquirer';
import uninstall from '../lib/commands/uninstall.js';
import { buildManifest, saveManifest } from '../lib/installer/manifest.js';

test('uninstall refuses unowned paths, traversal and linked ancestors', async t => {
  const sandbox = project(t);
  const root = join(sandbox, 'repo');
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(sandbox, 'outside'));
  process.chdir(root);
  symlinkSync(join(sandbox, 'outside'), 'link', 'junction');
  for (const path of ['README.md', 'src/private', '../sibling', 'link/private', 'owned']) {
    writeFileSync(path, 'fixture');
  }
  saveManifest(root, buildManifest(root, ['owned', '../sibling', 'link/private']));
  writeFileSync('.reversa/state.json', JSON.stringify({
    created_files: ['README.md', 'src', '../sibling', 'link/private', 'owned'],
    output_folder: '.',
  }));
  const questions = [];
  t.mock.method(inquirer, 'prompt', async ([q]) => {
    questions.push(q.name);
    return { confirmed: 'remove', removeOutput: false };
  });
  await uninstall([]);
  for (const path of ['README.md', 'src/private', '../sibling', 'link/private']) {
    assert.ok(existsSync(path), path);
  }
  assert.ok(!existsSync('owned'));
  assert.deepEqual(questions, ['confirmed']);
});

test('only tracked skill files are removed and output is checked again after confirmation', async t => {
  const sandbox = project(t);
  const root = join(sandbox, 'repo');
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  mkdirSync(join(root, 'skills/demo'), { recursive: true });
  mkdirSync(join(root, 'docs/specs'), { recursive: true });
  mkdirSync(join(sandbox, 'outside/specs'), { recursive: true });
  process.chdir(root);
  writeFileSync('skills/demo/tracked', 'fixture');
  writeFileSync('skills/demo/private', 'private');
  saveManifest(root, buildManifest(root, ['skills/demo/tracked']));
  writeFileSync('.reversa/state.json', JSON.stringify({
    created_files: ['skills/demo'], output_folder: 'docs/specs',
  }));
  t.mock.method(inquirer, 'prompt', async ([q]) => {
    if (q.name === 'removeOutput') {
      rmSync('docs', { recursive: true });
      symlinkSync(join(sandbox, 'outside'), 'docs', 'junction');
    }
    return { confirmed: 'remove', removeOutput: true };
  });
  await uninstall([]);
  assert.ok(existsSync('../outside/specs'));
  assert.ok(existsSync('skills/demo/private'));
  assert.ok(!existsSync('skills/demo/tracked'));
});
