import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('installation guides agree on team availability and file changes', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const guide = read('README.md');
  const teams = read('docs/agentes/index.pt.md').split('As tabelas abaixo')[0];
  const install = read('docs/instalacao.pt.md');
  assert.match(guide, /Install all bundled agents/);
  assert.doesNotMatch(guide, /pre-checked|Translators are opt-in|never modifies|never deletes|never overwrites|Ask which agents/i);
  assert.equal(teams.match(/^\| \*\*/gm).length, 11);
  assert.doesNotMatch(teams + install, /marcado por padrão|desmarcado|quais .*Teams|jamais modifica|nunca modifique/i);
});
