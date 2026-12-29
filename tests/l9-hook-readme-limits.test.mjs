import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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

test('the limits explain project discovery and physical paths', () => {
  const limits = limitsSection();
  assert.match(limits, /CLAUDE_PROJECT_DIR/);
  assert.match(limits, /`cwd`/);
  assert.match(limits, /raiz do projeto/);
  assert.match(limits, /link.*para fora.*bloqueia/);
});

test('the limits distinguish writable state from the policy and hooks', () => {
  const limits = limitsSection();
  assert.match(limits, /pode escrever em `\.reversa\/state\.json`/);
  assert.match(limits, /permissões.*reversa-config\.json/);
  assert.match(limits, /bloqueia escritas.*\.reversa\/hooks\//);
});

test('the limits distinguish denied payloads from failure to launch the hook', () => {
  const limits = limitsSection();
  assert.match(limits, /`deny`.*JSON de entrada inválido/);
  assert.match(limits, /não bloqueante/);
});
