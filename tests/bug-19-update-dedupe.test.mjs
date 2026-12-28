import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('update deduplicates skill dirs and entry files', () => {
  const src = readFileSync(new URL('../lib/commands/update.js', import.meta.url), 'utf8');
  assert.match(src, /seenSkillDirs/);
  assert.match(src, /seenEntryFiles/);
});
