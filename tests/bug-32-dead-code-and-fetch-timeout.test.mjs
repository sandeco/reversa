import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('dead code removed and fetch has a timeout', () => {
  const update = readFileSync(new URL('../lib/commands/update.js', import.meta.url), 'utf8');
  assert.match(update, /AbortSignal\.timeout\(5000\)/);
  const validator = readFileSync(new URL('../lib/installer/validator.js', import.meta.url), 'utf8');
  assert.doesNotMatch(validator, /checkFileConflict/);
  const manifest = readFileSync(new URL('../lib/installer/manifest.js', import.meta.url), 'utf8');
  assert.doesNotMatch(manifest, /hasFileBeenModified/);
});
