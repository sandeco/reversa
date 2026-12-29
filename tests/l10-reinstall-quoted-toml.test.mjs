import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { renderConfigToml } from '../lib/installer/reinstall.js';

test('reinstall keeps quoted and root dotted keys valid', () => {
  for (const source of [
    '[project]\n"version" = "old" # keep\n',
    "project.'name' = 'old' # keep\n[user]\nname = 'User'\n",
    '"project" . version = "old" # keep\n',
  ]) {
    const input = renderConfigToml(source, { project_name: 'New' }, '2');
    assert.ok(input.includes('# keep'));
    const parsed = execFileSync('python3', ['-c',
      'import json, sys, tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))',
    ], { input });
    assert.deepEqual(JSON.parse(parsed).project, { name: 'New', version: '2' });
  }
});
