#!/usr/bin/env node
// Testes de regressão do instalador: roda o Writer de verdade num projeto
// temporário limpo e confere install, update (refreshSkill), uninstall,
// manifest e renderização de config. Não usa prompts interativos.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Writer } from '../lib/installer/writer.js';
import { ENGINES } from '../lib/installer/detector.js';
import { listAllAgents } from '../lib/installer/prompts.js';
import { buildManifest, saveManifest, loadManifest, fileStatus } from '../lib/installer/manifest.js';
import { planUninstall, executeUninstall } from '../lib/commands/uninstall.js';
import { extractMermaidBlocks } from '../lib/commands/export-diagrams.js';
import { isSafeFolderName, isInsideProject } from '../lib/utils/paths.js';

let failures = 0;
function check(label, ok, detail = '') {
  if (ok) console.log(`  ✓ ${label}`);
  else { console.log(`  ✗ ${label}${detail ? `: ${detail}` : ''}`); failures++; }
}

const base = mkdtempSync(join(tmpdir(), 'reversa-lib-'));
const claude = ENGINES.find(e => e.id === 'claude-code');
const copilot = ENGINES.find(e => e.id === 'github-copilot');
const agents = listAllAgents();

const answers = {
  project_name: 'Proj "aspas" $& \\ fim',
  user_name: 'Ana',
  chat_language: 'pt-br',
  doc_language: 'Português',
  answer_mode: 'chat',
  output_folder: 'specs',
  engines: ['claude-code', 'github-copilot'],
  agents,
};

async function install(root) {
  const w = new Writer(root);
  for (const a of agents) {
    await w.installSkill(a, claude.skillsDir);
    await w.installSkill(a, claude.universalSkillsDir);
  }
  await w.installEntryFile(claude, { outputFolder: answers.output_folder });
  await w.installEntryFile(copilot, { outputFolder: answers.output_folder });
  w.createReversaDir(answers, '9.9.9');
  w.saveCreatedFiles();
  saveManifest(root, buildManifest(root, w.manifestPaths));
  return w;
}

console.log('Instalação:');
const root = join(base, 'proj');
mkdirSync(root);
await install(root);
const manifest = loadManifest(root);
const rawManifest = JSON.parse(readFileSync(join(root, '.reversa', '_config', 'files-manifest.json'), 'utf8'));
check('C-02 manifest só com chaves em /', Object.keys(rawManifest).every(k => !k.includes('\\')));
check('C-02 entry file do Copilot está no manifest com /', Boolean(manifest['.github/copilot-instructions.md']));
check('C-03 templates do time Docs instalados em .reversa/documentation',
  existsSync(join(root, '.reversa', 'documentation', 'scripts', 'extract_modules.py'))
  && existsSync(join(root, '.reversa', 'documentation', 'viewer.html')));
const toml = readFileSync(join(root, '.reversa', 'config.toml'), 'utf8');
check('R1-09 config.toml escapa aspas e barra invertida', toml.includes('name = "Proj \\"aspas\\" $& \\\\ fim"'));
let setup;
try { setup = JSON.parse(readFileSync(join(root, '.reversa', 'setup.json'), 'utf8')); } catch { setup = null; }
check('R1-09 setup.json continua JSON válido com aspas no nome', setup?.['project-name'] === answers.project_name);
check('setup.json usa a pasta de specs escolhida', setup?.paths?.['sdd-dir'] === 'specs');
const plan = readFileSync(join(root, '.reversa', 'plan.md'), 'utf8');
check('plan.md recebe o nome literal ($& não é expandido)', plan.includes(answers.project_name));
const cfg = JSON.parse(readFileSync(join(root, '.reversa', 'reversa-config.json'), 'utf8'));
check('pasta de specs personalizada registrada na config da política', cfg.outputFolder === 'specs' && cfg.allowLegacyEdits === false);

console.log('\nInstalação interrompida (C-04):');
{
  const r = join(base, 'interrompida');
  mkdirSync(r);
  await new Writer(r).installSkill('reversa-scout', claude.skillsDir); // cópia sem registro
  const w2 = new Writer(r);
  await w2.installSkill('reversa-scout', claude.skillsDir);
  check('skill já copiada é rastreada na retomada', w2.createdFiles.includes('.claude/skills/reversa-scout'));
  // Cópia parcial: um arquivo do pacote faltando e um arquivo do usuário na pasta
  const skillDir = join(r, claude.skillsDir, 'reversa-scout');
  const victim = join('references', readdirSync(join(skillDir, 'references'))[0]);
  writeFileSync(join(skillDir, 'meu.md'), 'do usuário');
  rmSync(join(skillDir, victim));
  const w3 = new Writer(r);
  await w3.installSkill('reversa-scout', claude.skillsDir);
  check('arquivo do usuário não é adotado pelo manifest', !w3.manifestPaths.includes('.claude/skills/reversa-scout/meu.md'));
  check('C-04 arquivo do pacote que faltava é restaurado', existsSync(join(skillDir, victim)));
  await w2.installSkill('../fora', claude.skillsDir);
  check('R1-05 ID de agente com ../ é recusado', !existsSync(join(base, 'fora')) && !existsSync(join(r, '.claude', 'fora')));
}

console.log('\nUpdate por arquivo (C-01 e preservação):');
{
  const skills = join(root, claude.skillsDir);
  const writerSkill = join(skills, 'reversa-writer', 'SKILL.md');
  writeFileSync(writerSkill, readFileSync(writerSkill, 'utf8') + '\nEdição do usuário\n');
  const orchestrator = join(skills, 'reversa', 'SKILL.md');
  rmSync(orchestrator);
  writeFileSync(join(skills, 'reversa', 'minhas-notas.md'), 'arquivo do usuário');
  const stale = '.claude/skills/reversa/arquivo-antigo.md';
  writeFileSync(join(root, stale), 'saiu do pacote');
  const m = { ...loadManifest(root), [stale]: buildManifest(root, [stale])[stale] };

  const modified = [], intact = [];
  for (const [rel, hash] of Object.entries(m)) {
    const s = fileStatus(root, rel, hash);
    if (s === 'modified') modified.push(rel);
    else if (s === 'intact') intact.push(rel);
  }
  // Arquivo do usuário com o mesmo nome de um arquivo do pacote, fora do manifest
  const collide = '.claude/skills/reversa-writer/agents/openai.yaml';
  const collideAbs = join(root, collide);
  const hadCollide = existsSync(collideAbs);
  const untrackedM = Object.fromEntries(Object.entries(m).filter(([k]) => k !== collide));
  if (hadCollide) writeFileSync(collideAbs, 'conteúdo do usuário');
  const w = new Writer(root);
  for (const a of ['reversa', 'reversa-writer']) {
    w.refreshSkill(a, claude.skillsDir, { modifiedSet: new Set(modified), intactSet: new Set(intact), trackedSet: new Set(Object.keys(untrackedM)) });
  }
  check('fixture de colisão existe', hadCollide);
  if (hadCollide) check('arquivo não rastreado com nome do pacote não é sobrescrito', readFileSync(collideAbs, 'utf8') === 'conteúdo do usuário');
  check('orquestrador reversa é restaurado mesmo com reversa-writer modificado', existsSync(orchestrator));
  check('arquivo modificado pelo usuário é preservado', readFileSync(writerSkill, 'utf8').includes('Edição do usuário'));
  check('arquivo não rastreado dentro da skill é preservado', existsSync(join(skills, 'reversa', 'minhas-notas.md')));
  check('arquivo rastreado e intacto que saiu do pacote é removido', !existsSync(join(root, stale)));
}

console.log('\nPastas na config da política:');
{
  const r = join(base, 'cfg');
  mkdirSync(join(r, '.reversa'), { recursive: true });
  writeFileSync(join(r, '.reversa', 'reversa-config.json'), JSON.stringify({ version: 1, allowLegacyEdits: false, allowedPaths: [] }));
  const w = new Writer(r);
  const pending = w.pendingConfigFolders({ outputFolder: 'src' });
  const cfgNow = JSON.parse(readFileSync(join(r, '.reversa', 'reversa-config.json'), 'utf8'));
  check('pasta vinda do state.json só é proposta, não gravada', pending.outputFolder === 'src' && cfgNow.outputFolder === undefined);
  w.writeConfigFolders({ outputFolder: 'specs' });
  w.writeConfigFolders({ outputFolder: '_reversa_sdd' });
  const cfgAfter = JSON.parse(readFileSync(join(r, '.reversa', 'reversa-config.json'), 'utf8'));
  check('reinstalação com a pasta padrão remove a pasta antiga da config', cfgAfter.outputFolder === undefined && cfgAfter.allowLegacyEdits === false);

  // Instalação anterior à política: sem config, a pasta é proposta e a aceita entra na config nova
  const r2 = join(base, 'cfg-ausente');
  mkdirSync(join(r2, '.reversa'), { recursive: true });
  const w2 = new Writer(r2);
  const pending2 = w2.pendingConfigFolders({ outputFolder: 'specs', forwardFolder: '_reversa_forward' });
  check('sem config, a pasta personalizada é proposta', pending2.outputFolder === 'specs' && pending2.forwardFolder === undefined);
  w2.ensureReversaConfig(pending2);
  const cfg2 = JSON.parse(readFileSync(join(r2, '.reversa', 'reversa-config.json'), 'utf8'));
  check('pasta aceita entra na config criada', cfg2.outputFolder === 'specs' && cfg2.allowLegacyEdits === false);
}

console.log('\nUpdate entrega os scripts forward corrigidos:');
{
  const r = join(base, 'fwd');
  mkdirSync(r);
  await install(r);
  const rel = '.reversa/scripts/sh/prepare-roadmap.sh';
  const abs = join(r, rel);
  const tpl = readFileSync(fileURLToPath(new URL('../templates/forward/scripts/sh/prepare-roadmap.sh', import.meta.url)), 'utf8');
  writeFileSync(abs, '# versão antiga 1.3.6\n');
  // hash novo = arquivo intacto, como numa instalação 1.3.6
  const m = { ...loadManifest(r), ...buildManifest(r, [rel]) };
  const modified = Object.entries(m).filter(([k, h]) => fileStatus(r, k, h) === 'modified').map(([k]) => k);
  new Writer(r).refreshForwardAssets(new Set(modified));
  check('script forward intacto é substituído pela versão do pacote', readFileSync(abs, 'utf8') === tpl);
  writeFileSync(abs, '# editado pelo usuário\n');
  const modified2 = Object.entries(m).filter(([k, h]) => fileStatus(r, k, h) === 'modified').map(([k]) => k);
  new Writer(r).refreshForwardAssets(new Set(modified2));
  check('script forward modificado pelo usuário é preservado', readFileSync(abs, 'utf8') === '# editado pelo usuário\n');
}

console.log('\n.gitignore (C-06):');
{
  const w = new Writer(root);
  w.updateGitignore('specs');
  w.updateGitignore('novas-specs');
  const gi = readFileSync(join(root, '.gitignore'), 'utf8');
  check('pasta nova é acrescentada mesmo com o marcador existente', gi.includes('specs/') && gi.includes('novas-specs/'));
}

console.log('\nUninstall:');
{
  const r = join(base, 'u');
  mkdirSync(r);
  await install(r);
  const vizinho = join(base, 'vizinho');
  mkdirSync(vizinho);
  writeFileSync(join(vizinho, 'importante.txt'), 'não apagar');
  const statePath = join(r, '.reversa', 'state.json');
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  state.created_files.push('../vizinho', '..\\vizinho');
  state.output_folder = '.';
  const userFile = join(r, claude.skillsDir, 'reversa-scout', 'meu.md');
  writeFileSync(userFile, 'do usuário');
  const m = loadManifest(r);
  const p = planUninstall(r, state, m);
  check('R1-03 caminhos com ../ são rejeitados', p.rejected.includes('../vizinho') && p.rejected.includes('..\\vizinho'));
  check('R1-03 output_folder "." não é tratado como pasta de specs', !p.outputValid);
  const entry = 'CLAUDE.md';
  writeFileSync(join(r, entry), readFileSync(join(r, entry), 'utf8') + '\neditado durante o prompt\n');
  const res = executeUninstall(r, p, m);
  check('R1-03 pasta vizinha intacta', existsSync(join(vizinho, 'importante.txt')));
  check('arquivo do usuário dentro da skill preservado', existsSync(userFile));
  check('C-09 arquivo editado depois do plano é preservado', existsSync(join(r, entry)) && res.keptLate.includes(entry));
  check('skills do Reversa removidas', !existsSync(join(r, claude.skillsDir, 'reversa-writer')));
  check('pasta de skill com arquivo do usuário continua', existsSync(join(r, claude.skillsDir, 'reversa-scout')));
  check('raiz do projeto continua', existsSync(r) && readdirSync(r).length > 0);
}

console.log('\nUtilitários:');
check('C-07 bloco Mermaid com CRLF é encontrado', extractMermaidBlocks('```mermaid\r\ngraph TD; A-->B\r\n```').length === 1);
check('isSafeFolderName recusa ".", "..", absoluto e drive',
  ['.', '..', '../x', '/abs', 'C:/x', 'a/../b', ''].every(v => !isSafeFolderName(v)) && isSafeFolderName('_reversa_sdd') && isSafeFolderName('docs/specs'));
check('isInsideProject recusa a raiz e o vizinho', !isInsideProject(root, '.') && !isInsideProject(root, '../x') && isInsideProject(root, 'a/b'));

rmSync(base, { recursive: true, force: true });

if (failures > 0) {
  console.log(`\nRESULTADO: ✗ ${failures} falha(s)`);
  process.exit(1);
}
console.log('\nRESULTADO: ✓ instalador ok');
