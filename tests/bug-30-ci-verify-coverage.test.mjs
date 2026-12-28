import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('verify covers code-express and CI watches lib/templates', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts.verify, /test-code-express-compat\.mjs/);
  const wf = readFileSync(new URL('../.github/workflows/verify-invocation.yml', import.meta.url), 'utf8');
  assert.match(wf, /'lib\/\*\*'/);
  assert.match(wf, /'templates\/\*\*'/);
  assert.match(wf, /npm run verify/);
  const script = readFileSync(new URL('../scripts/test-code-express-compat.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(script, /CHUPA-CABRA/);
  assert.match(script, /REVERSA_CONTROL_FEATURE/);
});
