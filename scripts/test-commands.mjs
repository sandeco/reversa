#!/usr/bin/env node
// Testes dos comandos do CLI (install, update, uninstall, status, add-engine) de ponta
// a ponta, em projetos temporários, com as respostas dos prompts simuladas.
// Cada grupo roda num processo próprio, em paralelo; `test-commands.mjs <grupo>` roda um só.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync, readdirSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import inquirer from 'inquirer';
import install from '../lib/commands/install.js';
import update from '../lib/commands/update.js';
import uninstall from '../lib/commands/uninstall.js';
import status from '../lib/commands/status.js';
import addEngine from '../lib/commands/add-engine.js';
import { isInsideProject } from '../lib/utils/paths.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const base = mkdtempSync(join(tmpdir(), 'reversa-cmd-'));
const startDir = process.cwd();
const log = console.log;
let failures = 0;
let n = 0;

function check(label, ok, detail = '') {
  log(`  ${ok ? '✓' : '✗'} ${label}${ok || !detail ? '' : `: ${detail}`}`);
  if (!ok) failures++;
}

globalThis.fetch = async () => { throw new Error('sem rede no teste'); };

const defaults = {
  proceed: true, engines: ['codex'], project_name: 'Projeto', user_name: 'Ana', chat_language: 'pt-br',
  doc_language: 'Português', output_folder: '_reversa_sdd', git_strategy: 'commit', answer_mode: 'chat',
  strategy: 'skip', confirm: true, allow: false, confirmed: 'remove', removeOutput: false, selected: [],
};

// Roda um comando no projeto e devolve { code, out }
async function run(cmd, dir, answers = {}) {
  const all = { ...defaults, ...answers };
  const out = [];
  inquirer.prompt = async (questions) => Object.fromEntries([questions].flat().map(q => [q.name, all[q.name]]));
  const saved = [console.log, console.error, process.stderr.write];
  console.log = console.error = (...a) => out.push(a.join(' '));
  process.stderr.write = () => true;
  process.chdir(dir);
  process.exitCode = 0;
  try {
    await cmd([]);
    return { code: process.exitCode, out: out.join('\n') };
  } catch (err) {
    return { code: 1, out: `${out.join('\n')}\nEXCEÇÃO ${err.stack}`, threw: true };
  } finally {
    [console.log, console.error, process.stderr.write] = saved;
    process.chdir(startDir);
    process.exitCode = 0;
  }
}

const put = (dir, rel, text) => { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), text); };
const get = (dir, rel) => (existsSync(join(dir, rel)) ? readFileSync(join(dir, rel), 'utf8') : '');
const json = (dir, rel) => JSON.parse(get(dir, rel) || '{}');
const edit = (dir, rel, fn) => { const v = json(dir, rel); fn(v); writeFileSync(join(dir, rel), JSON.stringify(v, null, 2)); };
const newDir = () => { const d = join(base, `p${++n}`); mkdirSync(d); return d; };
const STATE = '.reversa/state.json';
const MANIFEST = '.reversa/_config/files-manifest.json';
const SKILL = '.agents/skills/reversa-scout/SKILL.md';
const HOOK = '.reversa/hooks/check-legacy-policy.mjs';
const outdate = (dir) => edit(dir, STATE, s => { s.version = '1.0.0'; });
// Troca o conteúdo e o hash: arquivo intacto de uma versão antiga do pacote
async function ageFile(dir, rel, text) {
  const { hashFile } = await import('../lib/installer/manifest.js');
  put(dir, rel, text);
  edit(dir, MANIFEST, m => { m[rel] = hashFile(join(dir, rel)); });
}

async function installed(answers) {
  const d = newDir();
  put(d, 'src/app.js', 'código do usuário');
  const r = await run(install, d, answers);
  if (r.threw) log(r.out);
  return d;
}

const groups = {
  'uninstall': async () => {
    log('Uninstall:');
    {
      const d = await installed();
      put(d, '.reversa/context/notas.md', 'pessoal');
      put(d, '.reversa/plan.md', 'plano editado');
      put(d, '.agents/skills/reversa-scout/meu.md', 'meu');
      edit(d, STATE, s => { s.created_files.push('src/app.js', 'src'); s.output_folder = 'src'; });
      const { hashFile } = await import('../lib/installer/manifest.js');
      edit(d, MANIFEST, m => { m['src/app.js'] = hashFile(join(d, 'src/app.js')); });
      const r = await run(uninstall, d, { removeOutput: true });
      check('código do projeto sobrevive a state.json e manifest adulterados', existsSync(join(d, 'src/app.js')), r.out);
      check('arquivo pessoal em .reversa/ é mantido', existsSync(join(d, '.reversa/context/notas.md')));
      check('arquivo modificado em .reversa/ é mantido', get(d, '.reversa/plan.md') === 'plano editado');
      check('arquivo pessoal dentro de skill é mantido', existsSync(join(d, '.agents/skills/reversa-scout/meu.md')));
      check('arquivos do Reversa saem', !existsSync(join(d, SKILL)) && !existsSync(join(d, HOOK)) && !existsSync(join(d, 'AGENTS.md')));
      check('projeto deixa de constar como instalado', !existsSync(join(d, STATE)) && !existsSync(join(d, MANIFEST)));
    }
    {
      const d = await installed({ output_folder: 'specs' });
      put(d, 'specs/a.md', 'x');
      const r = await run(uninstall, d, { removeOutput: true });
      check('sem alterações, .reversa/ some por inteiro', !existsSync(join(d, '.reversa')), r.out);
      check('pasta de specs registrada na config sai quando o usuário confirma', !existsSync(join(d, 'specs')));
    }
  },

  'corrompidos': async () => {
    log('Arquivos de controle corrompidos:');
    const d = await installed();
    put(d, SKILL, 'personalizado');
    for (const [file, content] of [[STATE, '{ "a": <<<<'], [STATE, '[]'], [STATE, '42'], [MANIFEST, '<<<<<<< {'], [MANIFEST, 'null']]) {
      const original = get(d, file);
      put(d, file, content);
      for (const [name, cmd] of Object.entries({ install, update, uninstall, status, addEngine })) {
        const r = await run(cmd, d);
        check(`${name} para com erro e não altera nada (${file.split('/').pop()}: ${content})`,
          r.code === 1 && !r.threw && r.out.includes('corrupted') && get(d, SKILL) === 'personalizado' && get(d, file) === content, r.out);
      }
      put(d, file, original);
    }
    {
      const d = await installed();
      put(d, SKILL, 'personalizado');
      rmSync(join(d, MANIFEST));
      outdate(d);
      const r = await run(update, d);
      check('manifest ausente: skill personalizada é mantida e avisada', get(d, SKILL) === 'personalizado' && r.out.includes(SKILL), r.out);
    }
    {
      const d = await installed();
      rmSync(join(d, SKILL));
      mkdirSync(join(d, SKILL));
      outdate(d);
      const r = await run(update, d);
      check('pasta no lugar de um arquivo não quebra o update', !r.threw && json(d, STATE).version === PKG, r.out);
    }
  },

  'links': async () => {
    log('Links para fora do projeto:');
    {
      const type = process.platform === 'win32' ? 'junction' : 'dir';
      const fora = newDir();
      const d = newDir();
      mkdirSync(join(d, '.agents'));
      symlinkSync(fora, join(d, '.agents/skills'), type);
      const r = await run(install, d);
      check('install para antes de gravar', r.code === 1 && readdirSync(fora).length === 0 && !existsSync(join(d, '.reversa')), r.out);

      const q = newDir();
      symlinkSync(join(base, 'ainda-nao-existe'), join(q, '.reversa'), type);
      const r2 = await run(install, q);
      check('link quebrado também barra', r2.code === 1 && !existsSync(join(base, 'ainda-nao-existe')), r2.out);

      const i = newDir();
      mkdirSync(join(i, '.agents'));
      mkdirSync(join(i, 'skills'));
      symlinkSync(join(i, 'skills'), join(i, '.agents/skills'), type);
      const r3 = await run(install, i);
      check('link interno ao projeto continua valendo', r3.code === 0 && existsSync(join(i, 'skills/reversa/SKILL.md')), r3.out);
      const u = await installed();
      const alvo = join(base, 'reversa-externa');
      renameSync(join(u, '.reversa'), alvo);
      symlinkSync(alvo, join(u, '.reversa'), type);
      const r4 = await run(uninstall, u);
      check('uninstall para antes de apagar', r4.code === 1 && existsSync(join(u, SKILL)) && existsSync(join(alvo, 'state.json')), r4.out);
      check('isInsideProject segue link quebrado', !isInsideProject(q, '.reversa/x'));
    }
  },

  'update': async () => {
    log('Update:');
    {
      const d = newDir();
      put(d, 'CLAUDE.md', 'minhas regras');
      put(d, 'AGENTS.md', 'regras do time');
      await run(install, d, { engines: ['claude-code'], strategy: 'skip' });
      await run(install, d, { engines: ['claude-code', 'codex'], strategy: 'skip' });
      outdate(d);
      const r = await run(update, d);
      check('arquivo pulado na instalação não é tocado', get(d, 'CLAUDE.md') === 'minhas regras' && get(d, 'AGENTS.md') === 'regras do time', r.out);
    }
    {
      const d = newDir();
      put(d, 'AGENTS.md', '# Reversa\n\n> Framework de Engenharia Reversa instalado neste projeto.\n');
      await run(install, d);
      outdate(d);
      await run(update, d);
      check('arquivo com conteúdo do Reversa ainda recebe a política', get(d, 'AGENTS.md').includes('reversa-config.json'));
    }
    {
      const d = await installed({ output_folder: 'specs' });
      const files = ['plan.md', 'config.toml', 'config.user.toml', 'setup.json', '_config/manifest.yaml'].map(f => `.reversa/${f}`);
      files.forEach(f => rmSync(join(d, f)));
      put(d, HOOK, 'hook do usuário');
      edit(d, MANIFEST, m => { delete m[HOOK]; });
      outdate(d);
      const r = await run(update, d);
      check('restaura o que faltava em .reversa/', files.every(f => existsSync(join(d, f))), r.out);
      check('config.toml restaurado usa os dados do projeto', get(d, '.reversa/config.toml').includes('folder = "specs"'));
      check('hook sem registro não é sobrescrito', get(d, HOOK) === 'hook do usuário' && r.out.includes(HOOK));
      check('versões gravadas', get(d, '.reversa/version') === PKG && json(d, '.reversa/setup.json')['reversa-version'] === PKG
        && get(d, '.reversa/_config/manifest.yaml').includes(`version: ${PKG}`));
    }
    {
      const d = await installed();
      rmSync(join(d, '.reversa/reversa-config.json'));
      edit(d, STATE, s => { s.output_folder = 'src'; });
      outdate(d);
      await run(update, d, { allow: false });
      check('pasta do state.json recusada não entra na política', json(d, '.reversa/reversa-config.json').outputFolder === undefined);
    }
  },

  'reinstalacao': async () => {
    log('Reinstalação:');
    {
      const d = await installed();
      await ageFile(d, SKILL, 'versão antiga');
      await ageFile(d, HOOK, 'hook antigo');
      await ageFile(d, 'AGENTS.md', 'entrada antiga');
      put(d, '.agents/skills/reversa-writer/SKILL.md', 'personalizado');
      const toml = get(d, '.reversa/config.toml').replace('granularity = "" ', 'granularity = "module" ').replace('doc_level = "completo"', 'doc_level = "essencial"');
      put(d, '.reversa/config.toml', toml);
      edit(d, '.reversa/reversa-config.json', c => { c.forwardFolder = 'fwd'; });
      outdate(d);
      const r = await run(install, d, { project_name: 'Novo "nome" $&', user_name: 'Bia', output_folder: 'specs' });
      const after = get(d, '.reversa/config.toml');
      check('skill, hook e arquivo de entrada intactos são atualizados',
        get(d, SKILL) !== 'versão antiga' && get(d, HOOK) !== 'hook antigo' && get(d, 'AGENTS.md').includes('reversa-config.json'), r.out);
      check('skill personalizada é mantida', get(d, '.agents/skills/reversa-writer/SKILL.md') === 'personalizado');
      check('versão atualizada', json(d, STATE).version === PKG && get(d, '.reversa/version') === PKG);
      check('config.toml recebe as novas respostas', after.includes('name = "Novo \\"nome\\" $&"') && after.includes('name = "Bia"') && after.includes('folder = "specs"'), after);
      check('decisões do usuário no config.toml sobrevivem', after.includes('granularity = "module"') && after.includes('doc_level = "essencial"'));
      check('nova pasta de specs entra na política', json(d, '.reversa/reversa-config.json').outputFolder === 'specs');
      check('pasta forward personalizada continua', json(d, '.reversa/reversa-config.json').forwardFolder === 'fwd' && get(d, 'AGENTS.md').includes('fwd'));
      const u = await run(uninstall, d);
      check('arquivo do usuário continua reconhecido depois da reinstalação',
        existsSync(join(d, '.reversa/config.toml')) && existsSync(join(d, '.agents/skills/reversa-writer/SKILL.md')), u.out);
    }
  },

  'add-engine': async () => {
    log('add-engine:');
    {
      const d = await installed();
      put(d, SKILL, 'editada');
      const r = await run(addEngine, d, { selected: ['gemini-cli'] });
      check('skill rastreada e editada não é listada como sem registro', get(d, SKILL) === 'editada' && !r.out.includes('no Reversa record'), r.out);
      const s = await run(status, d);
      check('status funciona num projeto são', s.code === 0 && s.out.includes(PKG) && s.out.includes('Projeto'), s.out);
      check('acrescenta a engine e mantém o manifest', r.code === 0 && existsSync(join(d, 'GEMINI.md')) && Boolean(json(d, MANIFEST)[SKILL]), r.out);
    }
  },

  'pacote': async () => {
    log('Pacote:');
    {
      const dir = join(ROOT, 'agents/impeccable/scripts');
      const sums = existsSync(join(dir, 'SHA256SUMS')) ? readFileSync(join(dir, 'SHA256SUMS'), 'utf8') : '';
      check('SHA256SUMS do motor do Impeccable presente', /^[0-9a-f]{64} {2}impeccable-linux-x64$/m.test(sums) && /windows-x64\.exe$/m.test(sums));
      check('launchers do Impeccable usam o hash fixado',
        ['impeccable', 'impeccable.cmd'].every(f => readFileSync(join(dir, f), 'utf8').includes('Reversa: hash fixado')));
      check('sync gravou a versão do motor fixado',
        JSON.parse(readFileSync(join(dir, '../reversa-bundle.json'), 'utf8')).engineVersion === readFileSync(join(dir, 'VERSION'), 'utf8').trim());
    }
  },
};

const only = process.argv[2];
if (only) {
  try {
    await groups[only]();
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
  process.exit(failures > 0 ? 1 : 0);
}

rmSync(base, { recursive: true, force: true });
const results = await Promise.all(Object.keys(groups).map(name => new Promise((done) => {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), name]);
  let out = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  child.on('close', code => done({ code, out }));
})));
results.forEach(r => log(r.out));

const failed = results.filter(r => r.code !== 0).length;
if (failed > 0) {
  log(`RESULTADO: ✗ ${failed} grupo(s) com falha`);
  process.exit(1);
}
log('RESULTADO: ✓ comandos ok');
