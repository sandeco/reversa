import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('documentation level default is consistent and Tracer is gone', () => {
  const plan = readFileSync(new URL('../templates/plan.md', import.meta.url), 'utf8');
  assert.doesNotMatch(plan, /\*\*Tracer\*\*/);
  assert.match(readFileSync(new URL('../templates/state.json', import.meta.url), 'utf8'), /"doc_level": "completo"/);
  assert.match(readFileSync(new URL('../templates/config.toml', import.meta.url), 'utf8'), /^doc_level = "completo"$/m);
  assert.match(readFileSync(new URL('../agents/reversa/references/state-schema.md', import.meta.url), 'utf8'), /"doc_level": "completo"/);
  assert.match(readFileSync(new URL('../agents/reversa-scout/SKILL.md', import.meta.url), 'utf8'), /`doc_level` \(padrão: `completo`\)/);
});
