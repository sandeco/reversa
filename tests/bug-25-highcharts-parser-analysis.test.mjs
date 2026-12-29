import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const code = `
import sys, tempfile, os
sys.path.insert(0, 'agents/reversa-highcharts-visualizer/scripts')
from parse_data import parse_number, parse_csv
from analyze_data import is_temporal, analyze_series
assert parse_number('1,234.56') == 1234.56
assert parse_number('1.234,56') == 1234.56
assert is_temporal(['SKU-1042']) is False
assert analyze_series([1, 2, 3, 4])['median'] == 2.5
path = tempfile.mktemp(suffix='.csv')
open(path, 'w').write('cat,val\\n"multi\\nline",10\\n')
assert parse_csv(path)['series'][0]['data'] == [10]
os.unlink(path)
print('ok')
`;
test('highcharts parser and analyzer bug fixes', () => {
  const r = spawnSync('python3', ['-E', '-B', '-c', code], { cwd: resolve('.'), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /ok/);
});
