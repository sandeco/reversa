import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { renderConfigToml } from '../lib/installer/reinstall.js';

const skip = spawnSync('python3', ['-I', '-c', 'import tomllib']).status !== 0
  ? 'python3 with tomllib unavailable' : false;

test('reinstall keeps quoted and root dotted keys valid', { skip }, () => {
  for (const source of [
    '[project]\n"version" = "old" # keep\n',
    "project.'name' = 'old' # keep\n[user]\nname = 'User'\n",
    '"project" . version = "old" # keep\n',
  ]) {
    const input = renderConfigToml(source, { project_name: 'New' }, '2');
    assert.ok(input.includes('# keep'));
    const parsed = execFileSync('python3', ['-I', '-c',
      'import json, sys, tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))',
    ], { input });
    assert.deepEqual(JSON.parse(parsed).project, { name: 'New', version: '2' });
  }
});

test('reinstall keeps a root inline table closed and warns for managed keys', { skip }, t => {
  const warn = t.mock.method(console, 'warn', () => {});
  for (const key of ['project', '"project"']) {
    const source = key + ' = { name = "old", version = "1" } # keep\n';
    const input = renderConfigToml(source, { project_name: 'New', user_name: 'Jo' }, '2');
    assert.ok(input.startsWith(source));
    const parsed = execFileSync('python3', ['-I', '-c',
      'import json, sys, tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))',
    ], { input });
    assert.deepEqual(JSON.parse(parsed), { project: { name: 'old', version: '1' }, user: { name: 'Jo' } });
  }
  assert.ok(warn.mock.calls.some(call => call.arguments[0].includes('project.name')));
  assert.ok(warn.mock.calls.some(call => call.arguments[0].includes('project.version')));
});
