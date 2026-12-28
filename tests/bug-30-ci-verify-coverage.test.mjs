import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const WORKFLOW = readFileSync(new URL('../.github/workflows/verify-invocation.yml', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n');

// Itens de `on.<event>.paths` no workflow.
function pathFilters(event) {
  const m = new RegExp(`^  ${event}:\\n    paths:\\n((?:      - .+\\n)+)`, 'm').exec(WORKFLOW);
  assert.ok(m, `no paths filter for ${event}`);
  return m[1].trim().split('\n').map(line => line.replace(/^\s*-\s*/, '').replace(/^'(.*)'$/, '$1'));
}

const runSteps = () => [...WORKFLOW.matchAll(/^\s*(?:-\s+)?run:\s*(.+?)\s*$/gm)].map(m => m[1]);

test('verify covers code-express and CI watches lib/templates', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts.verify, /test-code-express-compat\.mjs/);
  assert.match(WORKFLOW, /'lib\/\*\*'/);
  assert.match(WORKFLOW, /'templates\/\*\*'/);
  assert.match(WORKFLOW, /npm run verify/);
  const script = readFileSync(new URL('../scripts/test-code-express-compat.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(script, /CHUPA-CABRA/);
  assert.match(script, /REVERSA_CONTROL_FEATURE/);
});

test('CI runs on changes to bin/ and package.json for pushes and pull requests', () => {
  for (const event of ['push', 'pull_request']) {
    const paths = pathFilters(event);
    for (const expected of ['agents/**', 'bin/**', 'lib/**', 'templates/**', 'package.json', 'scripts/test-code-express-compat.mjs']) {
      assert.ok(paths.includes(expected), `${event} paths miss ${expected}: ${paths.join(', ')}`);
    }
  }
});

test('CI installs the npm dependencies before npm run verify', () => {
  const runs = runSteps();
  const install = runs.indexOf('npm ci');
  const verify = runs.indexOf('npm run verify');
  assert.notEqual(install, -1, `no "npm ci" step in: ${runs.join(' | ')}`);
  assert.notEqual(verify, -1, 'no "npm run verify" step');
  assert.ok(install < verify, 'npm ci must run before npm run verify');
});
