#!/usr/bin/env node
// Sincroniza a cópia vendorizada do Impeccable (agents/impeccable/) com uma
// release do repositório upstream pbakaus/impeccable (Apache License 2.0).
//
// O Reversa entrega o Impeccable como o time de Front-end: a skill é copiada
// para agents/impeccable/ e o installer a replica como qualquer outra skill.
// Este script é o único caminho para atualizar essa cópia. Ele:
//
//   1. descobre a release mais recente (tag skill-vX.Y.Z) ou usa --tag <tag>;
//   2. se a tag e o commit forem os já vendorizados, sai sem tocar em nada;
//   3. clona a tag em uma pasta temporária (git, profundidade 1);
//   4. monta a cópia nova numa pasta de staging: .claude/skills/impeccable/ do
//      upstream, mais agents/ (marca do Codex: openai.yaml + subagentes .toml)
//      de .agents/skills/impeccable/, LICENSE e NOTICE.md da raiz do upstream,
//      e o reversa-bundle.json com a proveniência;
//   5. só depois disso troca agents/impeccable/ pela cópia nova (com backup,
//      restaurado se a troca falhar);
//   6. fixa os hashes do motor nativo: baixa os binários da release
//      engine-v<scripts/VERSION>, confere com o .sha256 de cada um, grava
//      scripts/SHA256SUMS e aplica nos dois launchers o patch que dá
//      precedência a esse arquivo sobre o .sha256 baixado na hora;
//   7. faz git add da pasta e restaura o bit de execução do launcher
//      (scripts/impeccable), que o Windows não preserva.
//
// Uso:
//   node scripts/sync-impeccable.mjs            # última release
//   node scripts/sync-impeccable.mjs --tag skill-v4.7.0
//   node scripts/sync-impeccable.mjs --check    # só compara versões, sai 0 se igual, 3 se há nova
//   node scripts/sync-impeccable.mjs --pin-only # só refaz o passo 6 na cópia atual
//
// Códigos de saída: 0 ok ou já atualizado, 1 erro (tag inexistente, rede,
// layout do upstream), 2 argumento inválido, 3 há versão nova (só com --check).
//
// Roda também no CI (.github/workflows/sync-impeccable.yml): quando o upstream
// publica release nova, a cópia é atualizada, o patch do Reversa é incrementado
// e um PR é aberto. Ao instalar/atualizar o Reversa, o usuário é avisado de que
// o Impeccable vem junto, sob Apache 2.0 (lib/installer/bundled.js).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEST = join(ROOT, 'agents', 'impeccable');
const BUNDLE_FILE = join(DEST, 'reversa-bundle.json');
const REPO = 'https://github.com/pbakaus/impeccable.git';
const TAG_PREFIX = 'skill-v';

const TAG_RE = /^skill-v\d+\.\d+\.\d+$/;
const MODIFICATIONS = 'upstream .claude/skills/impeccable copied verbatim, plus agents/ (Codex marker) from .agents/skills/impeccable, LICENSE and NOTICE.md. Modified by Reversa: scripts/impeccable and scripts/impeccable.cmd read the expected engine hash from the added scripts/SHA256SUMS (pinned at sync time) instead of the .sha256 downloaded with the binary.';

function usageError(msg) {
  console.error(`  ✗ ${msg}`);
  console.error('  Uso: node scripts/sync-impeccable.mjs [--check] [--tag skill-vX.Y.Z]');
  process.exit(2);
}

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const pinOnly = args.includes('--pin-only');
const tagIdx = args.indexOf('--tag');
const requestedTag = tagIdx >= 0 ? args[tagIdx + 1] : null;
if (tagIdx >= 0 && (!requestedTag || requestedTag.startsWith('--'))) usageError('--tag exige um valor');
if (requestedTag && !TAG_RE.test(requestedTag)) usageError(`tag inválida: "${requestedTag}" (formato esperado: skill-vX.Y.Z)`);
for (const a of args) {
  if (a !== '--check' && a !== '--pin-only' && a !== '--tag' && a !== requestedTag) usageError(`argumento desconhecido: ${a}`);
}
if (pinOnly && (checkOnly || requestedTag)) usageError('--pin-only não combina com --check nem --tag');

function git(cmdArgs, opts = {}) {
  return execFileSync('git', cmdArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opts }).trim();
}

function parseSemver(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  return m ? m.slice(1).map(Number) : null;
}

function compareSemver(a, b) {
  const pa = parseSemver(a), pb = parseSemver(b);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

function latestTag() {
  const out = git(['ls-remote', '--tags', '--refs', REPO, `${TAG_PREFIX}*`]);
  const versions = out.split('\n')
    .map(l => l.split('\t')[1]?.replace('refs/tags/', ''))
    .filter(t => t && parseSemver(t.slice(TAG_PREFIX.length)))
    .map(t => t.slice(TAG_PREFIX.length))
    .sort(compareSemver);
  if (versions.length === 0) throw new Error(`nenhuma tag ${TAG_PREFIX}* encontrada em ${REPO}`);
  return `${TAG_PREFIX}${versions[versions.length - 1]}`;
}

// Commit para onde a tag aponta (tag anotada: usa a linha ^{}), ou null se a tag não existe.
function tagCommit(t) {
  const lines = git(['ls-remote', '--tags', REPO, `refs/tags/${t}`, `refs/tags/${t}^{}`]).split('\n').filter(Boolean);
  const line = lines.find(l => l.endsWith('^{}')) ?? lines[0];
  return line ? line.split('\t')[0] : null;
}

function currentBundle() {
  if (!existsSync(BUNDLE_FILE)) return null;
  try { return JSON.parse(readFileSync(BUNDLE_FILE, 'utf8')); } catch { return null; }
}

// --- Hash fixado do motor nativo -------------------------------------------
// O launcher upstream baixa o binário e confere com o .sha256 vindo do mesmo
// servidor. O Reversa grava os hashes no pacote (scripts/SHA256SUMS) e o patch
// abaixo faz o launcher preferir esse arquivo. Os patches procuram uma linha
// exata do launcher; se o upstream mudá-la, o sync falha sem publicar nada.
const ENGINE_BASE = 'https://github.com/pbakaus/impeccable/releases/download';
const ENGINE_API = 'https://api.github.com/repos/pbakaus/impeccable/releases/tags';
const ENGINE_ASSET_RE = /^impeccable-(linux|darwin|windows)-(x64|arm64)(\.exe)?$/;
const PIN_MARK = 'Reversa: hash fixado';

const LAUNCHER_PATCHES = [
  {
    file: 'impeccable',
    anchor: `    [ "$sidecar_ok" = 1 ] && expected=$(cut -d' ' -f1 < "$tmp.sha256")`,
    insert: [
      `    # ${PIN_MARK} no pacote (modificação do Reversa, Apache 2.0 seção 4b):`,
      `    # com scripts/SHA256SUMS presente, o hash esperado vem dele, não do servidor.`,
      `    if [ -f "$dir/SHA256SUMS" ]; then`,
      `      expected=$(awk -v a="\${url##*/}" '$2 == a { print $1; exit }' "$dir/SHA256SUMS")`,
      `    fi`,
    ],
  },
  {
    file: 'impeccable.cmd',
    anchor: `for /f "tokens=1" %%h in ("%expected%") do set "expected=%%h"`,
    insert: [
      `rem ${PIN_MARK} no pacote (modificacao do Reversa, Apache 2.0 secao 4b):`,
      `rem com SHA256SUMS presente, o hash esperado vem dele, nao do servidor.`,
      `if not exist "%~dp0SHA256SUMS" goto reversa_pin_done`,
      `set "expected="`,
      `for /f "usebackq tokens=1,2" %%a in ("%~dp0SHA256SUMS") do if /I "%%b"=="%asset%" set "expected=%%a"`,
      `:reversa_pin_done`,
    ],
  },
];

function patchLaunchers(scriptsDir) {
  for (const { file, anchor, insert } of LAUNCHER_PATCHES) {
    const path = join(scriptsDir, file);
    const text = readFileSync(path, 'utf8');
    if (text.includes(PIN_MARK)) continue;
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text.split(eol);
    const hits = lines.filter(l => l === anchor).length;
    if (hits !== 1) {
      throw new Error(`launcher upstream mudou: âncora do patch não encontrada uma única vez em scripts/${file}. Ajuste LAUNCHER_PATCHES em scripts/sync-impeccable.mjs.`);
    }
    const i = lines.indexOf(anchor);
    lines.splice(i + 1, 0, ...insert);
    writeFileSync(path, lines.join(eol), 'utf8');
  }
}

async function fetchOk(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': 'reversa-sync', ...headers }, redirect: 'follow' });
  if (!res.ok) throw new Error(`download falhou (${res.status}): ${url}`);
  return res;
}

async function pinEngine(skillDir) {
  const scriptsDir = join(skillDir, 'scripts');
  const engine = readFileSync(join(scriptsDir, 'VERSION'), 'utf8').trim();
  if (!parseSemver(engine)) throw new Error(`scripts/VERSION inválido: "${engine}"`);
  const headers = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  const release = await (await fetchOk(`${ENGINE_API}/engine-v${engine}`, headers)).json();
  const assets = (release.assets ?? []).map(a => a.name).filter(n => ENGINE_ASSET_RE.test(n)).sort();
  if (assets.length === 0) throw new Error(`release engine-v${engine} sem binários`);
  const lines = [];
  for (const name of assets) {
    const url = `${ENGINE_BASE}/engine-v${engine}/${name}`;
    const hash = createHash('sha256');
    for await (const chunk of (await fetchOk(url)).body) hash.update(chunk);
    const actual = hash.digest('hex');
    const sidecar = (await (await fetchOk(`${url}.sha256`)).text()).trim().split(/\s+/)[0].toLowerCase();
    if (sidecar !== actual) throw new Error(`hash de ${name} não confere com ${name}.sha256 da release`);
    lines.push(`${actual}  ${name}`);
    console.log(`  ✓ ${name} ${actual.slice(0, 12)}...`);
  }
  writeFileSync(join(scriptsDir, 'SHA256SUMS'), lines.join('\n') + '\n', 'utf8');
  patchLaunchers(scriptsDir);
  return { engine, assets: assets.length };
}

if (pinOnly) {
  try {
    const { engine, assets } = await pinEngine(DEST);
    const bundle = currentBundle();
    if (bundle) {
      bundle.engineVersion = engine;
      bundle.modifications = MODIFICATIONS;
      writeFileSync(BUNDLE_FILE, JSON.stringify(bundle, null, 2) + '\n', 'utf8');
    }
    console.log(`  ✓ motor v${engine}: ${assets} hashes fixados em agents/impeccable/scripts/SHA256SUMS`);
    process.exit(0);
  } catch (err) {
    console.error(`  ✗ ${err.message}`);
    process.exit(1);
  }
}

const tag = requestedTag ?? latestTag();
const version = tag.slice(TAG_PREFIX.length);
const current = currentBundle();
const remoteCommit = tagCommit(tag);
if (!remoteCommit) {
  console.error(`  ✗ tag ${tag} não existe em ${REPO}`);
  process.exit(1);
}

console.log(`  Impeccable vendorizado: ${current ? 'v' + current.version : '(ausente)'}`);
console.log(`  Impeccable upstream:    v${version} (${tag})`);

if (checkOnly) {
  if (current && current.version === version) {
    console.log('  ✓ em dia');
    process.exit(0);
  }
  console.log('  → há versão nova para sincronizar');
  process.exit(3);
}

if (current && current.tag === tag && current.commit === remoteCommit) {
  console.log(`  ✓ já atualizado em v${version}, nada a fazer`);
  process.exit(0);
}

const tmp = mkdtempSync(join(tmpdir(), 'impeccable-sync-'));
const stage = join(tmp, 'stage');
const backup = join(ROOT, 'agents', '.impeccable-sync-backup');
try {
  console.log(`  Clonando ${tag}...`);
  git(['-c', 'core.autocrlf=false', 'clone', '--quiet', '--depth', '1', '--branch', tag, REPO, tmp]);

  const skillSrc = join(tmp, '.claude', 'skills', 'impeccable');
  const codexAgentsSrc = join(tmp, '.agents', 'skills', 'impeccable', 'agents');
  for (const p of [skillSrc, codexAgentsSrc, join(tmp, 'LICENSE'), join(tmp, 'NOTICE.md')]) {
    if (!existsSync(p)) throw new Error(`layout upstream mudou, caminho esperado ausente: ${p}`);
  }

  mkdirSync(stage, { recursive: true });
  cpSync(skillSrc, stage, { recursive: true });
  cpSync(codexAgentsSrc, join(stage, 'agents'), { recursive: true });
  cpSync(join(tmp, 'LICENSE'), join(stage, 'LICENSE'));
  cpSync(join(tmp, 'NOTICE.md'), join(stage, 'NOTICE.md'));
  console.log('  Fixando hashes do motor nativo...');
  const { engine } = await pinEngine(stage);

  const commit = git(['rev-parse', 'HEAD'], { cwd: tmp });
  const bundle = {
    name: 'impeccable',
    displayName: 'Impeccable',
    version,
    tag,
    commit,
    engineVersion: engine,
    author: 'Paul Bakaus',
    license: 'Apache-2.0',
    licenseFile: 'LICENSE',
    noticeFile: 'NOTICE.md',
    homepage: 'https://impeccable.style',
    repository: 'https://github.com/pbakaus/impeccable',
    syncedAt: new Date().toISOString(),
    syncedBy: 'scripts/sync-impeccable.mjs',
    modifications: MODIFICATIONS,
  };
  writeFileSync(join(stage, 'reversa-bundle.json'), JSON.stringify(bundle, null, 2) + '\n', 'utf8');

  // Cópia nova pronta: só agora troca agents/impeccable, com backup para desfazer.
  rmSync(backup, { recursive: true, force: true });
  if (existsSync(DEST)) renameSync(DEST, backup);
  try {
    cpSync(stage, DEST, { recursive: true });
  } catch (err) {
    rmSync(DEST, { recursive: true, force: true });
    if (existsSync(backup)) renameSync(backup, DEST);
    throw err;
  }
  rmSync(backup, { recursive: true, force: true });

  // Stage + bit de execução do launcher (perdido em checkouts/copias no Windows).
  git(['add', '-A', 'agents/impeccable'], { cwd: ROOT });
  git(['update-index', '--chmod=+x', 'agents/impeccable/scripts/impeccable'], { cwd: ROOT });

  const changed = git(['diff', '--cached', '--stat', '--', 'agents/impeccable'], { cwd: ROOT });
  if (changed) {
    console.log(`  ✓ agents/impeccable sincronizado para v${version} (staged)`);
  } else {
    console.log(`  ✓ agents/impeccable já estava em v${version}, nada mudou`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
