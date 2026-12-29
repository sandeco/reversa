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
    const text = readFileSync(join(dir, 'SKILL.md'), 'utf8');
    assert.doesNotMatch(text, /(?:^|[ \x60])(?:agents\/reversa-|templates\/(?:documentation|state.json|plan.md))/m);
    for (const [path] of text.matchAll(/\.reversa\/templates\/(?:documentation\/[\w./-]+|plan.md|state.json)/g)) {
      assert.ok(existsSync(join(root, path)), path);
    }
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
