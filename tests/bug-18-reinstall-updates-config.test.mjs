import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writer } from '../lib/installer/writer.js';

const base = { user_name: 'Old', chat_language: 'pt-br', doc_language: 'Português', answer_mode: 'chat', output_folder: '_reversa_sdd', engines: ['claude-code'], agents: ['reversa'] };

test('reinstall updates config.toml and version without touching config.user.toml', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug18-'));
  const w = new Writer(dir);
  w.createReversaDir({ ...base, project_name: 'oldproj' }, '1.3.5');
  const userCfg = join(dir, '.reversa', 'config.user.toml');
  writeFileSync(userCfg, 'custom = true\n');
  w.createReversaDir({ ...base, project_name: 'newproj', doc_language: 'English' }, '1.3.6', { reinstall: true });
  const toml = readFileSync(join(dir, '.reversa', 'config.toml'), 'utf8');
  assert.match(toml, /^name = "newproj"$/m);
  assert.match(toml, /^version = "1\.3\.6"$/m);
  assert.match(toml, /^doc_language = "English"$/m);
  assert.equal(readFileSync(join(dir, '.reversa', 'version'), 'utf8'), '1.3.6');
  assert.equal(readFileSync(userCfg, 'utf8'), 'custom = true\n');
});
