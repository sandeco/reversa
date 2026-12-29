import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const code = `
import sys, tempfile, os
sys.path.insert(0, 'agents/reversa-highcharts-visualizer/scripts')
from parse_data import parse_number, parse_csv
from analyze_data import is_temporal, analyze_series
assert parse_number('1,234.56') == 1234.56
assert parse_number('1.234,56') == 1234.56
assert is_temporal(['SKU-1042']) is False
assert analyze_series([1, 2, 3, 4])['median'] == 2.5
with tempfile.TemporaryDirectory() as folder:
    path = os.path.join(folder, 'data.csv')
    with open(path, 'w') as f:
        f.write('cat,val\\n"multi\\nline",10\\n')
    parsed = parse_csv(path)
    assert parsed['categories'] == ['multi\\nline']
    assert parsed['series'][0]['data'] == [10]
print('ok')
`;
test('highcharts parser and analyzer bug fixes', t => {
  const r = spawnSync('python3', ['-E', '-B', '-c', code], { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
  if (r.error?.code === 'ENOENT') return t.skip('python3 unavailable');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /ok/);
});
