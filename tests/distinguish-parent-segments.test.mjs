import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, '.reversa'));
  return cwd;
}
const cli = fileURLToPath(new URL('../bin/reversa.js', import.meta.url));

function fixture(t) {
  const cwd = project(t);
  const src = join(cwd, 'node_modules/@mermaid-js/mermaid-cli/src');
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'cli.js'), '');
  writeFileSync(join(cwd, '.reversa/state.json'), '{}');
  mkdirSync(join(cwd, '_reversa_sdd'));
  return cwd;
}

test('local double-dot names remain subject to policy', t => {
  const cwd = project(t);
  const hook = fileURLToPath(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url));
  for (const file_path of ['..env.local', '...hidden/x.js', '../outside']) {
    const input = JSON.stringify({ cwd, tool_name: 'Write', tool_input: { file_path } });
    const result = spawnSync(process.execPath, [hook], { env: { ...process.env, CLAUDE_PROJECT_DIR: undefined }, cwd, input, encoding: 'utf8' });
    assert.equal(result.status, 0);
    if (file_path === '../outside') assert.equal(result.stdout, '');
    else assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
  }
});

test('export accepts a double-dot name but rejects the parent', t => {
  const cwd = fixture(t);
  const run = path => spawnSync(process.execPath, [cli, 'export-diagrams', '--output=' + path], { cwd });
  assert.equal(run('..images').status, 0);
  assert.ok(existsSync(join(cwd, '..images')));
  assert.equal(run('..').status, 1);
});
