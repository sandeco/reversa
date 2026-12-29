import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tempProject } from './temp-project.mjs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const HOOK = fileURLToPath(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url));

function runHook(filePath) {
  const dir = tempProject('reversa-bug02-');
  mkdirSync(join(dir, '.reversa'), { recursive: true });
  writeFileSync(join(dir, '.reversa', 'reversa-config.json'), JSON.stringify({ version: 1, allowLegacyEdits: true, allowedPaths: ["**"] }));
  const payload = JSON.stringify({ tool_name: 'Write', cwd: dir, tool_input: { file_path: filePath } });
  const r = spawnSync(process.execPath, [HOOK], { env: { ...process.env, CLAUDE_PROJECT_DIR: undefined }, cwd: dir, input: payload, encoding: 'utf8' });
  return { exit: r.status, out: JSON.parse(r.stdout || '{}') };
}

for (const p of ['.reversa/REVERSA-CONFIG.JSON', '.Reversa/Reversa-Config.json', '.reversa/./reversa-config.json']) {
  test(`denies config path variant ${p}`, () => {
    const r = runHook(p);
    assert.equal(r.exit, 0);
    assert.equal(r.out.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(r.out.hookSpecificOutput.permissionDecisionReason, /ato exclusivo do usuário/);
  });
}
