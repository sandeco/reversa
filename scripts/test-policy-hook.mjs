#!/usr/bin/env node
// Testes de regressão do hook templates/hooks/check-legacy-policy.mjs.
// Cada caso monta um projeto temporário, manda um payload PreToolUse pelo
// stdin e confere a decisão (permitido = sem saída; bloqueado = deny).
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const HOOK = join(ROOT, 'templates', 'hooks', 'check-legacy-policy.mjs');
const base = mkdtempSync(join(tmpdir(), 'reversa-hook-'));
// Mesma detecção do hook: o volume distingue maiúsculas?
const CASE_INSENSITIVE = existsSync(base.toUpperCase()) && existsSync(base.toLowerCase());
// O hook libera a pasta temporária do sistema; o "temp" do hook aponta para
// outra pasta para que o projeto de teste não fique dentro dela
const fakeTmp = join(base, 'fake-tmp');
mkdirSync(fakeTmp);
let failures = 0;
let n = 0;

function project(config, state) {
  const dir = join(base, `p${++n}`);
  mkdirSync(join(dir, '.reversa'), { recursive: true });
  mkdirSync(join(dir, 'src'), { recursive: true });
  if (config !== undefined) {
    writeFileSync(join(dir, '.reversa', 'reversa-config.json'), typeof config === 'string' ? config : JSON.stringify(config));
  }
  if (state) writeFileSync(join(dir, '.reversa', 'state.json'), JSON.stringify(state));
  return dir;
}

const fakeHome = join(base, 'home');
mkdirSync(join(fakeHome, '.claude'), { recursive: true });

function run(dir, { tool = 'Write', file, cwd = dir, raw } = {}) {
  const input = raw ?? JSON.stringify({ tool_name: tool, tool_input: { file_path: file, command: 'true' }, cwd });
  const env = { ...process.env, TEMP: fakeTmp, TMP: fakeTmp, TMPDIR: fakeTmp, HOME: fakeHome, USERPROFILE: fakeHome };
  delete env.CLAUDE_PROJECT_DIR;
  const r = spawnSync(process.execPath, [HOOK], { input, env, encoding: 'utf8' });
  if (r.status !== 0) return `exit ${r.status}: ${r.stderr.trim()}`;
  return r.stdout.includes('"deny"') ? 'deny' : 'allow';
}

function expect(label, got, want) {
  if (got === want) {
    console.log(`  ✓ ${label}`);
  } else {
    console.log(`  ✗ ${label}: esperado ${want}, veio ${got}`);
    failures++;
  }
}

const closed = { version: 1, allowLegacyEdits: false, allowedPaths: [] };
const open = { version: 1, allowLegacyEdits: true, allowedPaths: [] };

console.log('Hook da política de edição do legado:');

let p = project(closed);
expect('legado bloqueado com allowLegacyEdits=false', run(p, { file: 'src/a.js' }), 'deny');
expect('pasta do Reversa liberada', run(p, { file: '.reversa/plan.md' }), 'allow');
expect('pasta _reversa_n8n liberada', run(p, { file: '_reversa_n8n/x.md' }), 'allow');
expect('escrita fora da raiz bloqueada', run(p, { file: join(base, 'vizinho', 'x.txt') }), 'deny');
expect('pasta temporária liberada', run(p, { file: join(fakeTmp, 'x.txt') }), 'allow');
expect('o próprio hook é protegido', run(p, { file: '.reversa/hooks/check-legacy-policy.mjs' }), 'deny');
expect('config protegida', run(p, { file: '.reversa/reversa-config.json' }), 'deny');
if (CASE_INSENSITIVE) {
  expect('config protegida com outra caixa', run(p, { file: '.reversa/REVERSA-CONFIG.json' }), 'deny');
}
expect('payload ilegível bloqueia', run(p, { raw: 'not json' }), 'deny');
for (const [label, payload] of [
  ['null', null], ['lista', []], ['texto', 'x'],
  ['sem tool_name', { tool_input: { file_path: 'src/a.js' }, cwd: p }],
  ['sem tool_input', { tool_name: 'Write', cwd: p }],
  ['sem file_path', { tool_name: 'Edit', tool_input: {}, cwd: p }],
  ['file_path não texto', { tool_name: 'Edit', tool_input: { file_path: 5 }, cwd: p }],
  ['cwd não texto', { tool_name: 'Write', tool_input: { file_path: 'src/a.js' }, cwd: 5 }],
]) expect(`payload malformado bloqueia (${label})`, run(p, { raw: JSON.stringify(payload) }), 'deny');
expect('settings.json global do Claude é protegido', run(p, { file: join(fakeHome, '.claude', 'settings.json') }), 'deny');
expect('settings.local.json global do Claude é protegido', run(p, { file: join(fakeHome, '.claude', 'settings.local.json') }), 'deny');
expect('o resto de ~/.claude continua liberado', run(p, { file: join(fakeHome, '.claude', 'projects', 'nota.md') }), 'allow');
expect('ferramenta que não edita arquivo passa', run(p, { tool: 'Read', file: 'src/a.js' }), 'allow');
expect('sessão em subpasta não escapa da política', run(p, { file: join(p, 'legacy.js'), cwd: join(p, 'src') }), 'deny');

p = project(closed, { output_folder: 'src' });
expect('output_folder do state.json não amplia a liberação', run(p, { file: 'src/a.js' }), 'deny');

p = project({ ...closed, outputFolder: 'specs' });
expect('outputFolder da config é liberado', run(p, { file: 'specs/x.md' }), 'allow');

p = project({ ...closed, outputFolder: ' ./specs/ ' });
expect('outputFolder "./specs/" vale como specs', run(p, { file: 'specs/x.md' }), 'allow');
expect('outputFolder "./specs/" não libera o legado', run(p, { file: 'src/a.js' }), 'deny');

p = project({ ...closed, outputFolder: '..' });
expect('outputFolder inválido na config é ignorado', run(p, { file: 'src/a.js' }), 'deny');

p = project(open);
expect('.claude/settings.json protegido mesmo com liberação irrestrita', run(p, { file: '.claude/settings.json' }), 'deny');
expect('liberação irrestrita permite o legado', run(p, { file: 'src/a.js' }), 'allow');

p = project({ version: 1, allowLegacyEdits: true, allowedPaths: 'src/**' });
expect('allowedPaths com tipo inválido bloqueia', run(p, { file: 'src/a.js' }), 'deny');

p = project({ version: 1, allowLegacyEdits: true, allowedPaths: ['src/**/*.js'] });
expect('src/**/*.js casa src/a.js', run(p, { file: 'src/a.js' }), 'allow');
expect('src/**/*.js casa src/x/a.js', run(p, { file: 'src/x/a.js' }), 'allow');
expect('src/**/*.js não casa lib/a.js', run(p, { file: 'lib/a.js' }), 'deny');

p = project('﻿' + JSON.stringify(open));
expect('config com BOM é aceita', run(p, { file: 'src/a.js' }), 'allow');

p = project('{ inválido');
expect('config inválida bloqueia', run(p, { file: 'src/a.js' }), 'deny');

p = project(undefined);
expect('config ausente bloqueia', run(p, { file: 'src/a.js' }), 'deny');

// Link dentro de pasta liberada apontando para o legado
p = project(closed);
let linked = false;
try {
  mkdirSync(join(p, '_reversa_sdd'));
  symlinkSync(join(p, 'src'), join(p, '_reversa_sdd', 'atalho'), process.platform === 'win32' ? 'junction' : 'dir');
  linked = true;
} catch { /* sem permissão para criar link nesta máquina */ }
if (linked) {
  expect('link dentro de pasta liberada não escapa para o legado', run(p, { file: '_reversa_sdd/atalho/a.js' }), 'deny');
} else {
  console.log('  · link simbólico: pulado (sem permissão para criar link)');
}

// Link quebrado em pasta liberada: gravar nele criaria o arquivo no destino
p = project(closed);
try {
  mkdirSync(join(p, '_reversa_sdd'));
  symlinkSync(join(p, 'src', 'novo'), join(p, '_reversa_sdd', 'quebrado'), process.platform === 'win32' ? 'junction' : 'dir');
  expect('link quebrado para o legado bloqueia', run(p, { file: '_reversa_sdd/quebrado/a.js' }), 'deny');
} catch { console.log('  · link quebrado: pulado (sem permissão para criar link)'); }

// Config que é link para outro arquivo dentro de .reversa
p = project(undefined);
let fileLinked = false;
try {
  writeFileSync(join(p, '.reversa', 'policy.json'), JSON.stringify(closed));
  symlinkSync(join(p, '.reversa', 'policy.json'), join(p, '.reversa', 'reversa-config.json'), 'file');
  fileLinked = true;
} catch { /* sem permissão para criar link de arquivo */ }
if (fileLinked) {
  expect('destino físico da config também é protegido', run(p, { file: '.reversa/policy.json' }), 'deny');
} else {
  console.log('  · link de arquivo da config: pulado (sem permissão para criar link)');
}

rmSync(base, { recursive: true, force: true });

if (failures > 0) {
  console.log(`\nRESULTADO: ✗ ${failures} falha(s)`);
  process.exit(1);
}
console.log('\nRESULTADO: ✓ hook ok');
