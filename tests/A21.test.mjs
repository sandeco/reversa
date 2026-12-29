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
    const run = spawnSync('python3', ['-B', 'templates/documentation/scripts/' + script + '.py', ...args],
      { cwd: new URL('../', import.meta.url) });
    if (run.error?.code === 'ENOENT') return t.skip('python3 unavailable');
    assert.equal(run.status, 0, run.stderr.toString());
  }
  const data = JSON.parse(readFileSync(deps));
  assert.equal(data.schemaVersion, 2);
  assert.equal(data.nodes.length, 2);
  assert.equal(data.analysisStatus, 'unavailable');
  assert.equal(data.edges, null);
  assert.equal(data.cycles, null);
});

test('the inline fallback and 3D renderer distinguish unknown edges from an empty graph', () => {
  const read = path => readFileSync(new URL('../agents/' + path, import.meta.url), 'utf8');
  const policy = read('reversa-docs-mapper/references/extraction-policy.md');
  assert.match(policy, /schemaVersion: 2.*analysisStatus: "unavailable".*edges: null.*cycles: null/);
  const guide = read('reversa-arquitetura-3d/references/DEPENDENCY_GRAPH_3D.md');
  const example = guide.split('```javascript')[1].split('```')[0];
  const calls = [];
  const render = new Function('renderGraph', example + '\nreturn renderDependencies;')(data => calls.push(data));
  const container = {};
  render({ analysisStatus: 'unavailable', edges: null }, container);
  assert.equal(container.textContent, 'Dependências não calculadas');
  assert.equal(calls.length, 0);
  render({ edges: [] }, container);
  assert.equal(calls.length, 1);
});
