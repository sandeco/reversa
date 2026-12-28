import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('documentation level default is consistent and Tracer is gone', () => {
  const plan = readFileSync(new URL('../templates/plan.md', import.meta.url), 'utf8');
  assert.doesNotMatch(plan, /\*\*Tracer\*\*/);
  assert.match(readFileSync(new URL('../templates/state.json', import.meta.url), 'utf8'), /"doc_level": "completo"/);
  assert.match(readFileSync(new URL('../templates/config.toml', import.meta.url), 'utf8'), /^doc_level = "completo"$/m);
  assert.match(readFileSync(new URL('../agents/reversa/references/state-schema.md', import.meta.url), 'utf8'), /"doc_level": "completo"/);
  assert.match(readFileSync(new URL('../agents/reversa-scout/SKILL.md', import.meta.url), 'utf8'), /`doc_level` \(padrão: `completo`\)/);
});

test('the doc_level menu of the main flow defaults to Completo', () => {
  const skill = read('agents/reversa/SKILL.md');
  assert.match(skill, /^> ○ \*\*1\. Essencial\*\*$/m);
  assert.match(skill, /^> ◉ \*\*2\. Completo\*\* ← padrão$/m);
  assert.match(skill, /pressione Enter para confirmar \*\*Completo\*\*/);
  assert.match(skill, /assuma `completo` como valor/);
  assert.doesNotMatch(skill, /Essencial\*\* ← padrão|confirmar \*\*Essencial\*\*|assuma `essencial`/);
});

test('autonomous mode defaults to Completo and does not take the installed default as an answer', () => {
  const skill = read('agents/reversa-autonomous/SKILL.md');
  const start = skill.indexOf('### 2. Nível de documentação');
  assert.notEqual(start, -1);
  const section = skill.slice(start, skill.indexOf('\n### ', start + 1));
  assert.match(section, /\*\*Completo\*\* \(padrão\)/);
  assert.match(section, /Resposta vazia assume `completo`/);
  assert.doesNotMatch(section, /\*\*Essencial\*\* \(padrão\)|assume `essencial`/);
  // templates/state.json já nasce com doc_level "completo": "preenchido" não
  // pode ser o critério para pular a pergunta.
  assert.doesNotMatch(section, /Se `doc_level` já estiver preenchido no `state.json`, pule/);
  assert.match(section, /`reconhecimento` já constar em `completed`/);
});

test('configuration docs mark completo as the default doc_level', () => {
  for (const [file, marker] of [
    ['docs/configuracao.md', '**(default)**'],
    ['docs/configuracao.pt.md', '**(padrão)**'],
    ['docs/configuracao.es.md', '**(por defecto)**'],
  ]) {
    const rows = read(file).split('\n').filter(l => /^\| `(essencial|completo|detalhado)` \|/.test(l));
    assert.equal(rows.length, 3, `${file}: doc_level table not found`);
    const defaults = rows.filter(l => l.includes(marker)).map(l => /^\| `(\w+)`/.exec(l)[1]);
    assert.deepEqual(defaults, ['completo'], file);
  }
});

test('every agent that states the doc_level default says completo', () => {
  const stated = [];
  for (const agent of readdirSync(new URL('../agents/', import.meta.url))) {
    const rel = `agents/${agent}/SKILL.md`;
    if (!existsSync(new URL(`../${rel}`, import.meta.url))) continue;
    for (const m of read(rel).matchAll(/`doc_level` \(padrão:? `(\w+)`\)/g)) stated.push([agent, m[1]]);
  }
  // scout, archaeologist, detective, architect, writer e extract-soul
  assert.ok(stated.length >= 6, `expected the analysis agents to state the default, got ${stated.length}`);
  assert.deepEqual(stated.filter(([, level]) => level !== 'completo'), []);
});
