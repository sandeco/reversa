import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test('only protected configuration can grant custom folders', t => {
  const cwd = fixture(t);
  fs.mkdirSync(join(cwd, '.reversa'));
  fs.writeFileSync(join(cwd, '.reversa/reversa-config.json'), '{"allowLegacyEdits":false,"outputFolder":"specs"}');
  fs.writeFileSync(join(cwd, '.reversa/state.json'), '{"output_folder":"src"}');
  for (const [target, blocked] of [
    ['src/app.js', true], ['specs/doc.md', false], ['.reversa/state.json', false], ['.reversa/hooks/check-legacy-policy.mjs', true],
    ['.reversa/HOOKS/new', true], ['.reversa/context/notes', false],
  ]) {
    const input = JSON.stringify({ cwd, tool_name: 'Write', tool_input: { file_path: target } });
    const result = execFileSync(process.execPath, ['templates/hooks/check-legacy-policy.mjs'], { input });
    assert.equal(result.length ? JSON.parse(result).hookSpecificOutput.permissionDecision : '', blocked ? 'deny' : '', target);
  }
});
