import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
for (const [shell, folder, ext, flag] of [['bash', 'sh', 'sh', '--'], ['pwsh', 'ps', 'ps1', '-']]) {
  test(shell + ' forward helpers use configured paths', t => {
    if (spawnSync(shell, ['--version']).error?.code === 'ENOENT') return t.skip(shell + ' unavailable');
    const root = fs.realpathSync.native(fixture(t));
    const dir = join(root, '.reversa');
    fs.cpSync(new URL('../templates/forward/scripts', import.meta.url), join(dir, 'scripts'), { recursive: true });
    fs.mkdirSync(join(root, 'my specs'));
    fs.mkdirSync(join(root, 'custom'));
    fs.writeFileSync(join(dir, 'setup.json'), JSON.stringify({
      paths: { 'sdd-dir': 'my specs', 'forward-dir': 'custom' },
    }));
    fs.writeFileSync(join(dir, 'active-requirements.json'), '{"feature-dir":"custom/feature"}');
    for (const name of ['verify-prerequisites', 'bind-to-extraction', 'prepare-roadmap']) {
      const script = join(dir, 'scripts', folder, name + '.' + ext);
      const args = [script, flag + 'json'];
      if (name === 'verify-prerequisites') args.push(flag + 'require', 'sdd');
      const result = JSON.parse(execFileSync(shell, args, { cwd: root }));
      assert.equal(fs.realpathSync.native(result['sdd-dir']), join(root, 'my specs'));
      if (name === 'verify-prerequisites') assert.equal(fs.realpathSync.native(result['forward-dir']), join(root, 'custom'));
    }
  });
}
