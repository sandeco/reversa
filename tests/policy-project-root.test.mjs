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
import { copyFileSync, readFileSync } from 'node:fs';

test('policy still applies after changing into a subdirectory', t => {
  const root = project(t);
  const cwd = join(root, 'src');
  mkdirSync(cwd);
  mkdirSync(join(root, '.reversa/hooks'), { recursive: true });
  const hook = join(root, '.reversa/hooks/check-legacy-policy.mjs');
  copyFileSync(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url), hook);
  for (const CLAUDE_PROJECT_DIR of [root, undefined]) {
    for (const file_path of ['../package.json', join(root, '.reversa/reversa-config.json')]) {
      const result = spawnSync(process.execPath, [hook], {
        cwd, env: { ...process.env, CLAUDE_PROJECT_DIR },
        input: JSON.stringify({ cwd, tool_name: 'Write', tool_input: { file_path } }),
      });
      assert.equal(result.status, 0);
      assert.match(result.stdout.toString(), /"permissionDecision":"deny"/);
    }
  }
  const command = readFileSync(new URL('../templates/hooks/README.md', import.meta.url), 'utf8').match(/"command": (.*)/)[1];
  assert.equal(JSON.parse(command), 'node "$CLAUDE_PROJECT_DIR/.reversa/hooks/check-legacy-policy.mjs"');
});
