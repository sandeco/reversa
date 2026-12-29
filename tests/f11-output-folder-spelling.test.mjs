import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import inquirer from 'inquirer';
import { runInstallPrompts } from '../lib/installer/prompts.js';

// F11: the install prompt took the output folder as typed, and the hook compared
// it literally. With `specs/`, `./specs` or `docs\specs`, or another letter case
// for the same folder on APFS/NTFS, the hook denied the agent's writes in its own
// specs folder. The prompt now stores the folder in the form the agents write it
// and refuses one outside the project; the hook compares normalized folders.

const HOOK = fileURLToPath(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url));

// Installed project with legacy edits forbidden and the given output folder.
function project(t, outputFolder) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'reversa-f11-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.reversa'), { recursive: true });
  writeFileSync(join(dir, '.reversa', 'state.json'), JSON.stringify({ output_folder: outputFolder }));
  // Same folder in the protected config, in case the hook reads it from there (H3)
  writeFileSync(join(dir, '.reversa', 'reversa-config.json'),
    JSON.stringify({ version: 1, allowLegacyEdits: false, outputFolder }));
  return dir;
}

// Asks the hook about a Write to `filePath`: 'allow' or 'deny'.
function decide(dir, filePath) {
  const r = spawnSync(process.execPath, [HOOK], {
    cwd: dir,
    input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: filePath }, cwd: dir }),
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.includes('"permissionDecision":"deny"') ? 'deny' : 'allow';
}

test('the hook lets the agent write in an output folder typed with a trailing slash, ./ or backslashes', (t) => {
  for (const typed of ['specs/', './specs', 'specs//']) {
    const dir = project(t, typed);
    assert.equal(decide(dir, 'specs/plan.md'), 'allow', typed);
    assert.equal(decide(dir, join(dir, 'specs', 'plan.md')), 'allow', `${typed} (absolute path)`);
    assert.equal(decide(dir, 'src/app.js'), 'deny', `${typed}: the legacy code stays protected`);
  }
  const dir = project(t, 'docs\\specs');
  assert.equal(decide(dir, 'docs/specs/plan.md'), 'allow', 'docs\\specs');
  assert.equal(decide(dir, 'docs/readme.md'), 'deny', 'docs\\specs: only the specs folder is freed');
});

test('another letter case for the output folder is accepted only when it is the same directory', (t) => {
  const dir = project(t, 'Specs');
  mkdirSync(join(dir, 'Specs'));
  const caseInsensitive = existsSync(join(dir, 'specs')); // APFS and NTFS by default
  assert.equal(decide(dir, 'specs/plan.md'), caseInsensitive ? 'allow' : 'deny');
  // .reversa/ holds the protected config: only its exact spelling is writable
  assert.equal(decide(dir, '.REVERSA/reversa-config.json'), 'deny');
});

test('an output folder that is empty or leaves the project frees nothing', (t) => {
  for (const typed of ['.', './', '..', '/']) {
    const dir = project(t, typed);
    assert.equal(decide(dir, 'src/app.js'), 'deny', typed);
  }
});

test('the install prompt stores the output folder in that form and refuses one outside the project', async () => {
  const answers = {
    engines: ['claude-code'], project_name: 'demo', user_name: 'Ana', chat_language: 'pt-br',
    doc_language: 'Português', output_folder: '_reversa_sdd', git_strategy: 'commit', answer_mode: 'chat',
  };
  let question;
  const prompt = mock.method(inquirer, 'prompt', async (questions) => {
    question ??= questions.find((q) => q.name === 'output_folder');
    return Object.fromEntries(questions.map((q) => [q.name, answers[q.name]]));
  });
  try {
    await runInstallPrompts([{ id: 'claude-code', name: 'Claude Code', detected: true }]);
  } finally {
    prompt.mock.restore();
  }
  assert.equal(typeof question?.filter, 'function', 'output_folder is normalized');
  assert.equal(typeof question?.validate, 'function', 'output_folder is validated');

  // inquirer validates the filtered value
  const answer = (typed) => {
    const value = question.filter(typed);
    return [value, question.validate(value)];
  };
  assert.deepEqual(answer('_reversa_sdd'), ['_reversa_sdd', true]);
  assert.deepEqual(answer('specs/'), ['specs', true]);
  assert.deepEqual(answer('./specs'), ['specs', true]);
  assert.deepEqual(answer(' docs\\specs\\ '), ['docs/specs', true]);
  for (const typed of ['.', './', '..', '../specs', '/tmp/specs', 'C:\\specs']) {
    assert.equal(typeof answer(typed)[1], 'string', `${typed} is refused with a message`);
  }
});
