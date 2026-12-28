import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import inquirer from 'inquirer';
import update from '../lib/commands/update.js';
import { Writer } from '../lib/installer/writer.js';
import { buildManifest, saveManifest } from '../lib/installer/manifest.js';

const POSIX_ONLY = { skip: process.platform === 'win32' };
const SH_SCRIPTS = readdirSync(new URL('../templates/forward/scripts/sh/', import.meta.url))
  .filter(f => f.endsWith('.sh'));

function tempProject(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug20-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const installedScripts = (dir) => SH_SCRIPTS.map(f => join(dir, '.reversa', 'scripts', 'sh', f));

function assertExecutable(dir) {
  for (const script of installedScripts(dir)) {
    assert.ok((statSync(script).mode & 0o111) !== 0, `${script} should be executable`);
  }
}

// Instalados por uma versão sem a correção: sem bit de execução.
function dropExecutableBits(dir) {
  for (const script of installedScripts(dir)) chmodSync(script, 0o644);
}

test('installed forward shell scripts are executable on POSIX', POSIX_ONLY, (t) => {
  const dir = tempProject(t);
  const w = new Writer(dir);
  const reversaDir = join(dir, '.reversa');
  w._mkdir(reversaDir);
  w._installForwardAssets(reversaDir, { engines: [], agents: [] }, '1.3.6');
  assert.deepEqual([...SH_SCRIPTS].sort(), ['bind-to-extraction.sh', 'prepare-roadmap.sh', 'verify-prerequisites.sh']);
  assertExecutable(dir);
});

test('refreshForwardAssets rewrites the forward assets and makes the shell scripts executable', POSIX_ONLY, (t) => {
  const dir = tempProject(t);
  const w = new Writer(dir);
  const reversaDir = join(dir, '.reversa');
  w._mkdir(reversaDir);
  w._installForwardAssets(reversaDir, { engines: [], agents: [] }, '1.3.6');
  dropExecutableBits(dir);

  new Writer(dir).refreshForwardAssets(new Set());

  assertExecutable(dir);
});

test('reversa update refreshes the forward assets without crashing and restores +x', POSIX_ONLY, async (t) => {
  const dir = tempProject(t);
  // Instalação real mínima, sem engines: o update não copia skills e vai
  // direto ao refresh dos assets forward.
  const writer = new Writer(dir);
  writer.createReversaDir({
    project_name: 'bug20', user_name: 'tester', chat_language: 'pt-br', doc_language: 'Português',
    answer_mode: 'chat', output_folder: '_reversa_sdd', engines: [], agents: [],
  }, '1.0.0');
  writer.saveCreatedFiles();
  saveManifest(dir, buildManifest(dir, writer.manifestPaths));
  dropExecutableBits(dir);

  t.mock.method(globalThis, 'fetch', async () => ({ ok: false })); // npm offline
  t.mock.method(inquirer, 'prompt', async () => ({ confirm: true }));
  t.mock.method(console, 'log', () => {});
  t.mock.method(process.stderr, 'write', () => true);
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    await update([]);
  } finally {
    process.chdir(cwd);
  }

  assertExecutable(dir);
});
