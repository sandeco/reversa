import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import inquirer from 'inquirer';
import update from '../lib/commands/update.js';
import { Writer } from '../lib/installer/writer.js';
import { ENGINES } from '../lib/installer/detector.js';
import { listAllAgents } from '../lib/installer/prompts.js';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

function countBy(items) {
  const counts = new Map();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

test('update rewrites each shared skills dir and entry file exactly once', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug19-'));
  // .agents/skills é skillsDir ou universalSkillsDir das 8 engines;
  // AGENTS.md é o entry file de codex, antigravity, opencode e hermes.
  const engines = ['claude-code', 'codex', 'cursor', 'gemini-cli', 'antigravity', 'opencode', 'hermes', 'kiro'];
  mkdirSync(join(dir, '.reversa', '_config'), { recursive: true });
  writeFileSync(join(dir, '.reversa', 'state.json'), JSON.stringify({
    version: '1.0.0', engines, output_folder: '_reversa_sdd', forward_folder: '_reversa_forward',
  }));
  writeFileSync(join(dir, 'AGENTS.md'), 'agents entry\n');
  // Skill `reversa` customizada em .agents/skills: continua fora do update.
  // Nenhum outro destino é prefixo de .agents/skills/reversa/SKILL.md, então o
  // resultado não depende da checagem de fronteira de diretório (BUG-07).
  mkdirSync(join(dir, '.agents', 'skills', 'reversa'), { recursive: true });
  writeFileSync(join(dir, '.agents', 'skills', 'reversa', 'SKILL.md'), 'customizado\n');
  writeFileSync(join(dir, '.reversa', '_config', 'files-manifest.json'), JSON.stringify({
    'AGENTS.md': sha256('agents entry\n'), // intacto
    'CLAUDE.md': sha256('claude entry\n'), // ausente
    '.agents/skills/reversa/SKILL.md': sha256('original\n'), // modificado
  }));

  const skillTargets = [];
  const entryFiles = [];
  t.mock.method(Writer.prototype, 'installSkill', async (agent, skillsDir) => { skillTargets.push(`${skillsDir}/${agent}`); });
  t.mock.method(Writer.prototype, 'installEntryFile', async (engine) => { entryFiles.push(engine.entryFile); });
  // Cópia dos templates forward: fora do que este teste mede.
  t.mock.method(Writer.prototype, 'refreshForwardAssets', () => {});
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false })); // npm offline
  t.mock.method(inquirer, 'prompt', async () => ({ confirm: true }));
  t.mock.method(console, 'log', () => {});
  t.mock.method(process.stderr, 'write', () => true);
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    await update([]);
  } finally {
    process.chdir(cwd);
  }

  const repeated = [...countBy(skillTargets)].filter(([, times]) => times > 1);
  assert.equal(repeated.length, 0,
    `skill targets processed more than once (target, times): ${JSON.stringify(repeated.slice(0, 3))}`);
  const expected = listAllAgents().flatMap((agent) => [
    `.claude/skills/${agent}`,
    `.kiro/skills/${agent}`,
    ...(agent === 'reversa' ? [] : [`.agents/skills/${agent}`]),
  ]);
  assert.deepEqual([...skillTargets].sort(), expected.sort());
  assert.equal(readFileSync(join(dir, '.agents', 'skills', 'reversa', 'SKILL.md'), 'utf8'), 'customizado\n');

  assert.deepEqual([...entryFiles].sort(), ['AGENTS.md', 'CLAUDE.md']);
  const agentsMd = readFileSync(join(dir, 'AGENTS.md'), 'utf8');
  assert.equal(agentsMd.split('## Política de edição do legado (Reversa)').length - 1, 1);
});

test('planSkillTargets and uniqueEntryFileEngines keep one item per shared target', async () => {
  const { planSkillTargets, uniqueEntryFileEngines } = await import('../lib/commands/update.js');
  assert.equal(typeof planSkillTargets, 'function');
  const engines = ENGINES.filter(e => ['claude-code', 'codex', 'kiro', 'hermes'].includes(e.id));

  assert.deepEqual(planSkillTargets(['reversa', 'reversa-scout'], engines).map(t => t.relDir), [
    '.claude/skills/reversa', '.agents/skills/reversa', '.kiro/skills/reversa',
    '.claude/skills/reversa-scout', '.agents/skills/reversa-scout', '.kiro/skills/reversa-scout',
  ]);
  assert.deepEqual(uniqueEntryFileEngines(engines).map(e => e.entryFile), ['CLAUDE.md', 'AGENTS.md']);
});
