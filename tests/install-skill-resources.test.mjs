import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, '.reversa'));
  return cwd;
}
import { Writer } from '../lib/installer/writer.js';
import { buildManifest, saveManifest, loadManifest, hashFile } from '../lib/installer/manifest.js';
import update from '../lib/commands/update.js';
import inquirer from 'inquirer';

function* markdown(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* markdown(path);
    else if (entry.name.endsWith('.md')) yield path;
  }
}

test('skill resources resolve without access to the package checkout', async t => {
  const root = project(t);
  const writer = new Writer(root);
  const agents = readdirSync(new URL('../agents/', import.meta.url)).filter(id => id.startsWith('reversa'));
  writer.createReversaDir({ engines: ['claude-code'], agents, project_name: 'test',
    user_name: 'Ana', output_folder: '_reversa_sdd', chat_language: 'en',
    doc_language: 'English', answer_mode: 'chat' }, '1.0.0');
  const skills = '.claude/skills';
  for (const id of agents) await writer.installSkill(id, skills);
  for (const id of agents) {
    const dir = join(root, skills, id);
    for (const file of markdown(dir)) {
      const text = readFileSync(file, 'utf8');
      assert.doesNotMatch(text, /(?:^|[ \x60])(?:agents\/reversa-|templates\/(?:documentation|state.json|plan.md))/m);
      for (const [path] of text.matchAll(/\.reversa\/templates\/(?:documentation\/[\w./-]+|plan.md|state.json)/g)) {
        assert.ok(existsSync(join(root, path)), path);
      }
    }
    const text = readFileSync(join(dir, 'SKILL.md'), 'utf8');
    if (!/^reversa-(docs|pricing|arquitetura-3d|especialista-d3)/.test(id)) continue;
    for (const [, path] of text.matchAll(/\x60((?:\.\.\/reversa-[\w-]+\/)?(?:references\/[\w.-]+\.[\w]+|SKILL.md))\x60/g)) {
      assert.ok(existsSync(join(dir, path)), id + '/' + path);
    }
  }
  const viewer = join(root, '.reversa/templates/documentation/viewer.html');
  writeFileSync(viewer, 'custom');
  writer.installSkillTemplates();
  assert.equal(readFileSync(viewer, 'utf8'), 'custom');
});

test('offline update refreshes only intact tracked skill templates and records the new hash', async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  const root = project(t);
  process.chdir(root);
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  t.mock.method(inquirer, 'prompt', async () => ({ confirm: true }));
  writeFileSync('.reversa/state.json', '{"version":"1.0.0","engines":[]}');
  writeFileSync('.reversa/version', '1.0.0');
  const script = '.reversa/templates/documentation/scripts/extract_deps.py';
  const edited = '.reversa/templates/documentation/viewer.html';
  const custom = '.reversa/templates/plan.md';
  mkdirSync('.reversa/templates/documentation/scripts', { recursive: true });
  writeFileSync(script, 'old version');
  writeFileSync(edited, 'original');
  writeFileSync(custom, 'untracked');
  saveManifest(root, buildManifest(root, [script, edited]));
  writeFileSync(edited, 'my edits');
  await update([]);
  const source = new URL('../templates/documentation/scripts/extract_deps.py', import.meta.url);
  assert.deepEqual(readFileSync(script), readFileSync(source));
  assert.equal(loadManifest(root)[new Writer(root)._rel(join(root, script))], hashFile(script));
  assert.equal(readFileSync(edited, 'utf8'), 'my edits');
  assert.equal(readFileSync(custom, 'utf8'), 'untracked');
  assert.ok(existsSync('.reversa/templates/state.json'));
});
