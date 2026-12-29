// Regression test for sandeco/reversa#28: no skill in agents/ may send the
// user to a /reversa-* command, or declare a producer agent, that has no
// folder in agents/ (the old /reversa-documentation, renamed to /reversa-docs,
// and /reversa-chronicler, which never existed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

// realpathSync accepts a file: URL and returns a native path, so fs and path
// are enough to locate the repository root.
const root = realpathSync(new URL('..', import.meta.url));
const agentsDir = join(root, 'agents');

// Prose and data formats in which skills, references and templates cite
// commands and producers. Scripts are left out of this scan; the retired
// names below are checked in every file.
const TEXT_EXTENSIONS = new Set(['.md', '.txt', '.yaml', '.yml', '.json', '.toml', '.feature']);

// "/reversa" or "/reversa-<name>". The lookbehind skips paths and URLs
// (".reversa/reversa-config.json", "agents/reversa-docs/", "../reversa-x/",
// "https://..."); the lookahead skips path segments, file names and partial
// literals ("/reversa-docs/", "/reversa-config.json", "/reversa-docs-<nome>").
const COMMAND = /(?<![\p{L}\p{N}_.\/~$@%}-])\/(reversa(?:-[a-z0-9]+)*)(?![\p{L}\p{N}_\/-]|\.[\p{L}\p{N}_])/gu;

// A YAML "producer:" key with an inline value (references/expected_sources.yaml).
const PRODUCER = /^[ \t]*(?:-[ \t]+)?producer:[ \t]*(\S.*?)[ \t]*$/;

// Producers in parentheses name a manual source, e.g. "(manual)" or "(humano + git)".
const MANUAL_PRODUCER = /^\(.+\)$/;

// Names that #28 removed. If one of these agents is ever created in agents/,
// drop it from this pattern.
const RETIRED = /(?<![\w-])\/?reversa-(?:documentation|chronicler)(?![\w-])/g;

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '__pycache__') files.push(...walk(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

const files = walk(agentsDir);
const textFiles = files.filter((file) => TEXT_EXTENSIONS.has(extname(file).toLowerCase()));
const agentNames = new Set(
  readdirSync(agentsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(agentsDir, entry.name, 'SKILL.md')))
    .map((entry) => entry.name),
);

const commandRefs = (line) => [...line.matchAll(COMMAND)].map((match) => match[1]);

function producerRef(line) {
  const match = PRODUCER.exec(line);
  if (!match) return null;
  const quoted = /^(["'])(.*?)\1/.exec(match[1]);
  return quoted ? quoted[2] : match[1].replace(/\s+#.*$/, '');
}

function scan(list, extract) {
  const refs = [];
  for (const file of list) {
    const where = relative(root, file).split(sep).join('/');
    readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, index) => {
      for (const name of extract(line)) refs.push({ name, at: `${where}:${index + 1}` });
    });
  }
  return refs;
}

test('the extractor ignores paths, URLs and partial literals', () => {
  for (const [line, expected] of [
    ['Rode `/reversa-forward` para codificar.', ['reversa-forward']],
    ['(/reversa-migrate), "/reversa-new" e depois /reversa.', ['reversa-migrate', 'reversa-new', 'reversa']],
    ['**/reversa-docs** --auto e `/reversa-forward-autonomous`.', ['reversa-docs', 'reversa-forward-autonomous']],
    ['Leia `.reversa/reversa-config.json` e `.reversa/state.json`.', []],
    ['Veja agents/reversa-docs-publisher/SKILL.md e ../reversa-refactor/references/x.md', []],
    ['https://github.com/sandeco/reversa e https://reversa.dev', []],
    ['`/reversa-docs-<nome>`, `/reversa-pricing-*` e `/reversa-docs-`', []],
    ['/reversa-docs/SKILL.md e /reversa-config.json', []],
  ]) {
    assert.deepEqual(commandRefs(line), expected, line);
  }

  assert.equal(producerRef('    producer: "reversa-extract-soul"'), 'reversa-extract-soul');
  assert.equal(producerRef("  - producer: 'reversa-writer'  # comentário"), 'reversa-writer');
  assert.equal(producerRef('producer: reversa-architect # comentário'), 'reversa-architect');
  assert.equal(producerRef('    producer: "(humano + git)"'), '(humano + git)');
  assert.equal(producerRef('{"path": "x.html", "producer": "reversa-x"}'), null);
});

test('every /reversa-* command cited in agents/ has an agent folder', () => {
  const refs = scan(textFiles, commandRefs);
  assert.ok(refs.some((ref) => ref.name === 'reversa-forward'), 'the scan found no /reversa-forward reference');
  const dangling = refs.filter((ref) => !agentNames.has(ref.name)).map((ref) => `${ref.at} /${ref.name}`);
  assert.deepEqual(dangling, []);
});

test('every producer: in agents/ is an agent folder or a manual source', () => {
  const refs = scan(textFiles, (line) => {
    const producer = producerRef(line);
    return producer === null ? [] : [producer];
  });
  assert.ok(refs.some((ref) => ref.name === 'reversa-extract-soul'), 'the scan found no producer in expected_sources.yaml');
  const dangling = refs
    .filter((ref) => !MANUAL_PRODUCER.test(ref.name) && !agentNames.has(ref.name))
    .map((ref) => `${ref.at} producer: ${ref.name}`);
  assert.deepEqual(dangling, []);
});

test('/reversa-documentation and /reversa-chronicler no longer appear in agents/', () => {
  const hits = scan(files, (line) => line.match(RETIRED) ?? []).map((ref) => `${ref.at} ${ref.name}`);
  assert.deepEqual(hits, []);
});
