import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPathUnder } from '../lib/commands/update.js';

test('does not treat sibling skill prefixes as children', () => {
  assert.equal(isPathUnder('.agents/skills/reversa-scout/SKILL.md', '.agents/skills/reversa'), false);
  assert.equal(isPathUnder('.agents/skills/reversa/SKILL.md', '.agents/skills/reversa'), true);
  assert.equal(isPathUnder('.agents\\skills\\reversa\\SKILL.md', '.agents/skills/reversa'), true);
  assert.equal(isPathUnder('.agents/skills/reversa-docs/SKILL.md', '.agents/skills/reversa-docs'), true);
});
