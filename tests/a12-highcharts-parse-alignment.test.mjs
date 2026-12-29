import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// A12: parse_data.py dropped blank CSV rows from the categories but still
// emitted a value for them in every series, and in tabular JSON a short row
// lost its position in the series. Values ended up under the wrong category.
// Rows are now normalized once, and in JSON a missing value is an explicit
// null (CSV cells: see L6).

const SCRIPTS = fileURLToPath(new URL('../agents/reversa-highcharts-visualizer/scripts/', import.meta.url));
const probe = spawnSync('python3', ['--version']);
const skip = (probe.error || probe.status !== 0) && 'python3 not available';

function tempFile(t, name, content) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-a12-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, name);
  writeFileSync(file, content, 'utf8');
  return file;
}

// The assertions run here, in Node, on the JSON the parser returns.
// -B keeps __pycache__ out of agents/ (it would ship in the npm package).
function parse(t, name, content) {
  const file = tempFile(t, name, content);
  const code = [
    'import json, sys',
    'sys.path.insert(0, sys.argv[1])',
    'from parse_data import parse_csv, parse_json_data',
    'path = sys.argv[2]',
    'print(json.dumps(parse_json_data(path) if path.endswith(".json") else parse_csv(path, delimiter=",")))',
  ].join('\n');
  const r = spawnSync('python3', ['-B', '-c', code, SCRIPTS, file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

function assertAligned(result) {
  for (const s of result.series) {
    assert.equal(s.data.length, result.categories.length, `series "${s.name}" must have one value per category`);
  }
}

test('CSV: a blank line between rows does not shift the values', { skip }, (t) => {
  const result = parse(t, 'blank.csv', 'cat,v\nA,10\n\nB,20\n');
  assert.deepEqual(result.categories, ['A', 'B']);
  assert.deepEqual(result.series[0].data, [10, 20]);
  assertAligned(result);
});

test('CSV: a row with only delimiters is a blank row too', { skip }, (t) => {
  const result = parse(t, 'delims.csv', 'cat,v\nA,10\n,\nB,20\n');
  assert.deepEqual(result.categories, ['A', 'B']);
  assert.deepEqual(result.series[0].data, [10, 20]);
});

test('CSV: short rows keep one value per category', { skip }, (t) => {
  const result = parse(t, 'short.csv', 'cat,v1,v2\nA,1,2\nB,3\n\nC,,6\n');
  assert.deepEqual(result.categories, ['A', 'B', 'C']);
  assertAligned(result);
  assert.equal(result.series[1].data[2], 6, 'C keeps its own v2');
});

test('JSON rows: a short row keeps its position with null', { skip }, (t) => {
  const result = parse(t, 'rows.json', JSON.stringify([['cat', 'v'], ['X'], ['Y', 20]]));
  assert.deepEqual(result.categories, ['X', 'Y']);
  assert.deepEqual(result.series[0].data, [null, 20]);
  assertAligned(result);
});

test('JSON rows: an empty row is skipped instead of crashing or shifting values', { skip }, (t) => {
  const result = parse(t, 'empty-row.json', JSON.stringify([['cat', 'v'], ['X', 1], [], ['Y', 2]]));
  assert.deepEqual(result.categories, ['X', 'Y']);
  assert.deepEqual(result.series[0].data, [1, 2]);
});

test('JSON objects: a missing key is null, not an invented zero', { skip }, (t) => {
  const result = parse(t, 'objects.json', JSON.stringify([{ cat: 'X', v: 10 }, { cat: 'Y' }, { cat: 'Z', v: 0 }]));
  assert.deepEqual(result.categories, ['X', 'Y', 'Z']);
  assert.deepEqual(result.series[0].data, [10, null, 0]);
  assertAligned(result);
});

test('analyze_data.py skips the gaps instead of counting invented zeros', { skip }, (t) => {
  const file = tempFile(t, 'gaps.json', JSON.stringify([{ cat: 'A', v: 1 }, { cat: 'B' }, { cat: 'C', v: 5 }]));
  const r = spawnSync('python3', ['-B', join(SCRIPTS, 'analyze_data.py'), file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const { series_analysis: [analysis] } = JSON.parse(r.stdout);
  assert.equal(analysis.count, 2);
  assert.equal(analysis.min, 1);
  assert.equal(analysis.max, 5);
});
