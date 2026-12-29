import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import inquirer from 'inquirer';
import update from '../lib/commands/update.js';
import { buildManifest, loadManifest, saveManifest } from '../lib/installer/manifest.js';

function setup(t) {
  const cwd = process.cwd();
  const root = mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => {
    process.chdir(cwd);
    rmSync(root, { recursive: true, force: true });
  });
  process.chdir(root);
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  t.mock.method(inquirer, 'prompt', async () => ({ confirm: true }));
  mkdirSync('.reversa/_config', { recursive: true });
  writeFileSync('.reversa/state.json', '{"version":"1.3.5","engines":[]}');
  writeFileSync('.reversa/version', '1.3.5');
  return root;
}
import { Writer } from '../lib/installer/writer.js';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applyOrangeTheme } from '../lib/installer/orange-prompts.js';
import chalk from 'chalk';

test('two updates retain the original hash for edited files and bound registry waits', async t => {
  const root = setup(t);
  writeFileSync('.reversa/state.json', '\uFEFF{"version":"1.3.5","engines":[]}');
  writeFileSync('edited', 'before');
  const original = buildManifest(root, ['edited', '.reversa/version']);
  saveManifest(root, original);
  writeFileSync('edited', 'after');
  const timeout = t.mock.method(AbortSignal, 'timeout');
  for (let i = 0; i < 2; i++) {
    await update([]);
    assert.equal(loadManifest(root).edited, original.edited);
    assert.equal(readFileSync('edited', 'utf8'), 'after');
    const signal = globalThis.fetch.mock.calls[i].arguments[1].signal;
    assert.ok(signal instanceof AbortSignal);
    assert.ok(timeout.mock.calls.some(call => call.result === signal && call.arguments[0] === 5000));
  }
});

test('writer handles incoming Windows separators even on POSIX', () => {
  const root = process.cwd();
  assert.equal(new Writer(root)._rel(join(root, 'skills\\demo\\SKILL.md')), 'skills/demo/SKILL.md');
});

test('existing gitignore gets all writable folders', t => {
  const root = setup(t);
  writeFileSync('.gitignore', 'local\n');
  new Writer(root).updateGitignore('specs');
  const lines = readFileSync('.gitignore', 'utf8').split('\n');
  for (const line of ['local', 'specs/', '_reversa_forward/', '_reversa_bugs/', '_reversa_docs/', '_reversa_refactor/']) {
    assert.ok(lines.includes(line), line);
  }
});

test('theme changes both prompt colors', t => {
  const require = createRequire(import.meta.url);
  const colors = require('yoctocolors-cjs');
  const { green, cyan } = colors;
  const level = chalk.level;
  const orange = chalk.hex("#ffa203");
  t.after(() => {
    Object.assign(colors, { green, cyan });
    chalk.level = level;
  });
  chalk.level = 3;
  colors.green = colors.cyan = () => 'unchanged';
  applyOrangeTheme();
  for (const color of [colors.green, colors.cyan]) assert.equal(color('ok'), orange('ok'));
});

test('hook reads custom output folders from BOM-prefixed policy and ignores mutable state', t => {
  const root = setup(t);
  writeFileSync('.reversa/state.json', '\uFEFF{"output_folder":"src"}');
  writeFileSync('.reversa/reversa-config.json', '\uFEFF{"allowLegacyEdits":false,"outputFolder":"custom"}');
  const hook = fileURLToPath(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url));
  for (const file_path of ['custom/doc.md', 'src/app.js']) {
    const input = JSON.stringify({ cwd: root, tool_name: 'Write', tool_input: { file_path } });
    const result = spawnSync(process.execPath, [hook], {
      input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: undefined },
    });
    assert.equal(result.status, 0, result.stderr);
    if (file_path === 'custom/doc.md') assert.equal(result.stdout, '');
    else assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
  }
});
