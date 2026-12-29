import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { copyFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'reversa test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('BUG-25 catches a broken parser even under PYTHONOPTIMIZE', t => {
  if (spawnSync('python3', ['--version']).error?.code === 'ENOENT') return t.skip('python3 unavailable');
  const cwd = project(t);
  const source = fileURLToPath(new URL('./bug-25-highcharts-parser-analysis.test.mjs', import.meta.url));
  const regression = join(cwd, 'tests/bug-25-highcharts-parser-analysis.test.mjs');
  mkdirSync(join(cwd, 'tests'));
  copyFileSync(source, regression);
  const scripts = join(cwd, 'agents/reversa-highcharts-visualizer/scripts');
  mkdirSync(scripts, { recursive: true });
  writeFileSync(join(scripts, 'parse_data.py'), 'parse_number = parse_csv = lambda _: None');
  writeFileSync(join(scripts, 'analyze_data.py'), 'is_temporal = analyze_series = None');
  const result = spawnSync(process.execPath, [
    '--test', regression,
  ], { cwd, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined, PYTHONOPTIMIZE: '1' } });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /AssertionError/);
});
