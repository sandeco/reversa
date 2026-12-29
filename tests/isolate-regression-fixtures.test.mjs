import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('hook tests work outside the checkout and remove their temporary projects', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'isolation-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, TMPDIR: cwd, TMP: cwd, TEMP: cwd };
  delete env.NODE_TEST_CONTEXT;
  const suite = fileURLToPath(new URL('./bug-01-hook-invalid-allowedpaths.test.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [suite], { cwd, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(readdirSync(cwd).filter(name => name.startsWith('reversa-')), []);
});
