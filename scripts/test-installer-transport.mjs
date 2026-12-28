#!/usr/bin/env node
// Smoke test do transporte de marcas pelo installer.
//
// O installer (lib/installer/writer.js) instala cada skill com
// cpSync(src, dest, { recursive: true }). Este teste exercita esse mesmo
// mecanismo numa pasta temporária e confirma que as DUAS marcas do eixo de
// invocação sobrevivem à cópia — a flag disable-model-invocation no SKILL.md
// e o policy.allow_implicit_invocation no agents/openai.yaml. É o que garante
// que a economia de contexto vale também na máquina do usuário, não só na fonte.
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Writer } from '../lib/installer/writer.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL = 'reversa-scout'; // user-invoked representativo

const tmp = mkdtempSync(join(tmpdir(), 'reversa-transport-'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { console.error(`  ✗ ${msg}`); failures++; } else { console.log(`  ✓ ${msg}`); } };

try {
  const writer = new Writer(tmp);
  await writer.installSkill(SKILL, '.agents/skills');
  const dest = join(tmp, '.agents', 'skills', SKILL);

  const skill = readFileSync(join(dest, 'SKILL.md'), 'utf8');
  check(/^disable-model-invocation:\s*true\s*$/m.test(skill),
    'flag disable-model-invocation atravessou para o SKILL.md instalado');

  const yaml = readFileSync(join(dest, 'agents', 'openai.yaml'), 'utf8');
  check(/^\s*allow_implicit_invocation:\s*false\s*$/m.test(yaml),
    'policy.allow_implicit_invocation atravessou no agents/openai.yaml instalado');
  check(/display_name:/.test(yaml),
    'interface.display_name presente no openai.yaml instalado');

  const impeccableSrc = join(ROOT, 'agents', 'impeccable');
  if (existsSync(impeccableSrc)) {
    await writer.installSkill('impeccable', '.agents/skills');
    const launcher = join(tmp, '.agents', 'skills', 'impeccable', 'scripts', 'impeccable');
    if (existsSync(launcher)) {
      check(process.platform === 'win32' || (statSync(launcher).mode & 0o111) !== 0,
        'bit executável preservado no launcher de impeccable');
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(failures ? `\nRESULTADO: ✗ ${failures} falha(s)` : '\nRESULTADO: ✓ transporte íntegro');
process.exit(failures ? 1 : 0);
