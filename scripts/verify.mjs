#!/usr/bin/env node
// Roda todas as verificações do repositório (npm run verify). Acha o Python
// pelo nome disponível em cada SO: python3 (macOS/Linux), python ou py -3 (Windows).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const env = { ...process.env, PYTHONIOENCODING: 'utf-8' };

function findPython() {
  for (const [cmd, ...pre] of [['python3'], ['python'], ['py', '-3']]) {
    const r = spawnSync(cmd, [...pre, '--version'], { encoding: 'utf8' });
    if (r.status === 0 && /Python 3/.test(r.stdout + r.stderr)) return [cmd, pre];
  }
  return null;
}

const python = findPython();
if (!python) {
  console.error('verify: Python 3 não encontrado (tentei python3, python e py -3).');
  process.exit(1);
}

const steps = [
  [python[0], [...python[1], 'scripts/verify-invocation.py']],
  [process.execPath, ['scripts/test-installer-transport.mjs']],
  [process.execPath, ['scripts/test-code-express-compat.mjs']],
  [process.execPath, ['scripts/test-policy-hook.mjs']],
  [process.execPath, ['scripts/test-lib-regression.mjs']],
  [process.execPath, ['scripts/test-commands.mjs']],
];

for (const [cmd, args] of steps) {
  console.log(`\n> ${args[args.length - 1]}`);
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', env });
  if (r.status !== 0) {
    console.error(`\nverify: falhou em ${args[args.length - 1]} (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}
console.log('\nverify: tudo ok');
