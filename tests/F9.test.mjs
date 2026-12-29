import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

for (const shell of ['/bin/bash', 'bash']) {
  test(shell + ' handles empty requirements and quoted project paths', { skip: process.platform === 'win32' }, t => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'forward-"\\-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const scripts = join(dir, '.reversa/scripts');
    mkdirSync(scripts, { recursive: true });
    mkdirSync(join(dir, '_reversa_sdd'));
    writeFileSync(join(dir, '.reversa/active-requirements.json'), '{"feature-dir":"feature"}');
    for (const name of ['verify-prerequisites', 'prepare-roadmap', 'bind-to-extraction']) {
      const script = join(scripts, name + '.sh');
      copyFileSync('templates/forward/scripts/sh/' + name + '.sh', script);
      const run = spawnSync(shell, [script, '--json'], { encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);
      const data = JSON.parse(run.stdout);
      assert.equal(data['sdd-dir'], join(dir, '_reversa_sdd'));
      if (name === 'verify-prerequisites') assert.deepEqual(data.missing, []);
    }
  });
}
