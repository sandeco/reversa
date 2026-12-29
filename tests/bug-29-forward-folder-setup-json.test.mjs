import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writer } from '../lib/installer/writer.js';

const TEMPLATE = JSON.parse(readFileSync(new URL('../templates/forward/setup.json', import.meta.url), 'utf8'));
const BASE_ANSWERS = {
  user_name: 'u', chat_language: 'pt-br', doc_language: 'Português', answer_mode: 'chat',
  engines: ['claude-code'], agents: ['reversa'],
};

function install(answers) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug29-'));
  new Writer(dir).createReversaDir({ ...BASE_ANSWERS, ...answers }, '1.3.6');
  const read = (file) => JSON.parse(readFileSync(join(dir, '.reversa', file), 'utf8'));
  return { setup: read('setup.json'), state: read('state.json') };
}

test('state.json and setup.json get the chosen folders, also for names with quotes, backslashes, newlines and $&', () => {
  // `$&` seria expandido por String.replace; aspas, \ e quebra de linha quebravam o JSON.
  for (const projectName of ['meu-projeto', 'proj "quote" \\ test', 'linha 1\nlinha 2\t"fim" $& \\']) {
    const { setup, state } = install({ project_name: projectName, output_folder: 'specs', forward_folder: 'meu_forward' });
    assert.equal(setup['project-name'], projectName);
    assert.equal(setup['reversa-version'], '1.3.6');
    assert.ok(!Number.isNaN(Date.parse(setup['installed-at'])), 'installed-at must be an ISO date');
    assert.deepEqual(setup.paths, { 'sdd-dir': 'specs', 'forward-dir': 'meu_forward', 'config-dir': '.reversa' });
    assert.equal(state.forward_folder, 'meu_forward');
    assert.equal(state.output_folder, 'specs');
  }
});

test('forward_folder defaults to _reversa_forward when the answers do not carry it', () => {
  // O CLI não pergunta forward_folder: answers.forward_folder chega undefined.
  const { setup, state } = install({ project_name: 'proj "quote" \\ test', output_folder: '_reversa_sdd' });
  assert.equal(state.forward_folder, '_reversa_forward');
  // Só os valores do projeto mudam; as demais chaves do template ficam como estão.
  assert.deepEqual(setup, {
    ...TEMPLATE,
    'reversa-version': '1.3.6',
    'installed-at': setup['installed-at'],
    'project-name': 'proj "quote" \\ test',
    paths: { 'sdd-dir': '_reversa_sdd', 'forward-dir': '_reversa_forward', 'config-dir': '.reversa' },
  });
  assert.deepEqual(Object.keys(setup), Object.keys(TEMPLATE), 'template key order must be kept');
});
