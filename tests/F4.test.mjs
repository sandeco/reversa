import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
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

test('reinstall replaces an intact entry once and respects edits', async t => {
  const answers = project(t);
  await install([]);
  answers.output_folder = 'specs';
  await install([]);
  const entry = readFileSync('CLAUDE.md', 'utf8');
  assert.equal(entry.match(/^# Reversa/gm)?.length, 1);
  assert.match(entry, /specs/);
  writeFileSync('CLAUDE.md', entry + '\nMy rules');
  answers.strategy = 'skip';
  await install([]);
  assert.equal(readFileSync('CLAUDE.md', 'utf8'), entry + '\nMy rules');
});
