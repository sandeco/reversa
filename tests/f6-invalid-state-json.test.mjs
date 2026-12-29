import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkExistingInstallation } from '../lib/installer/validator.js';

// F6: a .reversa/state.json that exists but cannot be parsed (e.g. git
// conflict markers in team mode) was reported as "not installed": update and
// uninstall exited 0 telling the user to install, install started a fresh
// installation over the project (copying skills before crashing) and status
// crashed with a SyntaxError. Every command now stops with a diagnostic and
// exit code 1, without touching the project.

const CLI = fileURLToPath(new URL('../bin/reversa.js', import.meta.url));

const CONFLICTED = [
  '{',
  '<<<<<<< HEAD',
  '  "version": "1.3.6",',
  '=======',
  '  "version": "1.3.5",',
  '>>>>>>> feature',
  '  "engines": ["claude-code"]',
  '}',
  '',
].join('\n');

function project(t, stateContent) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-f6-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  if (stateContent !== undefined) {
    mkdirSync(join(dir, '.reversa'));
    writeFileSync(join(dir, '.reversa', 'state.json'), stateContent);
  }
  return dir;
}

function tree(dir) {
  return readdirSync(dir, { recursive: true }).map(String).sort();
}

test('checkExistingInstallation tells an unreadable state.json apart from a missing one', (t) => {
  assert.deepEqual(checkExistingInstallation(project(t)), { installed: false });

  for (const content of [CONFLICTED, 'null', '[]', '42']) {
    const result = checkExistingInstallation(project(t, content));
    assert.equal(result.installed, false, content);
    assert.equal(result.invalid, true, content);
    assert.equal(typeof result.error, 'string', content);
  }

  const ok = checkExistingInstallation(project(t, '{"version": "1.3.6"}'));
  assert.equal(ok.installed, true);
  assert.equal(ok.version, '1.3.6');
});

for (const command of ['install', 'update', 'uninstall', 'status', 'add-engine']) {
  test(`${command}: unreadable state.json stops with a diagnostic and changes nothing`, (t) => {
    const dir = project(t, CONFLICTED);
    const before = tree(dir);

    const r = spawnSync(process.execPath, [CLI, command], {
      cwd: dir,
      input: '',
      encoding: 'utf8',
      timeout: 20_000,
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    const output = r.stdout + r.stderr;

    assert.equal(r.status, 1, output);
    assert.match(output, /\.reversa\/state\.json exists but could not be read/);
    assert.doesNotMatch(output, /not installed/i);
    assert.deepEqual(tree(dir), before, 'no file may be created or removed');
    assert.equal(readFileSync(join(dir, '.reversa', 'state.json'), 'utf8'), CONFLICTED);
  });
}
