import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writer } from '../lib/installer/writer.js';
import { loadManifest } from '../lib/installer/manifest.js';

test('Writer._rel returns POSIX relative paths', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug09-'));
  const w = new Writer(dir);
  assert.equal(w._rel(join(dir, '.agents', 'skills', 'x', 'SKILL.md')), '.agents/skills/x/SKILL.md');
});

test('loadManifest normalizes legacy backslash keys to POSIX', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug09-manifest-'));
  mkdirSync(join(dir, '.reversa', '_config'), { recursive: true });
  writeFileSync(join(dir, '.reversa', '_config', 'files-manifest.json'), JSON.stringify({ '.github\\copilot-instructions.md': 'abc' }));
  assert.deepEqual(loadManifest(dir), { '.github/copilot-instructions.md': 'abc' });
});
