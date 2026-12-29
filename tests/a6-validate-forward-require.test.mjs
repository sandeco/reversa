import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const scripts = new URL('../templates/forward/scripts/', import.meta.url);
test('Bash rejects missing requirement names', () => {
  for (const args of [[], [''], ['--json']]) {
    const result = spawnSync('bash', ['sh/verify-prerequisites.sh', '--require', ...args], { cwd: scripts });
    assert.equal(result.status, 2);
  }
});

test('PowerShell usage passes an array to a single named parameter', () => {
  const script = readFileSync(new URL('ps/verify-prerequisites.ps1', scripts), 'utf8');
  const usage = script.split('\n').find(line => line.includes('ps1 '));
  assert.equal(usage.match(/-Require/g).length, 1);
  assert.match(usage, /-Require requirements,roadmap/);
});
