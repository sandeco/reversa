import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writer } from '../lib/installer/writer.js';

test('updateGitignore includes all Reversa writable folders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug28-'));
  new Writer(dir).updateGitignore('_reversa_sdd', '_reversa_forward');
  const gi = readFileSync(join(dir, '.gitignore'), 'utf8');
  for (const folder of ['_reversa_sdd/', '_reversa_forward/', '_reversa_docs/', '_reversa_bugs/', '_reversa_refactor/']) {
    assert.ok(gi.includes(folder), `missing ${folder}`);
  }
});
