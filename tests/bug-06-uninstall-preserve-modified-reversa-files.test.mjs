import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasModifiedUnderReversa } from '../lib/commands/uninstall.js';

test('detects modified files inside .reversa', () => {
  assert.equal(hasModifiedUnderReversa(['.reversa/hooks.yml']), true);
  assert.equal(hasModifiedUnderReversa(['.reversa\\reversa-config.json']), true);
});
test('returns false when no modified file is inside .reversa', () => {
  assert.equal(hasModifiedUnderReversa(['CLAUDE.md', '.agents/skills/reversa-scout/SKILL.md']), false);
});
