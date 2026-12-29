// Regressão do resíduo da issue #26: o update gravava a versão anunciada pelo
// registry em vez da versão do pacote local que copiou os arquivos. Com o npx em
// cache (pacote local mais velho que o registry), o update seguinte dizia
// "already on the latest version" e os agentes novos nunca chegavam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import inquirer from 'inquirer';
import update from '../lib/commands/update.js';
import { buildManifest, loadManifest, saveManifest } from '../lib/installer/manifest.js';

const PKG_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const VERSION_FILES = ['.reversa/config.toml', '.reversa/_config/manifest.yaml', '.reversa/setup.json'];

// Instalação antiga (sem engines, para o update não copiar skills) com os três
// arquivos que carregam a versão registrados no manifesto.
function oldInstall(t, version) {
  const root = mkdtempSync(join(tmpdir(), 'reversa-issue26-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.reversa', '_config'), { recursive: true });
  writeFileSync(join(root, '.reversa', 'state.json'), JSON.stringify({ version, engines: [], agents: ['reversa'] }));
  writeFileSync(join(root, '.reversa', 'version'), version);
  writeFileSync(join(root, VERSION_FILES[0]), `[project]\nversion = "${version}"\n[user]\nname = "test"\n`);
  writeFileSync(join(root, VERSION_FILES[1]), `installation:\n  version: ${version}\n  installDate: old\n`);
  writeFileSync(join(root, VERSION_FILES[2]), `{"reversa-version":"${version}","custom":true}`);
  saveManifest(root, buildManifest(root, VERSION_FILES));
  return root;
}

async function runUpdate(t, root, fetchImpl) {
  const out = [];
  const fetchMock = t.mock.method(globalThis, 'fetch', fetchImpl);
  const promptMock = t.mock.method(inquirer, 'prompt', async () => ({ confirm: true }));
  const logMock = t.mock.method(console, 'log', (...args) => out.push(args.join(' ')));
  const stderrMock = t.mock.method(process.stderr, 'write', () => true);
  const cwd = process.cwd();
  process.chdir(root);
  try {
    await update([]);
  } finally {
    process.chdir(cwd);
    for (const m of [fetchMock, promptMock, logMock, stderrMock]) m.mock.restore();
  }
  return out.join('\n');
}

const registryAt = (version) => async () => ({ ok: true, json: async () => ({ version }) });
const read = (root, rel) => readFileSync(join(root, rel), 'utf8');

test('stale npx cache: update records the running package version, not the registry one', async (t) => {
  const root = oldInstall(t, '1.0.0');

  const out = await runUpdate(t, root, registryAt('9.9.9'));

  assert.equal(read(root, '.reversa/version'), PKG_VERSION);
  assert.equal(JSON.parse(read(root, '.reversa/state.json')).version, PKG_VERSION);
  assert.match(out, /npx reversa@latest update/, 'warns that the running package is behind the registry');
});

test('stale npx cache: the next update is not locked out by a registry version', async (t) => {
  const root = oldInstall(t, '1.0.0');
  await runUpdate(t, root, registryAt('9.9.9'));

  const out = await runUpdate(t, root, registryAt('9.9.9'));

  assert.doesNotMatch(out, /already on the latest version/);
  assert.match(out, /Installed version:.*v/);
  assert.equal(read(root, '.reversa/version'), PKG_VERSION);
});

test('update keeps the version markers coherent and their manifest hashes current', async (t) => {
  const root = oldInstall(t, '1.0.0');

  await runUpdate(t, root, registryAt('9.9.9'));

  assert.ok(read(root, VERSION_FILES[0]).includes(`version = "${PKG_VERSION}"\n[user]`));
  assert.ok(read(root, VERSION_FILES[1]).includes(`  version: ${PKG_VERSION}\n  installDate: old`));
  assert.deepEqual(JSON.parse(read(root, VERSION_FILES[2])), { 'reversa-version': PKG_VERSION, custom: true });
  const manifest = loadManifest(root);
  for (const [rel, hash] of Object.entries(buildManifest(root, VERSION_FILES))) {
    assert.equal(manifest[rel], hash, `${rel} stays intact for the next update/uninstall`);
  }
});

test('update leaves a version marker edited by the user untouched', async (t) => {
  const root = oldInstall(t, '1.0.0');
  const edited = '[project]\nversion = "1.0.0"\n[user]\nname = "edited by the user"\n';
  writeFileSync(join(root, VERSION_FILES[0]), edited);

  await runUpdate(t, root, registryAt('9.9.9'));

  assert.equal(read(root, VERSION_FILES[0]), edited);
  assert.equal(read(root, '.reversa/version'), PKG_VERSION);
});

test('offline update records the running package version', async (t) => {
  const root = oldInstall(t, '1.0.0');

  await runUpdate(t, root, async () => { throw new Error('offline'); });

  assert.equal(read(root, '.reversa/version'), PKG_VERSION);
  assert.equal(JSON.parse(read(root, '.reversa/state.json')).version, PKG_VERSION);
  assert.ok(read(root, VERSION_FILES[1]).includes(`  version: ${PKG_VERSION}\n`));
});

// Um pacote local mais velho que a instalação seria um downgrade: o update tem
// de recusar antes de consultar o registry e sem tocar em nada. Roda num
// processo à parte porque o comando define process.exitCode = 1.
for (const online of [false, true]) {
  test(`update refuses a package older than the installed version (online=${online})`, (t) => {
    const root = mkdtempSync(join(tmpdir(), 'reversa-issue26-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, '.reversa'));
    const state = JSON.stringify({ version: '99.0.0', engines: ['claude-code'] });
    writeFileSync(join(root, '.reversa', 'state.json'), state);
    writeFileSync(join(root, '.reversa', 'version'), '99.0.0');
    const moduleUrl = new URL('../lib/commands/update.js', import.meta.url);
    const script = `
      globalThis.fetch = async () => {
        console.error('unexpected registry request');
        if (!${online}) throw new Error('offline');
        return { ok: true, json: async () => ({ version: '100.0.0' }) };
      };
      await (await import(${JSON.stringify(moduleUrl.href)})).default([]);
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: root, encoding: 'utf8', input: '\n', timeout: 30000,
    });

    assert.doesNotMatch(result.stderr, /unexpected registry request/);
    assert.match(result.stderr, /npx reversa@latest update/);
    assert.equal(result.status, 1);
    assert.equal(read(root, '.reversa/state.json'), state);
    assert.equal(read(root, '.reversa/version'), '99.0.0');
    assert.ok(!existsSync(join(root, '.claude')));
  });
}
