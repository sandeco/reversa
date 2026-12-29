import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('alternate project paths enforce the same write policy', t => {
  const dir = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'hook-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'project');
  const alias = join(dir, 'alias');
  fs.mkdirSync(root);
  for (const name of ['.reversa', 'src', '_reversa_sdd']) fs.mkdirSync(join(root, name));
  fs.writeFileSync(join(root, '.reversa/reversa-config.json'), '{"version":1,"allowLegacyEdits":false}');
  fs.symlinkSync(root, alias, 'junction');
  fs.symlinkSync(join(root, 'src'), join(root, '_reversa_sdd/link'), 'junction');
  const hook = fileURLToPath(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url));
  function check(cwd, file_path) {
    const input = JSON.stringify({ cwd, tool_name: 'Write', tool_input: { file_path } });
    const result = spawnSync(process.execPath, [hook], { env: { ...process.env, CLAUDE_PROJECT_DIR: undefined }, input, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  for (const path of [alias, '/System/Volumes/Data' + root].filter(p => fs.existsSync(p))) {
    assert.match(check(root, join(path, 'src/new.js')), /"deny"/);
    assert.match(check(path, join(root, '.reversa/reversa-config.json')), /"deny"/);
    assert.equal(check(root, join(path, '_reversa_sdd/new.md')), '');
  }
  assert.match(check(root, '_reversa_sdd/link/new.js'), /"deny"/);
  assert.equal(check(root, join(dir, 'outside')), '');
});
