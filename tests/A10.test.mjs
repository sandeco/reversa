import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

for (const failures of [2, 1, 0]) {
  test('export status with ' + failures + ' failed diagrams', t => {
    const cwd = mkdtempSync(join(tmpdir(), 'diagrams-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const src = join(cwd, 'node_modules/@mermaid-js/mermaid-cli/src');
    mkdirSync(src, { recursive: true });
    mkdirSync(join(cwd, '.reversa'));
    writeFileSync(join(cwd, '.reversa/state.json'), '{}');
    mkdirSync(join(cwd, '_reversa_sdd'));
    writeFileSync(join(cwd, '_reversa_sdd/test.md'), '```mermaid\nA\n```\n'.repeat(2));
    writeFileSync(join(src, 'cli.js'), `
      const output = process.argv[process.argv.indexOf('-o') + 1];
      if (Number(output.match(/-(\\d+)\\.svg$/)[1]) <= ${failures}) process.exit(9);
      require('node:fs').writeFileSync(output, '<svg/>');
    `);
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/reversa.js', import.meta.url)), 'export-diagrams'], { cwd, encoding: 'utf8' });
    assert.ok(run.stdout.includes((2 - failures) + ' exported'), run.stderr);
    assert.equal(run.status, failures ? 1 : 0);
  });
}
