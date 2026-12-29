import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

test('mutual imports cannot be mistaken for a dependency-free project', t => {
  const dir = mkdtempSync(join(tmpdir(), 'deps-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'a.py'), 'import b');
  writeFileSync(join(dir, 'b.py'), 'import a');
  const modules = join(dir, 'modules.json');
  const deps = join(dir, 'deps.json');
  for (const [script, ...args] of [
    ['extract_modules', '--root', dir, '--out', modules],
    ['extract_deps', '--modules', modules, '--out', deps],
  ]) {
    const run = spawnSync('python3', ['templates/documentation/scripts/' + script + '.py', ...args]);
    assert.equal(run.status, 0, run.stderr.toString());
  }
  const data = JSON.parse(readFileSync(deps));
  assert.equal(data.nodes.length, 2);
  assert.equal(data.analysisStatus, 'unavailable');
  assert.equal(data.edges, null);
  assert.equal(data.cycles, null);
});
