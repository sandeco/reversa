import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import inquirer from 'inquirer';
import update, { getLocalPackageVersion, writeUpdatedVersion } from '../lib/commands/update.js';
import { Writer } from '../lib/installer/writer.js';
import { buildManifest, saveManifest } from '../lib/installer/manifest.js';

const PKG_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function tempProject(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug08-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const readVersion = (dir) => readFileSync(join(dir, '.reversa', 'version'), 'utf8');
const readState = (dir) => JSON.parse(readFileSync(join(dir, '.reversa', 'state.json'), 'utf8'));

function writeInstalledVersion(dir, version) {
  mkdirSync(join(dir, '.reversa'), { recursive: true });
  writeFileSync(join(dir, '.reversa', 'version'), version);
  writeFileSync(join(dir, '.reversa', 'state.json'), JSON.stringify({ version, phase: 'escavacao', agents: ['reversa'] }));
}

// Instalação real (sem engines, para o update não copiar skills) na versão dada.
function installAt(t, version) {
  const dir = tempProject(t);
  const writer = new Writer(dir);
  writer.createReversaDir({
    project_name: 'bug08', user_name: 'tester', chat_language: 'pt-br', doc_language: 'Português',
    answer_mode: 'chat', output_folder: '_reversa_sdd', engines: [], agents: [],
  }, version);
  writer.saveCreatedFiles();
  saveManifest(dir, buildManifest(dir, writer.manifestPaths));
  return dir;
}

async function runUpdate(t, dir, fetchImpl) {
  const out = [];
  t.mock.method(globalThis, 'fetch', fetchImpl);
  t.mock.method(inquirer, 'prompt', async () => ({ confirm: true }));
  t.mock.method(console, 'log', (...args) => out.push(args.join(' ')));
  t.mock.method(process.stderr, 'write', () => true);
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    await update([]);
  } finally {
    process.chdir(cwd);
  }
  return out.join('\n');
}

test('uses the local package.json version', () => {
  assert.equal(getLocalPackageVersion(), PKG_VERSION);
});

test('writeUpdatedVersion records the package version in .reversa/version and state.json', (t) => {
  const dir = tempProject(t);
  writeInstalledVersion(dir, '1.0.0');

  writeUpdatedVersion(dir, { packageVersion: '1.3.5', allAgents: ['reversa', 'reversa-scout'] });

  assert.equal(readVersion(dir), '1.3.5');
  assert.deepEqual(readState(dir), { version: '1.3.5', phase: 'escavacao', agents: ['reversa', 'reversa-scout'] });
});

test('writeUpdatedVersion keeps the recorded version when the package version is unknown', (t) => {
  const dir = tempProject(t);
  writeInstalledVersion(dir, '1.0.0');

  writeUpdatedVersion(dir, { packageVersion: null, allAgents: ['reversa', 'reversa-scout'] });

  assert.equal(readVersion(dir), '1.0.0');
  assert.deepEqual(readState(dir), { version: '1.0.0', phase: 'escavacao', agents: ['reversa', 'reversa-scout'] });
});

test('update records the local package version when the registry is ahead of it', async (t) => {
  const dir = installAt(t, '1.0.0');

  const out = await runUpdate(t, dir, async () => ({ ok: true, json: async () => ({ version: '9.9.9' }) }));

  assert.equal(readVersion(dir), PKG_VERSION);
  assert.equal(readState(dir).version, PKG_VERSION);
  assert.match(out, /npx reversa@latest update/, 'warns that the running package is behind the registry');
});

test('update records the local package version when npm is offline', async (t) => {
  const dir = installAt(t, '1.0.0');

  await runUpdate(t, dir, async () => { throw new Error('offline'); });

  assert.equal(readVersion(dir), PKG_VERSION);
  assert.equal(readState(dir).version, PKG_VERSION);
});
