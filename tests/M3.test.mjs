import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import inquirer from 'inquirer';
import install from '../lib/commands/install.js';
import { Writer } from '../lib/installer/writer.js';

function project(t) {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'reinstall-'));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
  const answers = {
    proceed: true, engines: ['claude-code'], project_name: 'demo', user_name: 'Ana',
    chat_language: 'en', doc_language: 'English', output_folder: '_reversa_sdd',
    git_strategy: 'commit', answer_mode: 'chat', strategy: 'merge',
  };
  t.mock.method(inquirer, 'prompt', async () => ({ ...answers }));
  t.mock.method(console, 'log', () => {});
  t.mock.method(process.stderr, 'write', () => true);
  return answers;
}
import { buildManifest, loadManifest, saveManifest } from '../lib/installer/manifest.js';

test('reinstall refreshes intact assets before reporting the current version', async t => {
  const answers = project(t);
  answers.strategy = 'skip';
  await install([]);
  const script = join('.reversa', 'scripts/sh/verify-prerequisites.sh');
  const hook = join('.reversa', 'hooks/check-legacy-policy.mjs');
  const edited = join('.reversa', 'hooks/README.md');
  const contents = [script, hook].map(path => readFileSync(path, 'utf8'));
  writeFileSync('.reversa/version', '1.3.5');
  for (const path of [script, hook, edited]) writeFileSync(path, 'old');
  saveManifest('.', { ...loadManifest('.'), ...buildManifest('.', [script, hook]) });
  const oldManifest = loadManifest('.');
  const hooks = t.mock.method(Writer.prototype, 'installPolicyHooks');
  await install([]);
  assert.equal(hooks.mock.callCount(), 1);
  assert.deepEqual(hooks.mock.calls[0].arguments[0], oldManifest);
  const key = hook.replaceAll('\\', '/');
  const updated = loadManifest('.');
  assert.equal(updated[key] ?? updated[hook], buildManifest('.', [key])[key]);
  assert.deepEqual([script, hook].map((path, i) => readFileSync(path, 'utf8') === contents[i]), [true, true]);
  assert.equal(readFileSync(edited, 'utf8'), 'old');
  assert.equal(readFileSync('.reversa/version', 'utf8'), JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version);
});
