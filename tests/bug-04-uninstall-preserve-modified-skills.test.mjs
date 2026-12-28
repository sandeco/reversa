import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyCreatedFiles } from '../lib/commands/uninstall.js';

test('detects modified skill directory through manifest file keys', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug04-'));
  const skillDir = join(dir, '.agents', 'skills', 'reversa-scout');
  mkdirSync(skillDir, { recursive: true });
  const file = join(skillDir, 'SKILL.md');
  writeFileSync(file, 'original');
  const originalHash = createHash('sha256').update('original').digest('hex');
  writeFileSync(file, 'edited by user');
  const manifest = { '.agents/skills/reversa-scout/SKILL.md': originalHash };
  const r = classifyCreatedFiles(dir, ['.agents/skills/reversa-scout'], manifest);
  assert.deepEqual(r.modifiedFiles, ['.agents/skills/reversa-scout']);
  assert.deepEqual(r.toRemove, []);
});

test('keeps intact skill directory as removable', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug04-intact-'));
  const skillDir = join(dir, '.agents', 'skills', 'reversa-scout');
  mkdirSync(skillDir, { recursive: true });
  const file = join(skillDir, 'SKILL.md');
  writeFileSync(file, 'original');
  const originalHash = createHash('sha256').update('original').digest('hex');
  const manifest = { '.agents/skills/reversa-scout/SKILL.md': originalHash };
  const r = classifyCreatedFiles(dir, ['.agents/skills/reversa-scout'], manifest);
  assert.deepEqual(r.modifiedFiles, []);
  assert.deepEqual(r.toRemove, ['.agents/skills/reversa-scout']);
});
