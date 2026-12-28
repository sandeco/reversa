import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getLocalPackageVersion } from '../lib/commands/update.js';
import { readFileSync } from 'node:fs';

test('uses the local package.json version', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(getLocalPackageVersion(), pkg.version);
});
