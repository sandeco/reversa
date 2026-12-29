import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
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

test('installation groups chat instructions by command convention', async t => {
  const answers = project(t);
  answers.engines = ['claude-code', 'opencode', 'aider', 'codex', 'hermes'];
  await install([]);
  const lines = console.log.mock.calls.map(call => call.arguments.join(' '));
  const prompts = lines.filter(line => line.includes('and type:'));
  assert.ok(prompts.some(line => line.includes('Claude Code and type: /reversa')));
  for (const name of ['Opencode', 'Aider', 'Codex', 'Hermes']) {
    assert.ok(prompts.some(line => line.includes(name) && line.includes('and type: reversa')), name);
  }
});
