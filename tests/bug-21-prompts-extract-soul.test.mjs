import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DISCOVERY_CORE, listAllAgents } from '../lib/installer/prompts.js';

test('reversa-extract-soul belongs to DISCOVERY_CORE', () => {
  assert.ok(DISCOVERY_CORE.includes('reversa-extract-soul'));
  assert.ok(listAllAgents().includes('reversa-extract-soul'));
});
