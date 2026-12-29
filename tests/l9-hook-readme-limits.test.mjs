import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// L9: the hook README promised "enforcement duro" without saying what the
// hook does not cover. It must state the limits that follow from the hook's
// own code: which tools it judges, where the root comes from, that .reversa/
// (state.json and the hook itself) stays writable, and that only an explicit
// deny blocks.

const README = readFileSync(new URL('../templates/hooks/README.md', import.meta.url), 'utf8');
const HOOK = readFileSync(new URL('../templates/hooks/check-legacy-policy.mjs', import.meta.url), 'utf8');

function limitsSection() {
  const match = /^### Limites\n([\s\S]*?)(?=^### )/m.exec(README);
  assert.ok(match, 'README must have a "### Limites" section before the next ### heading');
  return match[1];
}

function judgedTools() {
  const match = /if \(!\[([^\]]+)\]\.includes\(toolName\)\)/.exec(HOOK);
  assert.ok(match, 'could not find the list of tools the hook judges');
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

test('the README matcher lists exactly the tools the hook judges', () => {
  const matcher = /"matcher":\s*"([^"]+)"/.exec(README);
  assert.ok(matcher, 'README must show the PreToolUse matcher');
  assert.deepEqual(matcher[1].split('|').sort(), judgedTools().sort());
});

test('the limits name every judged tool and say that Bash is not covered', () => {
  const limits = limitsSection();
  for (const tool of judgedTools()) assert.match(limits, new RegExp(`\`${tool}\``), `limits should name ${tool}`);
  assert.match(limits, /`Bash`/);
});

// The next two limits exist while the hook takes the root from the payload cwd
// and keeps .reversa/ writable. When a fix removes one of them, the matching
// README item must go too; until then the README has to state it.
test('the limits explain that the root is the session cwd', (t) => {
  if (!/payload\.cwd/.test(HOOK)) return t.skip('the hook no longer takes the root from payload.cwd');
  const limits = limitsSection();
  assert.match(limits, /`cwd`/);
  assert.match(limits, /raiz do projeto/);
});

test('the limits say that state.json and the hook itself stay writable', (t) => {
  const readsState = /'state\.json'/.test(HOOK);
  const guardsHookDir = /\.reversa\/hooks/.test(HOOK);
  if (!readsState && guardsHookDir) return t.skip('the hook no longer trusts agent-writable files');
  const limits = limitsSection();
  if (readsState) assert.match(limits, /\.reversa\/state\.json/);
  if (!guardsHookDir) assert.match(limits, /\.reversa\/hooks\/check-legacy-policy\.mjs/);
});

test('the limits say that a hook failure does not block the tool', () => {
  const limits = limitsSection();
  assert.match(limits, /`deny`/);
  assert.match(limits, /não bloqueante/);
});
