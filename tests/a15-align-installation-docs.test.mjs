import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('README describes installation of all agents and possible file changes', () => {
  const guide = read('README.md');
  assert.match(guide, /Install all bundled agents/);
  assert.doesNotMatch(guide, /pre-checked|Translators are opt-in|never modifies|never deletes|never overwrites|Ask which agents/i);
});

for (const locale of ['', '.es', '.pt']) {
  test('installation, home and team pages agree in ' + (locale || 'English'), () => {
    const teams = read('docs/agentes/index' + locale + '.md').split('| Team |')[1].split('\n\n')[0];
    const install = read('docs/instalacao' + locale + '.md');
    const home = read('docs/index' + locale + '.md');
    assert.equal(teams.match(/^\| \*\*/gm).length, 11);
    assert.match(teams, /Ideation Agents/);
    assert.match(teams, /Translators N8N/);
    assert.match(install, /11 Teams/);
    for (const page of [home, install]) assert.match(page, /`\.gitignore`/);
    assert.doesNotMatch(teams + install + home, /marcado por (padrão|defecto)|desmarcado|quais .*Teams|jamais modifica|nunca modifi|pre-checked|unchecked|never (modifies|touches)/i);
  });
}
