import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tempProject } from './temp-project.mjs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const HOOK = fileURLToPath(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url));

function runHook(config) {
  const dir = tempProject('reversa-bug01-');
  mkdirSync(join(dir, '.reversa'), { recursive: true });
  writeFileSync(join(dir, '.reversa', 'reversa-config.json'), JSON.stringify(config));
  const payload = JSON.stringify({ tool_name: 'Write', cwd: dir, tool_input: { file_path: 'package.json' } });
  const r = spawnSync(process.execPath, [HOOK], { env: { ...process.env, CLAUDE_PROJECT_DIR: undefined }, cwd: dir, input: payload, encoding: 'utf8' });
  return { exit: r.status, out: JSON.parse(r.stdout || '{}') };
}

for (const bad of ['src/**', 123, {}, true]) {
  test(`denies when allowedPaths is ${JSON.stringify(bad)}`, () => {
    const r = runHook({ version: 1, allowLegacyEdits: true, allowedPaths: bad });
    assert.equal(r.exit, 0);
    assert.equal(r.out.hookSpecificOutput.permissionDecision, 'deny');
  });
}
