import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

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
import { symlinkSync } from 'node:fs';

function run(cwd, ...args) {
  return spawnSync(process.execPath, [cli, 'export-diagrams', ...args], { cwd, encoding: 'utf8' });
}

test('ignore broken and cyclic links without losing valid diagrams', t => {
  const cwd = fixture(t);
  const dir = join(cwd, '_reversa_sdd');
  symlinkSync(join(dir, 'missing'), join(dir, 'broken'), 'junction');
  symlinkSync(dir, join(dir, 'cycle'), 'junction');
  writeFileSync(join(dir, 'ok.md'), '```mermaid\ngraph TD\n```');
  const result = run(cwd);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1 exported/);
});

test('reject escaped state folder and linked default and explicit destinations', t => {
  const cwd = fixture(t);
  const outside = project(t);
  const state = join(cwd, '.reversa/state.json');
  writeFileSync(state, JSON.stringify({ output_folder: relative(cwd, outside) }));
  assert.equal(run(cwd).status, 1);
  assert.ok(!existsSync(join(outside, 'diagrams')));
  writeFileSync(state, '{}');
  symlinkSync(outside, join(cwd, '_reversa_sdd/diagrams'), 'junction');
  assert.equal(run(cwd).status, 1);
  assert.equal(run(cwd, '--output=_reversa_sdd/diagrams/new').status, 1);
  assert.ok(!existsSync(join(outside, 'new')));
});
