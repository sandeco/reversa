import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const HOOK = resolve('templates/hooks/check-legacy-policy.mjs');

test('parses reversa-config.json with UTF-8 BOM', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug17-'));
  mkdirSync(join(dir, '.reversa'), { recursive: true });
  const bom = Buffer.from([0xEF, 0xBB, 0xBF]);
  writeFileSync(join(dir, '.reversa', 'reversa-config.json'), Buffer.concat([bom, Buffer.from(JSON.stringify({ version: 1, allowLegacyEdits: true, allowedPaths: ['package.json'] }))]));
  const payload = JSON.stringify({ tool_name: 'Write', cwd: dir, tool_input: { file_path: 'package.json' } });
  const r = spawnSync(process.execPath, [HOOK], { cwd: dir, input: payload, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), '');
});
