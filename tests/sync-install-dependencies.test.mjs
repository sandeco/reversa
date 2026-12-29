import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('sync installs dependencies before checking installer transport', () => {
  const workflow = readFileSync('.github/workflows/sync-impeccable.yml', 'utf8');
  const check = workflow.indexOf('node scripts/test-installer-transport.mjs');
  assert.ok(check > 0);
  assert.match(workflow.slice(0, check), /^ +npm ci\s*$/m);
});
