import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, '.reversa'));
  return cwd;
}
import { readFileSync } from 'node:fs';

for (const online of [false, true]) {
  test('reject older package before updating, online=' + online, t => {
    const cwd = project(t);
    const state = JSON.stringify({ version: '99.0.0', engines: ['claude-code'] });
    const path = join(cwd, '.reversa/state.json');
    writeFileSync(path, state);
    writeFileSync(join(cwd, '.reversa/version'), '99.0.0');
    const moduleUrl = new URL('../lib/commands/update.js', import.meta.url);
    const script = `
      globalThis.fetch = async () => {
        console.error("unexpected registry request");
        if (!${online}) throw Error('offline');
        return { ok: true, json: async () => ({ version: '100.0.0' }) };
      };
      await (await import(${JSON.stringify(moduleUrl)})).default([]);
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd, encoding: 'utf8' });
    assert.doesNotMatch(result.stderr, /unexpected registry request/);
    assert.match(result.stderr, /npx reversa@latest update/);
    assert.equal(result.status, 1);
    assert.equal(readFileSync(path, 'utf8'), state);
    assert.equal(readFileSync(join(cwd, '.reversa/version'), 'utf8'), '99.0.0');
    assert.ok(!existsSync(join(cwd, '.claude')));
  });
}
