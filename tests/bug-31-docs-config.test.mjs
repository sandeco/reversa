import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('docs document reversa-config and duplicate verifier is gone', () => {
  assert.match(readFileSync(new URL('../README.md', import.meta.url), 'utf8'), /Install all bundled agents/);
  for (const f of ['docs/configuracao.md','docs/configuracao.pt.md','docs/configuracao.es.md']) {
    const txt = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    assert.match(txt, /reversa-config\.json/);
    assert.match(txt, /allowLegacyEdits/);
  }
  assert.equal(existsSync(new URL('../evolucao/reducao-de-tokens/verify-invocation.py', import.meta.url)), false);
});

test('installation docs say every agent is installed, with no Team selection', () => {
  for (const [file, allAgents] of [
    ['docs/instalacao.md', /Installs all the agents bundled with the package/],
    ['docs/instalacao.pt.md', /Instala todos os agentes que vêm no pacote/],
    ['docs/instalacao.es.md', /Instala todos los agentes incluidos en el paquete/],
  ]) {
    const txt = read(file);
    assert.match(txt, allAgents, file);
    assert.doesNotMatch(txt, /\*\*Teams\*\*/, `${file} still describes a Team selection`);
    assert.doesNotMatch(txt, /pre-checked|já vêm marcados|vienen marcados|unchecked by default|desmarcado por/, file);
  }
});

test('CLI docs cover export-diagrams and every team of the install summary', () => {
  for (const file of ['docs/cli.md', 'docs/cli.pt.md', 'docs/cli.es.md']) {
    const txt = read(file);
    assert.match(txt, /^### `export-diagrams`$/m, `${file} has no export-diagrams section`);
    assert.match(txt, /npx reversa export-diagrams \[--format=svg\|png\] \[--output=<[^>]+>\]/, file);
    assert.match(txt, /@mermaid-js\/mermaid-cli/, file);
    const teams = /\((Discovery, [^)]*)\)\.$/m.exec(txt);
    assert.ok(teams, `${file}: team list not found`);
    for (const team of ['Discovery', 'Migration', 'Code Forward', 'Ideation', 'New Project', 'Documentation', 'Bug', 'Code Quality', 'Translators', 'Pricing', 'Front-end']) {
      assert.ok(teams[1].includes(team), `${file}: team list misses ${team}`);
    }
  }
});
