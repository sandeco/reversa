import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

test('npm pack excludes Python bytecode from skills', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'pack-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, 'package.json'), readFileSync(new URL('../package.json', import.meta.url)));
  const scripts = join(cwd, 'agents/chart/scripts');
  mkdirSync(join(scripts, '__pycache__'), { recursive: true });
  const ignore = new URL('../agents/.npmignore', import.meta.url);
  if (existsSync(ignore)) writeFileSync(join(cwd, 'agents/.npmignore'), readFileSync(ignore));
  for (const file of ['chart.py', 'chart.pyc', '__pycache__/chart.cpython-315.pyc']) {
    writeFileSync(join(scripts, file), '');
  }
  const run = spawnSync('npm', ['pack', '--offline', '--ignore-scripts', '--dry-run', '--json'],
    { cwd, env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: '1', TMPDIR: cwd, TEMP: cwd, TMP: cwd }, encoding: 'utf8', shell: process.platform === 'win32' });
  assert.equal(run.status, 0, run.stderr);
  const files = JSON.parse(run.stdout)[0].files.map(f => f.path);
  assert.ok(files.includes('agents/chart/scripts/chart.py'));
  assert.deepEqual(files.filter(f => f.endsWith('.pyc')), []);
});
