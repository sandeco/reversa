import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const HOOK = resolve('templates/hooks/check-legacy-policy.mjs');

for (const value of [null, [], 'true', 42]) {
  test(`denies when config is ${JSON.stringify(value)}`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'reversa-bug10-'));
    mkdirSync(join(dir, '.reversa'), { recursive: true });
    writeFileSync(join(dir, '.reversa', 'reversa-config.json'), JSON.stringify(value));
    const payload = JSON.stringify({ tool_name: 'Write', cwd: dir, tool_input: { file_path: 'package.json' } });
    const r = spawnSync(process.execPath, [HOOK], { cwd: dir, input: payload, encoding: 'utf8' });
    assert.equal(r.status, 0);
    const out = JSON.parse(r.stdout || '{}');
    assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /esperado objeto JSON/);
  });
}
