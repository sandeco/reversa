import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { tempProject } from './temp-project.mjs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import inquirer from 'inquirer';
import install from '../lib/commands/install.js';
import { Writer } from '../lib/installer/writer.js';

const PKG_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// Seção [specs] como o Reversa a grava depois que o usuário escolhe a organização
// das specs (agents/reversa/references/step-03-specs-organization.md).
const DECIDED_SPECS = [
  '[specs]',
  'layout = "feature-folder"',
  'granularity = "custom"',
  'custom_folders = ["billing", "auth"]',
  'scout_suggestion = "module"',
  'decided_at = "2026-12-01T10:00:00Z"',
  '',
].join('\n');

// Roda o comando `reversa install` real no diretório dado, respondendo cada
// prompt do inquirer pelo nome da pergunta. Devolve as linhas impressas.
async function runInstall(projectRoot, answersByName) {
  const prompt = mock.method(inquirer, 'prompt', async (questions) => {
    const list = Array.isArray(questions) ? questions : [questions];
    return Object.fromEntries(list.map((q) => {
      assert.ok(q.name in answersByName, `unexpected prompt: ${q.name}`);
      return [q.name, answersByName[q.name]];
    }));
  });
  const log = mock.method(console, 'log', () => {});
  const spinner = mock.method(process.stderr, 'write', () => true);
  const cwd = process.cwd();
  process.chdir(projectRoot);
  try {
    await install([]);
    return log.mock.calls.map(call => call.arguments.join(' '));
  } finally {
    process.chdir(cwd);
    prompt.mock.restore();
    log.mock.restore();
    spinner.mock.restore();
  }
}

function pythonTomllibAvailable() {
  const r = spawnSync('python3', ['-I', '-c', 'import tomllib'], { encoding: 'utf8' });
  return !r.error && r.status === 0;
}

function parseToml(path) {
  const r = spawnSync('python3', ['-I', '-c',
    'import json, sys, tomllib; print(json.dumps(tomllib.load(open(sys.argv[1], "rb"))))', path,
  ], { encoding: 'utf8' });
  assert.equal(r.status, 0, `config.toml is not valid TOML:\n${r.stderr}`);
  return JSON.parse(r.stdout);
}

test('reinstall keeps the decided [specs] and a custom forward_folder while updating version, config and state', async (t) => {
  const dir = tempProject('reversa-bug18-');
  const reversa = (...p) => join(dir, '.reversa', ...p);

  await runInstall(dir, {
    engines: ['claude-code'],
    project_name: 'projeto-antigo',
    user_name: 'Ana',
    chat_language: 'pt-br',
    doc_language: 'Português',
    output_folder: '_reversa_sdd',
    git_strategy: 'commit',
    answer_mode: 'chat',
  });

  // Projeto em uso, instalado por uma versão anterior: [specs] decidido,
  // doc_level escolhido, forward_folder customizado e progresso no state.json.
  const configPath = reversa('config.toml');
  const baseline = sha256(readFileSync(configPath));
  const config = readFileSync(configPath, 'utf8')
    .replace(/^version = ".*"$/m, 'version = "1.3.0"')
    .replace('doc_level = "completo"', 'doc_level = "essencial"')
    .replace(/^\[specs\][\s\S]*$/m, DECIDED_SPECS);
  writeFileSync(configPath, config);
  writeFileSync(reversa('version'), '1.3.0');
  const manifestYamlPath = reversa('_config', 'manifest.yaml');
  const manifestYaml = readFileSync(manifestYamlPath, 'utf8').replace(/version: .*/, 'version: 1.3.0');
  writeFileSync(manifestYamlPath, manifestYaml.replace('installation:', 'installation:\n  owner: Ana') + 'team: discovery\n');
  const installDate = /installDate: (\S+)/.exec(manifestYaml)[1];
  const before = JSON.parse(readFileSync(reversa('state.json'), 'utf8'));
  writeFileSync(reversa('state.json'), JSON.stringify({
    ...before,
    version: '1.3.0',
    doc_level: 'essencial',
    forward_folder: 'meu_forward',
    phase: 'escavacao',
    completed: ['reconhecimento'],
    checkpoints: { reconhecimento: '2026-12-01T11:00:00Z' },
  }, null, 2));

  // Reinstalação: novas respostas; forward_folder não é perguntado pelo CLI.
  await runInstall(dir, {
    proceed: true,
    engines: ['claude-code', 'cursor'],
    project_name: 'novo "proj" \\ x',
    user_name: 'Bia',
    chat_language: 'en',
    doc_language: 'English',
    output_folder: 'specs',
    git_strategy: 'gitignore',
    answer_mode: 'file',
    strategy: 'skip', // CLAUDE.md já existe
  });

  // config.toml: [specs] e doc_level intactos, chaves do instalador atualizadas
  const hashes = JSON.parse(readFileSync(reversa('_config', 'files-manifest.json'), 'utf8'));
  assert.equal(hashes['.reversa/config.toml'] ?? hashes['.reversa\\config.toml'], baseline,
    'preserved specs must still count as modified for uninstall');
  const configAfter = readFileSync(configPath, 'utf8');
  assert.equal(configAfter.slice(configAfter.search(/^\[specs\]$/m)), DECIDED_SPECS);
  assert.match(configAfter, /^doc_level = "essencial"$/m);
  assert.match(configAfter, new RegExp(`^version = "${PKG_VERSION.replace(/\./g, '\\.')}"$`, 'm'));
  assert.match(configAfter, /^name = "novo \\"proj\\" \\\\ x"$/m);
  assert.match(configAfter, /^name = "Bia"$/m);
  assert.match(configAfter, /^doc_language = "English"$/m);
  assert.match(configAfter, /^folder = "specs"$/m);
  assert.match(configAfter, /^answer_mode = "file"$/m);

  await t.test('parse config with tomllib', { skip: !pythonTomllibAvailable() && 'requires Python 3.11+' }, () => {
    const toml = parseToml(configPath);
    assert.equal(toml.project.name, 'novo "proj" \\ x');
    assert.equal(toml.project.version, PKG_VERSION);
    assert.deepEqual(toml.user, { name: 'Bia', chat_language: 'en', doc_language: 'English' });
    assert.deepEqual(toml.engines.installed, ['claude-code', 'cursor']);
    assert.deepEqual(toml.analysis, { answer_mode: 'file', doc_level: 'essencial' });
    assert.deepEqual(toml.specs, {
      layout: 'feature-folder',
      granularity: 'custom',
      custom_folders: ['billing', 'auth'],
      scout_suggestion: 'module',
      decided_at: '2026-12-01T10:00:00Z',
    });
  });

  // version e manifest.yaml atualizados (data da instalação original mantida)
  assert.equal(readFileSync(reversa('version'), 'utf8'), PKG_VERSION);
  const manifestAfter = readFileSync(manifestYamlPath, 'utf8');
  assert.match(manifestAfter, new RegExp(`^  version: ${PKG_VERSION.replace(/\./g, '\\.')}$`, 'm'));
  assert.match(manifestAfter, new RegExp(`^  installDate: ${installDate}$`, 'm'));
  assert.match(manifestAfter, /^  - cursor$/m);
  assert.match(manifestAfter, /^  owner: Ana$/m);
  assert.match(manifestAfter, /^team: discovery$/m);

  // state.json: campos perguntados atualizados, demais preservados
  const state = JSON.parse(readFileSync(reversa('state.json'), 'utf8'));
  assert.equal(state.version, PKG_VERSION);
  assert.equal(state.project, 'novo "proj" \\ x');
  assert.equal(state.user_name, 'Bia');
  assert.equal(state.chat_language, 'en');
  assert.equal(state.doc_language, 'English');
  assert.equal(state.answer_mode, 'file');
  assert.equal(state.output_folder, 'specs');
  assert.deepEqual(state.engines, ['claude-code', 'cursor']);
  assert.equal(state.forward_folder, 'meu_forward');
  assert.equal(state.doc_level, 'essencial');
  assert.equal(state.phase, 'escavacao');
  assert.deepEqual(state.completed, ['reconhecimento']);
  assert.deepEqual(state.checkpoints, { reconhecimento: '2026-12-01T11:00:00Z' });
  assert.ok(state.created_files.includes('.reversa/config.toml'));

  // A pasta forward preservada também chega ao entry file novo
  const cursorRules = readFileSync(join(dir, '.cursorrules'), 'utf8');
  assert.ok(cursorRules.includes('`meu_forward/`'), 'policy block should list the preserved forward folder');
  assert.ok(!cursorRules.includes('`_reversa_forward/`'));
});

test('reinstall replaces the skills left by the previous version and keeps the ones the user modified', async () => {
  const dir = tempProject('reversa-bug18-skills-');
  const answers = {
    engines: ['claude-code'],
    project_name: 'p',
    user_name: 'Ana',
    chat_language: 'pt-br',
    doc_language: 'Português',
    output_folder: '_reversa_sdd',
    git_strategy: 'commit',
    answer_mode: 'chat',
  };
  await runInstall(dir, answers);

  // Skill gravada por uma versão anterior: conteúdo antigo, intacto no manifesto.
  const manifestPath = join(dir, '.reversa', '_config', 'files-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const oldSkill = '.claude/skills/reversa/SKILL.md';
  writeFileSync(join(dir, oldSkill), 'versão anterior\n');
  manifest[oldSkill] = sha256('versão anterior\n');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  // Skill editada pelo usuário: difere do hash registrado no manifesto.
  const customSkill = '.agents/skills/reversa-scout/SKILL.md';
  const customHash = manifest[customSkill];
  assert.ok(customHash, `${customSkill} should be in the manifest`);
  writeFileSync(join(dir, customSkill), 'customizado\n');

  const logs = await runInstall(dir, { ...answers, proceed: true, strategy: 'skip' });

  const packagedHash = sha256(readFileSync(new URL('../agents/reversa/SKILL.md', import.meta.url), 'utf8'));
  assert.equal(sha256(readFileSync(join(dir, oldSkill), 'utf8')), packagedHash, 'an unmodified skill must be replaced by the package version');
  assert.equal(readFileSync(join(dir, customSkill), 'utf8'), 'customizado\n', 'a skill modified by the user must be kept');
  const after = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(after[oldSkill], packagedHash);
  assert.equal(after[customSkill], customHash, 'the kept skill must stay "modified" for update/uninstall');
  assert.ok(logs.some(line => line.includes('.agents/skills/reversa-scout/')), 'the kept skill folder must be reported');
  assert.equal(JSON.parse(readFileSync(join(dir, '.reversa', 'state.json'), 'utf8')).version, PKG_VERSION);
});

test('Writer reinstall never drops state/config values whose answer is undefined', () => {
  const dir = tempProject('reversa-bug18-writer-');
  const answers = {
    project_name: 'p', user_name: 'u', chat_language: 'pt-br', doc_language: 'Português',
    answer_mode: 'chat', output_folder: '_reversa_sdd', engines: ['claude-code'], agents: ['reversa'],
  };
  new Writer(dir).createReversaDir(answers, '1.3.0');
  const statePath = join(dir, '.reversa', 'state.json');
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  writeFileSync(statePath, JSON.stringify({ ...state, forward_folder: 'meu_forward', phase: 'geracao', specs_choice: 'module' }, null, 2));

  new Writer(dir).createReversaDir(
    { ...answers, user_name: 'outro', doc_language: undefined, forward_folder: undefined },
    '1.3.6',
    { reinstall: true },
  );

  const after = JSON.parse(readFileSync(statePath, 'utf8'));
  assert.equal(after.version, '1.3.6');
  assert.equal(after.user_name, 'outro');
  assert.equal(after.forward_folder, 'meu_forward');
  assert.equal(after.doc_language, 'Português');
  assert.equal(after.phase, 'geracao');
  assert.equal(after.specs_choice, 'module');
  const config = readFileSync(join(dir, '.reversa', 'config.toml'), 'utf8');
  assert.match(config, /^name = "outro"$/m);
  assert.match(config, /^doc_language = "Português"$/m);
});

test('setTomlValue changes only the target value, keeping comments, other sections and CRLF', async () => {
  const { setTomlValue } = await import('../lib/installer/reinstall.js');
  assert.equal(typeof setTomlValue, 'function');

  const src = [
    '# cabeçalho do usuário',
    '[project]',
    'name = "old" # comentário mantido',
    '',
    '[agents]',
    'installed = [',
    '  "a", # primeiro',
    '  "b]",',
    ']',
    'extra = 1',
    '',
    '[specs]',
    'custom_folders = ["x", "y"]',
    '',
  ].join('\r\n');

  let out = setTomlValue(src, 'project', 'name', '"new"');
  out = setTomlValue(out, 'agents', 'installed', '[\n  "c"\n]');
  out = setTomlValue(out, 'project', 'version', '"1.3.6"'); // chave ausente
  out = setTomlValue(out, 'analysis', 'answer_mode', '"file"'); // seção ausente

  assert.equal(out, [
    '# cabeçalho do usuário',
    '[project]',
    'name = "new" # comentário mantido',
    'version = "1.3.6"',
    '',
    '[agents]',
    'installed = [',
    '  "c"',
    ']',
    'extra = 1',
    '',
    '[specs]',
    'custom_folders = ["x", "y"]',
    '',
    '[analysis]',
    'answer_mode = "file"',
    '',
  ].join('\r\n'));
});
