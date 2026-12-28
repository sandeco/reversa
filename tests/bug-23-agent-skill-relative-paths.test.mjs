import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('relative references in debugger-fix and writer skills exist', () => {
  for (const [skill, rel] of [
    ['agents/reversa-debugger-fix/SKILL.md', '../reversa-debugger/references/bug-schema.md'],
    ['agents/reversa-writer/SKILL.md', '../reversa/references/step-03-specs-organization.md'],
  ]) {
    const src = readFileSync(join(root, skill), 'utf8');
    assert.ok(src.includes('`' + rel + '`'), `${skill} should reference ${rel}`);
    assert.ok(existsSync(join(root, dirname(skill), rel)), `${rel} must exist`);
  }
});
