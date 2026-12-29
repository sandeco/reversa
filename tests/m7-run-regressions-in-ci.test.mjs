import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('CI runs the npm regression suite and checks the help catalog', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.test, 'node scripts/run-tests.mjs');
  const workflow = readFileSync(new URL('../.github/workflows/verify-invocation.yml', import.meta.url), 'utf8');
  for (const path of ['README.md', 'docs/**', '.github/workflows/sync-impeccable.yml', 'tests/**', 'package-lock.json', '.github/workflows/verify-invocation.yml']) {
    assert.equal(workflow.split("'" + path + "'").length, 3, path);
  }
  assert.match(workflow, /PYTHONUTF8: "1"/);
  assert.ok(workflow.includes('run: npm test'));
  assert.ok(workflow.includes('gen-agents-help-catalog.mjs --check'));
  for (const target of ['windows-latest', 'macos-latest', 'ubuntu-latest', '18.20.2']) {
    assert.ok(workflow.includes(target), target);
  }
});
