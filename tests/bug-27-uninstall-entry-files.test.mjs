import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEntryFile } from '../lib/commands/uninstall.js';

test('entry file classification covers every engine entry file', () => {
  for (const f of ['CLAUDE.md','AGENTS.md','GEMINI.md','.cursorrules','.windsurfrules','.clinerules','.roorules','CONVENTIONS.md','.github/copilot-instructions.md','.amazonq/rules/reversa.md','.gitignore']) {
    assert.equal(isEntryFile(f), true, f);
  }
  assert.equal(isEntryFile('.reversa/state.json'), false);
});
