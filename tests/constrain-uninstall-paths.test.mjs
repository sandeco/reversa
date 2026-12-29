import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import inquirer from 'inquirer';
import uninstall from '../lib/commands/uninstall.js';
import { buildManifest, saveManifest } from '../lib/installer/manifest.js';
import { runInstallPrompts } from '../lib/installer/prompts.js';

function project(t) {
  const sandbox = mkdtempSync(join(tmpdir(), 'reversa test-'));
  const root = join(sandbox, 'repo');
  const cwd = process.cwd();
  t.after(() => {
    process.chdir(cwd);
    rmSync(sandbox, { recursive: true, force: true });
  });
  mkdirSync(root);
  process.chdir(root);
  return { sandbox, root };
}

async function confirmedUninstall(t) {
  const messages = [];
  for (const method of ['log', 'warn']) {
    t.mock.method(console, method, (...args) => messages.push(args.join(' ')));
  }
  t.mock.method(inquirer, 'prompt', async () => ({ confirmed: 'remove', removeOutput: true }));
  await uninstall([]);
  return messages.join('\n');
}

test('uninstall refuses unowned paths, traversal and linked ancestors', async t => {
  const { sandbox, root } = project(t);
  mkdirSync('src');
  mkdirSync(join(sandbox, 'outside'));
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
  const { sandbox, root } = project(t);
  mkdirSync('skills/demo', { recursive: true });
  mkdirSync('docs/specs', { recursive: true });
  mkdirSync(join(sandbox, 'outside/specs'), { recursive: true });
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

for (const [kind, contents] of [
  ['missing', null],
  ['malformed', '{'],
  ['empty', '{}'],
]) {
  test(`uninstall reports leftovers and keeps state when the manifest is ${kind}`, async t => {
    project(t);
    mkdirSync('.reversa/_config', { recursive: true });
    mkdirSync('skills/demo', { recursive: true });
    writeFileSync('CLAUDE.md', 'entry');
    writeFileSync('skills/demo/SKILL.md', 'skill');
    const state = JSON.stringify({ created_files: ['CLAUDE.md', 'skills/demo', 'already-gone'] });
    writeFileSync('.reversa/state.json', state);
    if (contents !== null) writeFileSync('.reversa/_config/files-manifest.json', contents);

    const output = await confirmedUninstall(t);
    assert.doesNotMatch(output, /Reversa removed successfully/);
    assert.match(output, /2 leftovers/i);
    assert.match(output, /CLAUDE\.md/);
    assert.match(output, /skills\/demo/);
    assert.equal(readFileSync('CLAUDE.md', 'utf8'), 'entry');
    assert.equal(readFileSync('skills/demo/SKILL.md', 'utf8'), 'skill');
    assert.equal(readFileSync('.reversa/state.json', 'utf8'), state);
  });
}

test('a partial manifest cannot remove the state needed to retry uninstall', async t => {
  const { root } = project(t);
  mkdirSync('.reversa');
  writeFileSync('CLAUDE.md', 'entry');
  writeFileSync('owned', 'tracked');
  const state = JSON.stringify({ created_files: ['CLAUDE.md', 'owned', '.reversa/state.json'] });
  writeFileSync('.reversa/state.json', state);
  const manifest = buildManifest(root, ['CLAUDE.md', 'owned', '.reversa/state.json']);
  saveManifest(root, { ...manifest, 'CLAUDE.md': '' });

  const output = await confirmedUninstall(t);
  assert.ok(!existsSync('owned'));
  assert.ok(existsSync('CLAUDE.md'));
  assert.equal(readFileSync('.reversa/state.json', 'utf8'), state);
  assert.match(output, /1 leftover/i);
  assert.doesNotMatch(output, /Reversa removed successfully/);

  saveManifest(root, manifest);
  await uninstall([]);
  assert.ok(!existsSync('CLAUDE.md'));
  assert.ok(!existsSync('.reversa'));
});

test('uninstall prunes a skill directory after removing all tracked files', async t => {
  const { root } = project(t);
  mkdirSync('skills/demo/references', { recursive: true });
  const files = ['skills/demo/SKILL.md', 'skills/demo/references/guide.md'];
  for (const file of files) writeFileSync(file, 'tracked');
  saveManifest(root, buildManifest(root, files));
  writeFileSync('.reversa/state.json', JSON.stringify({ created_files: ['skills/demo'] }));

  const output = await confirmedUninstall(t);
  assert.ok(!existsSync('skills/demo'));
  assert.ok(existsSync('skills'));
  assert.ok(!existsSync('.reversa'));
  assert.match(output, /Reversa removed successfully/);
});

test('the output folder prompt explains the colon restriction in any component', async t => {
  project(t);
  t.mock.method(inquirer, 'prompt', async questions => {
    const { validate } = questions.find(q => q.name === 'output_folder');
    assert.equal(validate('docs/v2'), true);
    assert.match(validate('docs:v2'), /colon/i);
    assert.match(validate('docs/v2:stream'), /colon/i);
    return {};
  });
  await runInstallPrompts([]);
});
