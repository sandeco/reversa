import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'reversa test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
import { linkSync } from 'node:fs';

test('EC-07 denies config aliases even with unrestricted legacy edits', t => {
  const cwd = project(t);
  mkdirSync(join(cwd, '.reversa'));
  const config = '.reversa/reversa-config.json';
  writeFileSync(join(cwd, config), '{"allowLegacyEdits":true}');
  linkSync(join(cwd, config), join(cwd, 'alias'));
  for (const file_path of ['alias', config.replace('sa-', 'ſa-'), config + '.', config + ' ', config + '::$DATA', 'ordinary']) {
    const result = spawnSync(process.execPath, ['templates/hooks/check-legacy-policy.mjs'], {
      cwd: new URL('../', import.meta.url),
      env: { ...process.env, CLAUDE_PROJECT_DIR: undefined },
      input: JSON.stringify({ cwd, tool_name: 'Write', tool_input: { file_path } }),
    });
    assert.equal(result.status, 0);
    if (file_path === 'ordinary') assert.equal(result.stdout.length, 0);
    else assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny', file_path);
  }
});
