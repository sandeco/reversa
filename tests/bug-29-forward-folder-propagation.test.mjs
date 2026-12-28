import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writer } from '../lib/installer/writer.js';

test('createReversaDir propagates custom output/forward folders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug29-'));
  new Writer(dir).createReversaDir({
    project_name: 'p', user_name: 'u', chat_language: 'pt-br', doc_language: 'Português',
    answer_mode: 'chat', output_folder: 'specs', forward_folder: 'forward',
    engines: ['claude-code'], agents: ['reversa'],
  }, '1.3.6');
  const state = JSON.parse(readFileSync(join(dir, '.reversa', 'state.json'), 'utf8'));
  assert.equal(state.output_folder, 'specs');
  assert.equal(state.forward_folder, 'forward');
  const setup = JSON.parse(readFileSync(join(dir, '.reversa', 'setup.json'), 'utf8'));
  assert.equal(setup.paths['sdd-dir'], 'specs');
  assert.equal(setup.paths['forward-dir'], 'forward');
});
