import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const HOOK = resolve('templates/hooks/check-legacy-policy.mjs');

function allowed(target) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug11-'));
  mkdirSync(join(dir, '.reversa'), { recursive: true });
  writeFileSync(join(dir, '.reversa', 'reversa-config.json'), JSON.stringify({ version: 1, allowLegacyEdits: true, allowedPaths: ['src/**/*.ts'] }));
  const payload = JSON.stringify({ tool_name: 'Write', cwd: dir, tool_input: { file_path: target } });
  const r = spawnSync(process.execPath, [HOOK], { cwd: dir, input: payload, encoding: 'utf8' });
  assert.equal(r.status, 0);
  return r.stdout.trim() === '';
}

test('src/**/*.ts matches zero intermediate directories', () => {
  assert.equal(allowed('src/index.ts'), true);
  assert.equal(allowed('src/a/b.ts'), true);
  assert.equal(allowed('src/index.js'), false);
  assert.equal(allowed('other/src/index.ts'), false);
});
