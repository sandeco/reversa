import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyOrangeTheme } from '../lib/installer/orange-prompts.js';

test('yoctocolors-cjs is declared as an explicit dependency', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.dependencies['yoctocolors-cjs'], 'missing dependency');
});

test('applyOrangeTheme works with the declared dependency', () => {
  assert.doesNotThrow(() => applyOrangeTheme());
});
