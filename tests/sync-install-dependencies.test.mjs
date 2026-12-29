import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('sync installs dependencies before checking installer transport', () => {
  const workflow = readFileSync(new URL('../.github/workflows/sync-impeccable.yml', import.meta.url), 'utf8');
  const uses = workflow.split('\n').filter(line => line.includes('github.event.inputs.tag'));
  assert.equal(uses.length, 1);
  assert.match(uses[0], /^ +TAG: /);
  assert.ok(workflow.includes('node scripts/sync-impeccable.mjs --tag "$TAG"'));
  const check = workflow.indexOf('node scripts/test-installer-transport.mjs');
  assert.ok(check > 0);
  assert.match(workflow.slice(0, check), /^ +npm ci\s*$/m);
});
