import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, statSync, rmSync } from "node:fs";
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Writer } from '../lib/installer/writer.js';

test('private forward scripts stay private across install and refresh', { skip: process.platform === 'win32' }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'private-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const writer = new Writer(dir);
  const root = join(dir, '.reversa');
  writer._mkdir(root);
  const script = join(root, 'scripts/sh/verify-prerequisites.sh');
  const mask = process.umask(0o077);
  try {
    writer._installForwardAssets(root, { engines: [], agents: [] }, '1.3.6');
  } finally {
    process.umask(mask);
  }
  assert.equal(statSync(script).mode & 0o777, 0o700);
  chmodSync(script, 0o700);
  writer.refreshForwardAssets(new Set());
  assert.equal(statSync(script).mode & 0o777, 0o700);
});
