import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('transport smoke test checks user-invoked, model-invoked and impeccable skills installed by the Writer', () => {
  const r = spawnSync(process.execPath, ['scripts/test-installer-transport.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const check of [
    'flag disable-model-invocation atravessou para o SKILL.md instalado',
    'policy.allow_implicit_invocation atravessou no agents/openai.yaml instalado',
    'skill model-invoked (reversa) instalada sem disable-model-invocation: true no SKILL.md',
    'skill model-invoked (reversa) instalada sem allow_implicit_invocation: false no openai.yaml',
    'launcher scripts/impeccable instalado',
    'bit executável preservado no launcher de impeccable',
  ]) {
    assert.ok(r.stdout.includes(`✓ ${check}`), `check not reported as passed: ${check}\n${r.stdout}`);
  }
});

test('CI installs the npm dependencies before running the transport smoke test', () => {
  const workflow = readFileSync(join(ROOT, '.github/workflows/verify-invocation.yml'), 'utf8');
  const runs = [...workflow.matchAll(/^\s*(?:-\s+)?run:\s*(.+?)\s*$/gm)].map(m => m[1]);
  const install = runs.indexOf('npm ci');
  const transport = runs.findIndex(cmd => /test-installer-transport\.mjs|npm run verify/.test(cmd));
  assert.notEqual(install, -1, `no "npm ci" step in: ${runs.join(' | ')}`);
  assert.notEqual(transport, -1, 'no step runs the transport smoke test');
  assert.ok(install < transport, 'npm ci must run before the transport smoke test');
});
