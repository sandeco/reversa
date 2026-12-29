import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tempProject } from './temp-project.mjs';
import { join } from 'node:path';
import inquirer from 'inquirer';
import { buildManifest, saveManifest } from '../lib/installer/manifest.js';
import uninstall, { classifyCreatedFiles } from '../lib/commands/uninstall.js';

test('detects modified skill directory through manifest file keys', () => {
  const dir = tempProject('reversa-bug04-');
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
  const dir = tempProject('reversa-bug04-intact-');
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

test('confirmed uninstall preserves edited skill files and removes an intact sibling', async t => {
  const root = tempProject('reversa-bug04-cli-');
  const skills = ['.agents/skills/edited', '.agents/skills/intact'];
  const files = skills.map(dir => dir + '/SKILL.md');
  for (const dir of skills) mkdirSync(join(root, dir), { recursive: true });
  for (const file of files) writeFileSync(join(root, file), 'original');
  saveManifest(root, buildManifest(root, files));
  writeFileSync(join(root, '.reversa/state.json'), JSON.stringify({ created_files: skills }));
  writeFileSync(join(root, files[0]), 'mine');
  t.mock.method(inquirer, 'prompt', async () => ({ confirmed: 'remove' }));
  const cwd = process.cwd();
  try {
    process.chdir(root);
    await uninstall([]);
  } finally {
    process.chdir(cwd);
  }
  assert.equal(readFileSync(join(root, files[0]), 'utf8'), 'mine');
  assert.equal(existsSync(join(root, files[1])), false);
});
