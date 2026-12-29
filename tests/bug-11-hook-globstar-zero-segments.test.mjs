import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tempProject } from './temp-project.mjs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const HOOK = fileURLToPath(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url));

function allowed(target) {
  const dir = tempProject('reversa-bug11-');
  mkdirSync(join(dir, '.reversa'), { recursive: true });
  writeFileSync(join(dir, '.reversa', 'reversa-config.json'), JSON.stringify({ version: 1, allowLegacyEdits: true, allowedPaths: ['src/**/*.ts'] }));
  const payload = JSON.stringify({ tool_name: 'Write', cwd: dir, tool_input: { file_path: target } });
  const r = spawnSync(process.execPath, [HOOK], { env: { ...process.env, CLAUDE_PROJECT_DIR: undefined }, cwd: dir, input: payload, encoding: 'utf8' });
  assert.equal(r.status, 0);
  return r.stdout.trim() === '';
}

test('src/**/*.ts matches zero intermediate directories', () => {
  assert.equal(allowed('src/index.ts'), true);
  assert.equal(allowed('src/a/b.ts'), true);
  assert.equal(allowed('src/index.js'), false);
  assert.equal(allowed('other/src/index.ts'), false);
});
