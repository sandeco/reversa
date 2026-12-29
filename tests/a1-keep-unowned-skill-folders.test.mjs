import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import inquirer from 'inquirer';
import install from '../lib/commands/install.js';
import { untrackedSkillFiles } from '../lib/installer/manifest.js';
import update from '../lib/commands/update.js';

// A1: update (and, with the BUG-18 fix, the reinstall) replaced every skill folder
// whose files the manifest did not show as modified. A missing, unreadable or
// incomplete manifest therefore let it delete what it could not prove was its own:
// a skill folder that existed before the install, or a customization whose manifest
// entry an older update dropped (BUG-03). Now an unreadable manifest stops both
// commands, and a skill folder with any file the manifest does not track is kept.

const SKILL = '.claude/skills/reversa-scout/SKILL.md';
const PACKAGE_SKILL = readFileSync(new URL('../agents/reversa-scout/SKILL.md', import.meta.url), 'utf8');
const MANIFEST = join('.reversa', '_config', 'files-manifest.json');
const MINE = '# My own scout skill\n\nKeep these instructions.\n';
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// Runs a real command in `dir`, answering each inquirer prompt by name. npm is
// offline unless `latest` gives the version the registry announces.
async function run(command, dir, answersByName, { latest } = {}) {
  const lines = [];
  const prompt = mock.method(inquirer, 'prompt', async (questions) => {
    const list = Array.isArray(questions) ? questions : [questions];
    return Object.fromEntries(list.map((q) => {
      assert.ok(q.name in answersByName, `unexpected prompt: ${q.name}`);
      return [q.name, answersByName[q.name]];
    }));
  });
  const fetchMock = mock.method(globalThis, 'fetch', async () => (latest
    ? { ok: true, json: async () => ({ version: latest }) }
    : { ok: false }));
  const log = mock.method(console, 'log', (...args) => { lines.push(args.join(' ')); });
  const spinner = mock.method(process.stderr, 'write', () => true);
  const cwd = process.cwd();
  const exitCode = process.exitCode;
  process.chdir(dir);
  try {
    await command([]);
  } finally {
    process.chdir(cwd);
    lines.exitCode = process.exitCode;
    process.exitCode = exitCode;
    prompt.mock.restore();
    fetchMock.mock.restore();
    log.mock.restore();
    spinner.mock.restore();
  }
  return lines;
}

const INSTALL_ANSWERS = {
  engines: ['claude-code'],
  project_name: 'demo',
  user_name: 'Ana',
  chat_language: 'pt-br',
  doc_language: 'Português',
  output_folder: '_reversa_sdd',
  git_strategy: 'commit',
  answer_mode: 'chat',
};
const REINSTALL_ANSWERS = { proceed: true, ...INSTALL_ANSWERS, strategy: 'skip' };
const UPDATE_ANSWERS = { confirm: true };

function tempProject(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-a1-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
const readManifest = (dir) => JSON.parse(read(dir, MANIFEST));
const writeManifest = (dir, manifest) => writeFileSync(join(dir, MANIFEST), JSON.stringify(manifest, null, 2));

// A user skill folder named like a Reversa agent, there before the first install
async function preexistingSkill(t) {
  const dir = tempProject(t);
  mkdirSync(join(dir, '.claude', 'skills', 'reversa-scout'), { recursive: true });
  writeFileSync(join(dir, SKILL), MINE);
  await run(install, dir, INSTALL_ANSWERS);
  assert.equal(read(dir, SKILL), MINE, 'premise: install left the folder alone');
  assert.ok(!(SKILL in readManifest(dir)), 'premise: and did not track it');
  return dir;
}

// A customized skill file whose manifest entry was dropped, as BUG-03 did
async function customizationWithoutEntry(t) {
  const dir = tempProject(t);
  await run(install, dir, INSTALL_ANSWERS);
  writeFileSync(join(dir, SKILL), MINE);
  const manifest = readManifest(dir);
  delete manifest[SKILL];
  writeManifest(dir, manifest);
  return dir;
}

test('update keeps a skill folder that was there before the install', async (t) => {
  const dir = await preexistingSkill(t);
  const lines = await run(update, dir, UPDATE_ANSWERS);
  assert.equal(read(dir, SKILL), MINE);
  assert.ok(lines.some((l) => l.includes('.claude/skills/reversa-scout/')), 'the kept folder is listed');
});

test('reinstall keeps a skill folder that was there before the install', async (t) => {
  const dir = await preexistingSkill(t);
  await run(install, dir, REINSTALL_ANSWERS);
  assert.equal(read(dir, SKILL), MINE);
});

test('update keeps a customized skill file whose manifest entry was lost', async (t) => {
  const dir = await customizationWithoutEntry(t);
  await run(update, dir, UPDATE_ANSWERS);
  assert.equal(read(dir, SKILL), MINE);
});

test('reinstall keeps a customized skill file whose manifest entry was lost', async (t) => {
  const dir = await customizationWithoutEntry(t);
  await run(install, dir, REINSTALL_ANSWERS);
  assert.equal(read(dir, SKILL), MINE);
});

test('update keeps the skill folders when the manifest is missing', async (t) => {
  const dir = tempProject(t);
  await run(install, dir, INSTALL_ANSWERS);
  writeFileSync(join(dir, SKILL), MINE);
  rmSync(join(dir, MANIFEST));
  await run(update, dir, UPDATE_ANSWERS, { latest: '99.0.0' }); // with nothing tracked, offline stops early
  assert.equal(read(dir, SKILL), MINE);
});

test('update and reinstall stop on a manifest that cannot be read, changing nothing', async (t) => {
  const dir = tempProject(t);
  await run(install, dir, INSTALL_ANSWERS);
  writeFileSync(join(dir, SKILL), MINE); // a tracked file, modified
  const truncated = read(dir, MANIFEST).slice(0, 200);
  writeFileSync(join(dir, MANIFEST), truncated);

  for (const [command, answers] of [[update, UPDATE_ANSWERS], [install, { proceed: true }]]) {
    const lines = await run(command, dir, answers, { latest: '99.0.0' });
    assert.equal(lines.exitCode, 1, `${command.name} exits with 1`);
    assert.ok(lines.some((l) => l.includes('files-manifest.json') && l.includes('could not be read')), `${command.name} says why`);
    assert.equal(read(dir, SKILL), MINE, `${command.name} keeps the customization`);
    assert.equal(read(dir, MANIFEST), truncated, `${command.name} leaves the manifest for the user to fix`);
  }
});

test('update still refreshes an intact skill file', async (t) => {
  const dir = tempProject(t);
  await run(install, dir, INSTALL_ANSWERS);
  // As an older version left it: other content, recorded as intact
  const old = '# reversa-scout from an older Reversa\n';
  writeFileSync(join(dir, SKILL), old);
  writeManifest(dir, { ...readManifest(dir), [SKILL]: sha256(old) });

  await run(update, dir, UPDATE_ANSWERS);
  assert.equal(read(dir, SKILL), PACKAGE_SKILL);
});

test('cache artifacts do not block a refresh, but unrelated files still protect the skill', t => {
  const root = tempProject(t);
  const dir = '.claude/skills/reversa-scout';
  const cache = join(root, dir, 'scripts/__pycache__');
  mkdirSync(cache, { recursive: true });
  writeFileSync(join(root, dir, '.DS_Store'), '');
  writeFileSync(join(cache, 'helper.cpython-312.pyc'), '');
  const scan = () => untrackedSkillFiles(root, {}, ['reversa-scout'], [{ skillsDir: '.claude/skills' }]);
  assert.equal(scan().size, 0);
  writeFileSync(join(cache, 'notes.md'), 'mine');
  assert.deepEqual(scan().get(dir), [dir + '/scripts/__pycache__/notes.md']);
});
