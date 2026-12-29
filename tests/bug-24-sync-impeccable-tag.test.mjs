import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

for (const args of [['--tag'], ['--tag', '4.7.0'], ['--tag', 'skill-v']]) {
  test(`rejects invalid args ${args.join(' ')}`, () => {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/sync-impeccable.mjs', import.meta.url)), ...args], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Uso inválido/);
  });
}
