import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('docs document reversa-config and duplicate verifier is gone', () => {
  assert.match(readFileSync(new URL('../README.md', import.meta.url), 'utf8'), /Install all bundled agents/);
  for (const f of ['docs/configuracao.md','docs/configuracao.pt.md','docs/configuracao.es.md']) {
    const txt = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    assert.match(txt, /reversa-config\.json/);
    assert.match(txt, /allowLegacyEdits/);
  }
  assert.equal(existsSync(new URL('../evolucao/reducao-de-tokens/verify-invocation.py', import.meta.url)), false);
});
