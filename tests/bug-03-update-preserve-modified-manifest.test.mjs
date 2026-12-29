import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeManifestAfterUpdate } from '../lib/commands/update.js';

test('preserves modified entries in the manifest after update', () => {
  const manifest = { 'a/keep.md': 'hash-a', 'a/modified.md': 'hash-m', 'a/new.md': 'old' };
  const merged = mergeManifestAfterUpdate({
    intact: ['a/keep.md'],
    modified: ['a/modified.md'],
    manifest,
    newManifest: { 'a/new.md': 'new-hash' },
  });
  assert.deepEqual(merged, {
    'a/keep.md': 'hash-a',
    'a/modified.md': 'hash-m',
    'a/new.md': 'new-hash',
  });
});
