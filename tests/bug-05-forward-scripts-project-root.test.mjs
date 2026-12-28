import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

test('forward verify-prerequisites resolves project root three levels up', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug05-'));
  const scriptsDir = join(dir, '.reversa', 'scripts', 'sh');
  mkdirSync(scriptsDir, { recursive: true });
  const script = join(scriptsDir, 'verify-prerequisites.sh');
  copyFileSync(resolve('templates/forward/scripts/sh/verify-prerequisites.sh'), script);
  mkdirSync(join(dir, '_reversa_sdd'), { recursive: true });
  const r = spawnSync('bash', [script, '--json', '--require', 'sdd'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const json = JSON.parse(r.stdout);
  assert.equal(json['project-root'], dir);
  assert.deepEqual(json.missing, []);
});
