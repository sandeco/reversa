import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'reversa test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
import { copyFileSync, existsSync } from 'node:fs';

for (const script of ['prepare-roadmap.sh', 'verify-prerequisites.sh']) {
  test(script + ' reads only the top-level feature from valid JSON', t => {
    if (spawnSync('bash', ['--version']).error?.code === 'ENOENT') return t.skip('bash unavailable');
    const root = project(t);
    const dir = join(root, '.reversa/scripts/sh');
    mkdirSync(dir, { recursive: true });
    mkdirSync(join(root, 'current'));
    const active = join(root, '.reversa/active-requirements.json');
    copyFileSync(new URL('../templates/forward/scripts/sh/' + script, import.meta.url), join(dir, script));
    const args = script.startsWith('verify') ? ['--require', 'feature-dir'] : [];
    const run = () => spawnSync('bash', [script, '--json', ...args], { cwd: dir, encoding: 'utf8' });
    writeFileSync(active, '{"paused":[{"feature-dir":"old"}],"feature-dir":"current"}');
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(JSON.parse(result.stdout)['feature-dir'], /\/current$/);
    assert.ok(!existsSync(join(root, 'old')));
    writeFileSync(active, '{"feature-dir":"current"');
    assert.equal(run().status, 1);
  });
}
