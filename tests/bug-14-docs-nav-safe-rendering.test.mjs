import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('renderNav builds anchors with DOM APIs instead of innerHTML', () => {
  const src = readFileSync(new URL('../templates/documentation/assets/js/nav.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /nav\.innerHTML\s*=/);
  assert.match(src, /document\.createElement\(["']a["']\)/);
  assert.match(src, /textContent/);
});
