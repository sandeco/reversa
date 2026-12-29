import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const hook = fileURLToPath(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url));
for (const input of ['{', 'null', '{}', '{"tool_name":"Edit"}',
  JSON.stringify({ tool_name: 'Write', cwd: 123, tool_input: { file_path: 'x' } })]) {
  test('deny malformed hook input ' + input, () => {
    const result = spawnSync(process.execPath, [hook], { env: { ...process.env, CLAUDE_PROJECT_DIR: undefined }, input, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
  });
}

test('ignore read tools', () => {
  const result = spawnSync(process.execPath, [hook], { env: { ...process.env, CLAUDE_PROJECT_DIR: undefined }, input: '{"tool_name":"Read"}', encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '');
});
