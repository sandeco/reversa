import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test('parser and analyzer emit strict JSON for non-finite inputs', t => {
  if (spawnSync('python3', ['--version']).error?.code === 'ENOENT') return t.skip('python3 unavailable');
  const root = fixture(t);
  const run = (name, file) => JSON.parse(execFileSync('python3', [
    '-B', 'agents/reversa-highcharts-visualizer/scripts/' + name + '_data.py', file, '--encoding', 'utf-8',
  ], { cwd: new URL('../', import.meta.url) }));
  const csv = join(root, 'data.csv');
  fs.writeFileSync(csv, 'key,value\na,NaN\nb,Infinity\nc,-inf\nd,\ne,12\n');
  assert.deepEqual(run('parse', csv).series[0].data, [0, 0, 0, 0, 12]);
  assert.equal(run('analyze', csv).series_analysis[0].sum, 12);
  const json = join(root, 'data.json');
  fs.writeFileSync(json, '{"series":[{"name":"a","data":[1e999,NaN,2]}]}');
  assert.deepEqual(run('parse', json).series[0].data, [null, null, 2]);
  assert.equal(run('analyze', json).series_analysis[0].count, 1);
});
