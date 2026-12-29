import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writer, tomlString } from '../lib/installer/writer.js';

test('tomlString escapes quotes, backslashes and $&', () => {
  assert.equal(tomlString('a "b" \\ $&'), '"a \\"b\\" \\\\ $&"');
});

test('createReversaDir writes escaped values and real version', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug13-'));
  const w = new Writer(dir);
  w.createReversaDir({
    project_name: 'proj "quote" $&',
    user_name: 'user \\ name',
    chat_language: 'pt-br',
    doc_language: 'Português',
    answer_mode: 'chat',
    output_folder: '_reversa_sdd',
    engines: ['claude-code'],
    agents: ['reversa'],
  }, '1.3.6');
  const toml = readFileSync(join(dir, '.reversa', 'config.toml'), 'utf8');
  assert.match(toml, /^name = "proj \\"quote\\" \$&"$/m);
  assert.match(toml, /^version = "1\.3\.6"$/m);
  assert.match(toml, /^name = "user \\\\ name"$/m);
});
