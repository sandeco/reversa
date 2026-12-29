import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('US thousands separators require groups of three', t => {
  const result = spawnSync('python3', ['-B', '-c', `
from parse_data import parse_number
import json
print(json.dumps([parse_number(v) for v in
    ('1,2,3.00', '1234,567.00', '1,,234.00', '-$1,234,567.89', '1.234,56')]))
`], { cwd: new URL('../agents/reversa-highcharts-visualizer/scripts/', import.meta.url), encoding: 'utf8' });
  if (result.error?.code === 'ENOENT') return t.skip('python3 unavailable');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [null, null, null, -1234567.89, 1234.56]);
});
