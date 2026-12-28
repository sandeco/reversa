#!/usr/bin/env node
// Smoke test do transporte de marcas pelo installer.
//
// Instala skills numa pasta temporária com o Writer.installSkill real
// (lib/installer/writer.js) e confirma que o eixo de invocação atravessa a
// cópia: numa skill user-invoked as DUAS marcas chegam ao destino — a flag
// disable-model-invocation no SKILL.md e o policy.allow_implicit_invocation no
// agents/openai.yaml —, numa skill model-invoked nenhuma delas aparece, e o
// launcher do impeccable mantém o bit de execução. É o que garante que a
// economia de contexto vale também na máquina do usuário, não só na fonte.
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Writer } from '../lib/installer/writer.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = 'reversa-scout'; // user-invoked representativo
const MODEL_SKILL = 'reversa'; // model-invoked representativo

const tmp = mkdtempSync(join(tmpdir(), 'reversa-transport-'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { console.error(`  ✗ ${msg}`); failures++; } else { console.log(`  ✓ ${msg}`); } };
const readInstalled = (skill, ...parts) => {
  const file = join(tmp, '.agents', 'skills', skill, ...parts);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
};

try {
  const writer = new Writer(tmp);
  await writer.installSkill(SKILL, '.agents/skills');

  const skill = readInstalled(SKILL, 'SKILL.md');
  check(/^disable-model-invocation:\s*true\s*$/m.test(skill),
    'flag disable-model-invocation atravessou para o SKILL.md instalado');

  const yaml = readInstalled(SKILL, 'agents', 'openai.yaml');
  check(/^\s*allow_implicit_invocation:\s*false\s*$/m.test(yaml),
    'policy.allow_implicit_invocation atravessou no agents/openai.yaml instalado');
  check(/display_name:/.test(yaml),
    'interface.display_name presente no openai.yaml instalado');

  await writer.installSkill(MODEL_SKILL, '.agents/skills');

  const modelSkill = readInstalled(MODEL_SKILL, 'SKILL.md');
  check(/^---\n[\s\S]*?\n---/.test(modelSkill.replace(/\r\n/g, '\n')) && !/^disable-model-invocation:\s*true\s*$/m.test(modelSkill),
    `skill model-invoked (${MODEL_SKILL}) instalada sem disable-model-invocation: true no SKILL.md`);

  const modelYaml = readInstalled(MODEL_SKILL, 'agents', 'openai.yaml');
  check(/display_name:/.test(modelYaml) && !/^\s*allow_implicit_invocation:\s*false\s*$/m.test(modelYaml),
    `skill model-invoked (${MODEL_SKILL}) instalada sem allow_implicit_invocation: false no openai.yaml`);

  check(existsSync(join(ROOT, 'agents', 'impeccable')), 'agents/impeccable presente no pacote');
  await writer.installSkill('impeccable', '.agents/skills');
  const launcher = join(tmp, '.agents', 'skills', 'impeccable', 'scripts', 'impeccable');
  check(existsSync(launcher), 'launcher scripts/impeccable instalado');
  check(process.platform === 'win32' || (existsSync(launcher) && (statSync(launcher).mode & 0o111) !== 0),
    'bit executável preservado no launcher de impeccable');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(failures ? `\nRESULTADO: ✗ ${failures} falha(s)` : '\nRESULTADO: ✓ transporte íntegro');
process.exit(failures ? 1 : 0);
