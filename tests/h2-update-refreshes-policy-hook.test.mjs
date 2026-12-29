import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import inquirer from 'inquirer';
import install from '../lib/commands/install.js';
import update from '../lib/commands/update.js';

// H2: installPolicyHooks wrote .reversa/hooks/* only when the file was absent, so
// neither `reversa update` nor a reinstall delivered a newer hook to a project
// that already had one, and the hook fixes never reached existing installs.
// The hook now follows the package when the manifest records it as intact; a
// hook that differs from what Reversa installed is kept, with a warning.

const HOOKS_SRC = fileURLToPath(new URL('../templates/hooks/', import.meta.url));
const HOOK_FILES = readdirSync(HOOKS_SRC).filter((f) => statSync(join(HOOKS_SRC, f)).isFile());
const template = (file) => readFileSync(join(HOOKS_SRC, file), 'utf8');
const HOOK = '.reversa/hooks/check-legacy-policy.mjs';
const MANIFEST = join('.reversa', '_config', 'files-manifest.json');
const KEPT_WARNING = /lacks this version's fixes/;
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// Runs a real command in `dir`, answering each inquirer prompt by name.
// Returns what it printed with console.log.
async function run(command, dir, answersByName) {
  const lines = [];
  const prompt = mock.method(inquirer, 'prompt', async (questions) => {
    const list = Array.isArray(questions) ? questions : [questions];
    return Object.fromEntries(list.map((q) => {
      assert.ok(q.name in answersByName, `unexpected prompt: ${q.name}`);
      return [q.name, answersByName[q.name]];
    }));
  });
  const fetchMock = mock.method(globalThis, 'fetch', async () => ({ ok: false })); // npm offline
  const log = mock.method(console, 'log', (...args) => { lines.push(args.join(' ')); });
  const spinner = mock.method(process.stderr, 'write', () => true);
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    await command([]);
  } finally {
    process.chdir(cwd);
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
// Reinstall: confirm, same answers, keep the CLAUDE.md written by the first install
const REINSTALL_ANSWERS = { proceed: true, ...INSTALL_ANSWERS, strategy: 'skip' };

async function installedProject(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-h2-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await run(install, dir, INSTALL_ANSWERS);
  return dir;
}

const readManifest = (dir) => JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'));
const writeManifest = (dir, manifest) => writeFileSync(join(dir, MANIFEST), JSON.stringify(manifest, null, 2));

// The hook files as an older Reversa left them: other content, recorded as intact.
function simulateOlderHooks(dir) {
  const manifest = readManifest(dir);
  for (const file of HOOK_FILES) {
    const rel = `.reversa/hooks/${file}`;
    assert.ok(rel in manifest, `premise: install tracks ${rel}`);
    const old = `// ${file} from an older Reversa\n`;
    writeFileSync(join(dir, rel), old);
    manifest[rel] = sha256(old);
  }
  writeManifest(dir, manifest);
}

function assertHooksMatchPackage(dir) {
  const manifest = readManifest(dir);
  for (const file of HOOK_FILES) {
    const rel = `.reversa/hooks/${file}`;
    assert.equal(readFileSync(join(dir, rel), 'utf8'), template(file), `${rel} follows the package`);
    assert.equal(manifest[rel], sha256(template(file)), `${rel} is tracked with the new hash`);
  }
}

test('update replaces an intact hook from an older install with the package one', async (t) => {
  const dir = await installedProject(t);
  simulateOlderHooks(dir);

  const lines = await run(update, dir, { confirm: true });
  assertHooksMatchPackage(dir);
  assert.ok(!lines.some((l) => KEPT_WARNING.test(l)), 'no warning when the hook was refreshed');
});

test('reinstall replaces an intact hook from an older install with the package one', async (t) => {
  const dir = await installedProject(t);
  simulateOlderHooks(dir);

  await run(install, dir, REINSTALL_ANSWERS);
  assertHooksMatchPackage(dir);
});

test('update and reinstall keep a hook the user modified, and say so', async (t) => {
  const dir = await installedProject(t);
  const mine = template('check-legacy-policy.mjs') + '\n// my tweak\n';
  writeFileSync(join(dir, HOOK), mine);

  const afterUpdate = await run(update, dir, { confirm: true });
  assert.equal(readFileSync(join(dir, HOOK), 'utf8'), mine);
  assert.ok(afterUpdate.some((l) => KEPT_WARNING.test(l) && l.includes(HOOK)), 'update warns about the kept hook');

  const afterReinstall = await run(install, dir, REINSTALL_ANSWERS);
  assert.equal(readFileSync(join(dir, HOOK), 'utf8'), mine);
  assert.ok(afterReinstall.some((l) => KEPT_WARNING.test(l) && l.includes(HOOK)), 'reinstall warns about the kept hook');
});

test('update leaves alone a hook file the manifest does not track', async (t) => {
  const dir = await installedProject(t);
  const manifest = readManifest(dir);
  delete manifest[HOOK];
  writeManifest(dir, manifest);
  const foreign = '// a hook Reversa did not install\n';
  writeFileSync(join(dir, HOOK), foreign);

  await run(update, dir, { confirm: true });
  assert.equal(readFileSync(join(dir, HOOK), 'utf8'), foreign);
});
