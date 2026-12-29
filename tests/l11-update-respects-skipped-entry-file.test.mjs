import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import inquirer from 'inquirer';
import install from '../lib/commands/install.js';
import update from '../lib/commands/update.js';

// L11: when the user answered "Skip: keep the file as is" for an existing
// CLAUDE.md, install left it alone and out of the manifest, but a later
// `reversa update` appended "## Política de edição do legado (Reversa)" to it
// anyway. The paragraph now goes only to entry files with Reversa content:
// installed by Reversa (in the manifest) or merged at install time.

const POLICY_HEADING = '## Política de edição do legado (Reversa)';
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// Runs a real command in `dir`, answering each inquirer prompt by name.
async function run(command, dir, answersByName) {
  const prompt = mock.method(inquirer, 'prompt', async (questions) => {
    const list = Array.isArray(questions) ? questions : [questions];
    return Object.fromEntries(list.map((q) => {
      assert.ok(q.name in answersByName, `unexpected prompt: ${q.name}`);
      return [q.name, answersByName[q.name]];
    }));
  });
  const fetchMock = mock.method(globalThis, 'fetch', async () => ({ ok: false })); // npm offline
  const log = mock.method(console, 'log', () => {});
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
}

function tempProject(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-l11-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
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

test('update leaves byte for byte an entry file the user chose to skip at install', async (t) => {
  const dir = tempProject(t);
  const mine = '# My project rules\n\nNever touch src/legacy.\n';
  writeFileSync(join(dir, 'CLAUDE.md'), mine);

  await run(install, dir, { ...INSTALL_ANSWERS, strategy: 'skip' });
  assert.equal(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'), mine, 'premise: install kept the file');

  await run(update, dir, { confirm: true });
  assert.equal(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'), mine);
});

// The paragraph still reaches the files that carry Reversa content.
function installedProject(t, entryContent, { tracked }) {
  const dir = tempProject(t);
  mkdirSync(join(dir, '.reversa', '_config'), { recursive: true });
  writeFileSync(join(dir, '.reversa', 'state.json'), JSON.stringify({
    version: '1.3.6', engines: ['claude-code'], output_folder: '_reversa_sdd',
  }));
  writeFileSync(join(dir, 'CLAUDE.md'), entryContent);
  // A missing tracked file keeps the offline update from stopping at "No files to update"
  const manifest = { '.reversa/plan.md': sha256('plan\n') };
  if (tracked) manifest['CLAUDE.md'] = sha256('# Reversa\n\noriginal template\n');
  writeFileSync(join(dir, '.reversa', '_config', 'files-manifest.json'), JSON.stringify(manifest));
  return dir;
}

test('update still appends the paragraph to an entry file merged at install', async (t) => {
  // Merge from a version whose template had no policy block yet
  const merged = '# My project rules\n\n\n---\n\n# Reversa\n\n> Framework de Engenharia Reversa instalado neste projeto.\n';
  const dir = installedProject(t, merged, { tracked: false });

  await run(update, dir, { confirm: true });
  const after = readFileSync(join(dir, 'CLAUDE.md'), 'utf8');
  assert.ok(after.startsWith(merged));
  assert.equal(after.split(POLICY_HEADING).length - 1, 1);
});

test('update still appends the paragraph to a Reversa entry file the user modified', async (t) => {
  const modified = '# Reversa\n\noriginal template, edited by the user\n';
  const dir = installedProject(t, modified, { tracked: true });

  await run(update, dir, { confirm: true });
  const after = readFileSync(join(dir, 'CLAUDE.md'), 'utf8');
  assert.ok(after.startsWith(modified));
  assert.equal(after.split(POLICY_HEADING).length - 1, 1);
});
