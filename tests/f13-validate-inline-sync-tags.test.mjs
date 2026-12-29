import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

test('explicit tags never fall through to remote discovery', () => {
  function check(...args) {
    return spawnSync(process.execPath, ['scripts/sync-impeccable.mjs', '--check', ...args],
      { encoding: 'utf8', env: { ...process.env, PATH: '' } });
  }
  const valid = check('--tag=skill-v0.1.2');
  assert.match(valid.stdout, /skill-v0\.1\.2/);
  for (const value of ['', 'bad', 'skill-v01.2.3', 'skill-v1.02.3', 'skill-v1.2.03']) {
    assert.equal(check('--tag=' + value).status, 2);
    assert.equal(check('--tag', value).status, 2);
  }
});

test('add-engine imports only the fs operation it uses', () => {
  assert.doesNotMatch(readFileSync('lib/commands/add-engine.js', 'utf8'), /\b(?:existsSync|readFileSync)\b/);
});
