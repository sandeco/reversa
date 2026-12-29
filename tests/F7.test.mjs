import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import inquirer from 'inquirer';
import install from '../lib/commands/install.js';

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

test('deselecting Kiro prunes only its intact owned skills', async t => {
  const answers = project(t);
  answers.engines.push('kiro');
  await install([]);
  const scout = '.kiro/skills/reversa-scout';
  const notes = ['.claude/skills/reversa-scout/notes.md', '.kiro/skills/reversa/notes.md'];
  assert.ok(existsSync(scout));
  for (const file of notes) writeFileSync(file, 'personal');
  answers.engines = ['claude-code'];
  answers.strategy = 'skip';
  await install([]);
  for (const file of notes) assert.equal(readFileSync(file, 'utf8'), 'personal');
  assert.ok(existsSync('.agents/skills/reversa-scout/SKILL.md'));
  assert.equal(existsSync(scout), false);
  assert.deepEqual(readdirSync(".kiro/skills"), ["reversa"]);
  const state = JSON.parse(readFileSync('.reversa/state.json'));
  const manifest = JSON.parse(readFileSync('.reversa/_config/files-manifest.json'));
  assert.ok(!state.created_files.some(path => path.replaceAll('\\', '/') === scout));
  assert.ok(!Object.keys(manifest).some(path => path.replaceAll('\\', '/').startsWith(scout + '/')));
});
