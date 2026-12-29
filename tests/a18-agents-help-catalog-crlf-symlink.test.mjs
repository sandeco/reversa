import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withCatalog, HELP_SKILL_PATH, CATALOG_HEADING } from '../scripts/gen-agents-help-catalog.mjs';

// A18: withCatalog looked for "\n<heading>\n", so on a CRLF SKILL.md it did not
// find the catalog and appended a second one. And the script compared argv[1]
// with import.meta.url, where Node resolves symlinks: called through a symlinked
// path, `--check` exited 0 without checking anything.

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GENERATOR = join('scripts', 'gen-agents-help-catalog.mjs');
const headings = (text) => text.split(CATALOG_HEADING).length - 1;
const dropLastRow = (text) => text.replace(/\n\|[^\n]*\|\n$/, '\n');

test('withCatalog updates the catalog of a CRLF file in place, keeping CRLF', () => {
  const lf = readFileSync(HELP_SKILL_PATH, 'utf8');
  assert.equal(withCatalog(lf), lf, 'premise: the catalog is up to date');
  assert.notEqual(dropLastRow(lf), lf, 'premise: the catalog ends with a table row');

  const crlf = lf.replace(/\n/g, '\r\n');
  assert.equal(withCatalog(crlf), crlf);
  const outdated = dropLastRow(lf).replace(/\n/g, '\r\n');
  const updated = withCatalog(outdated);
  assert.equal(headings(updated), 1);
  assert.equal(updated, crlf);
});

// What the generator reads, copied to a temp dir, with the catalog made outdated
function outdatedCopy(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'reversa-a18-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'repo');
  for (const rel of ['package.json', GENERATOR, 'lib']) {
    cpSync(join(ROOT, rel), join(repo, rel), { recursive: true });
  }
  for (const agent of readdirSync(join(ROOT, 'agents'))) {
    const skill = join(ROOT, 'agents', agent, 'SKILL.md');
    if (existsSync(skill)) cpSync(skill, join(repo, 'agents', agent, 'SKILL.md'));
  }
  symlinkSync(join(ROOT, 'node_modules'), join(repo, 'node_modules'), 'junction');
  const help = join(repo, 'agents', 'reversa-agents-help', 'SKILL.md');
  writeFileSync(help, dropLastRow(readFileSync(help, 'utf8')));
  return { dir, repo };
}

test('--check fails on an outdated catalog also when called through a symlinked path', (t) => {
  const { dir, repo } = outdatedCopy(t);
  symlinkSync(repo, join(dir, 'alias'), 'junction');

  for (const script of [join(repo, GENERATOR), join(dir, 'alias', GENERATOR)]) {
    const r = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
    assert.equal(r.status, 1, `${script} --check must fail: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /desatualizado/, script);
  }
});
