import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writer } from '../lib/installer/writer.js';

test('installed forward shell scripts are executable on POSIX', { skip: process.platform === 'win32' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug20-'));
  const w = new Writer(dir);
  const reversaDir = join(dir, '.reversa');
  w._mkdir(reversaDir);
  w._installForwardAssets(reversaDir, { engines: [], agents: [] }, '1.3.6');
  const script = join(reversaDir, 'scripts', 'sh', 'verify-prerequisites.sh');
  assert.ok((statSync(script).mode & 0o111) !== 0);
});
