import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('categories and CSV values retain their meaning', t => {
  const result = spawnSync('python3', ['-E', '-B', '-c', `
from analyze_data import is_temporal
from parse_data import parse_csv, parse_number
from tempfile import TemporaryDirectory
from pathlib import Path

assert not is_temporal(['Marketing', 'Primary', 'Summary', 'Decimal', 'Novelty'])
assert not is_temporal(['Outros', 'Setor', 'Email'])
assert is_temporal(['jan/2024', 'Fev', 'Mar'])
for months in [
    ['Janeiro', 'Fevereiro', 'Março'], ['Setembro', 'Outubro', 'Novembro'],
    ['January', 'February', 'March'], ['Sept', 'Oct'], ['enero', 'febrero', 'marzo'],
    ['septiembre', 'octubre', 'noviembre'], ['April', 'May', 'June', 'July', 'August', 'December'],
]:
    for month in months:
        assert is_temporal([month]), month
assert parse_number('1,234') == 1.234
with TemporaryDirectory() as tmp:
    path = Path(tmp) / 'input.csv'
    path.write_text('label;value\\na;1,234,567\\nb;invalid\\nc;0\\n')
    assert parse_csv(str(path), delimiter=';')['series'][0]['data'] == [1234567, 0, 0]
`], { encoding: 'utf8', cwd: new URL('../agents/reversa-highcharts-visualizer/scripts/', import.meta.url) });
  if (result.error?.code === 'ENOENT') return t.skip('python3 unavailable');
  assert.equal(result.status, 0, result.stderr);
});
