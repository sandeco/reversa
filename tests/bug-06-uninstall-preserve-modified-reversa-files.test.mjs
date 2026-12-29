import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import inquirer from 'inquirer';
import uninstall, { cleanupReversaDir, hasModifiedUnderReversa } from '../lib/commands/uninstall.js';
import { Writer } from '../lib/installer/writer.js';
import { buildManifest, saveManifest } from '../lib/installer/manifest.js';

function tempProject(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug06-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Arquivos (não pastas) que restam sob `root`, em caminhos POSIX relativos.
function listFiles(root, rel = '') {
  return readdirSync(join(root, rel), { withFileTypes: true }).flatMap(e => {
    const path = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? listFiles(root, path) : [path];
  }).sort();
}

function writeTree(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), content);
  }
}

const REVERSA_TREE = {
  '.reversa/hooks.yml': 'hooks: customizado\n',
  '.reversa/state.json': '{}',
  '.reversa/config.toml': '[project]\n',
  '.reversa/version': '1.3.6',
  '.reversa/_config/files-manifest.json': '{}',
  '.reversa/_config/manifest.yaml': 'installation:\n',
  '.reversa/scripts/sh/verify-prerequisites.sh': '#!/usr/bin/env bash\n',
  '.reversa/scripts/ps/verify-prerequisites.ps1': '# ps\n',
  '.reversa/templates/roadmap-template.md': '# roadmap customizado\n',
  '.reversa/hooks/README.md': '# hooks\n',
};

test('detects modified files inside .reversa', () => {
  assert.equal(hasModifiedUnderReversa(['.reversa/hooks.yml']), true);
  assert.equal(hasModifiedUnderReversa(['.reversa\\reversa-config.json']), true);
});
test('returns false when no modified file is inside .reversa', () => {
  assert.equal(hasModifiedUnderReversa(['CLAUDE.md', '.agents/skills/reversa-scout/SKILL.md']), false);
});

test('cleanupReversaDir keeps only the modified files and prunes the rest of .reversa', (t) => {
  const dir = tempProject(t);
  writeTree(dir, REVERSA_TREE);
  saveManifest(dir, buildManifest(dir, Object.keys(REVERSA_TREE)));

  const result = cleanupReversaDir(dir, ['.reversa/hooks.yml', 'CLAUDE.md']);

  assert.deepEqual(result, { removed: false, kept: ['.reversa/hooks.yml'] });
  assert.deepEqual(listFiles(join(dir, '.reversa')), ['hooks.yml']);
  assert.deepEqual(readdirSync(join(dir, '.reversa')), ['hooks.yml'], 'empty folders are removed too');
  assert.equal(readFileSync(join(dir, '.reversa', 'hooks.yml'), 'utf8'), 'hooks: customizado\n');
});

test('cleanupReversaDir keeps nested modified files given with Windows separators', (t) => {
  const dir = tempProject(t);
  writeTree(dir, REVERSA_TREE);
  saveManifest(dir, buildManifest(dir, Object.keys(REVERSA_TREE)));

  const result = cleanupReversaDir(dir, ['.reversa\\templates\\roadmap-template.md']);

  assert.deepEqual(result, { removed: false, kept: ['.reversa/templates/roadmap-template.md'] });
  assert.deepEqual(listFiles(join(dir, '.reversa')), ['templates/roadmap-template.md']);
});

test('cleanupReversaDir removes .reversa entirely when nothing inside was modified', (t) => {
  const dir = tempProject(t);
  writeTree(dir, REVERSA_TREE);
  saveManifest(dir, buildManifest(dir, Object.keys(REVERSA_TREE)));

  assert.deepEqual(cleanupReversaDir(dir, ['CLAUDE.md']), { removed: true, kept: [] });
  assert.equal(existsSync(join(dir, '.reversa')), false);
});

test('uninstall keeps the modified files inside .reversa and says so before confirming', async (t) => {
  const dir = tempProject(t);
  const writer = new Writer(dir);
  writer.createReversaDir({
    project_name: 'bug06', user_name: 'tester', chat_language: 'pt-br', doc_language: 'Português',
    answer_mode: 'chat', output_folder: '_reversa_sdd', engines: [], agents: [],
  }, '1.3.6');
  writer.saveCreatedFiles();
  saveManifest(dir, buildManifest(dir, writer.manifestPaths));
  appendFileSync(join(dir, '.reversa', 'hooks.yml'), '# ajuste do usuário\n');
  appendFileSync(join(dir, '.reversa', 'reversa-config.json'), '\n');
  const hooks = readFileSync(join(dir, '.reversa', 'hooks.yml'), 'utf8');
  const config = readFileSync(join(dir, '.reversa', 'reversa-config.json'), 'utf8');

  const out = [];
  t.mock.method(console, 'log', (...args) => out.push(args.join(' ')));
  t.mock.method(inquirer, 'prompt', async () => ({ confirmed: 'remove' }));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    await uninstall([]);
  } finally {
    process.chdir(cwd);
  }

  const lines = out.join('\n').replace(/\u001b\[[0-9;]*m/g, '').split('\n');
  assert.ok(lines.some(l => /✎\s+\.reversa\/\s+\(modified and untracked files are kept\)/.test(l)), lines.join('\n'));
  assert.ok(!lines.some(l => /✗\s+\.reversa\/\s*$/.test(l)), 'preview must not announce removing .reversa/');
  assert.deepEqual(listFiles(join(dir, '.reversa')), ['hooks.yml', 'reversa-config.json']);
  assert.equal(readFileSync(join(dir, '.reversa', 'hooks.yml'), 'utf8'), hooks);
  assert.equal(readFileSync(join(dir, '.reversa', 'reversa-config.json'), 'utf8'), config);
});
