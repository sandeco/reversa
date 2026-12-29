import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test('express compatibility validates an explicit full-cycle control', t => {
  const root = fixture(t);
  const control = join(root, 'feature');
  const run = path => {
    const env = { ...process.env };
    delete env.REVERSA_CONTROL_FEATURE;
    if (path !== undefined) env.REVERSA_CONTROL_FEATURE = path;
    return spawnSync(process.execPath, ['scripts/test-code-express-compat.mjs'], { cwd: new URL('../', import.meta.url), env, encoding: 'utf8' });
  };
  assert.equal(run().status, 0);
  assert.equal(run(control).status, 1);
  fs.mkdirSync(control);
  assert.equal(run(control).status, 1);
  for (const dir of ['interfaces', 'audit']) fs.mkdirSync(join(control, dir));
  for (const name of ['requirements', 'roadmap', 'investigation', 'data-delta', 'onboarding']) {
    fs.writeFileSync(join(control, name + '.md'), '# ' + name);
  }
  fs.writeFileSync(join(control, 'actions.md'), '| T001 | task | [X] |\n');
  const result = run(control);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /a feature real tem os artefatos/);
});
