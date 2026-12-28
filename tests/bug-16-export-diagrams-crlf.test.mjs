import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractMermaidBlocks, parseExportArgs, resolveOutputDir } from '../lib/commands/export-diagrams.js';

test('extracts mermaid blocks from LF and CRLF markdown', () => {
  assert.deepEqual(extractMermaidBlocks('```mermaid\ngraph TD;\n```'), ['graph TD;']);
  assert.deepEqual(extractMermaidBlocks('```mermaid\r\ngraph TD;\r\n```'), ['graph TD;']);
  assert.equal(extractMermaidBlocks('a\n```mermaid\nA-->B\n```\nb\n```mermaid\nB-->C\n```').length, 2);
});

test('parseExportArgs keeps everything after the first = in --output and --format', () => {
  assert.deepEqual(parseExportArgs(['--output=a=b']), { format: 'svg', customOutput: 'a=b' });
  assert.deepEqual(parseExportArgs(['--format=png', '--output=dir=1']), { format: 'png', customOutput: 'dir=1' });
  assert.deepEqual(parseExportArgs(['--output=docs/diagrams=v2', '--format=svg']), { format: 'svg', customOutput: 'docs/diagrams=v2' });
});

test('parseExportArgs defaults to svg and no custom output', () => {
  assert.deepEqual(parseExportArgs([]), { format: 'svg', customOutput: undefined });
  assert.deepEqual(parseExportArgs(['--format=']), { format: 'svg', customOutput: undefined });
});

test('resolveOutputDir accepts folders with = inside the project and blocks the ones outside it', () => {
  const cwd = join(tmpdir(), 'reversa-bug16-project');
  assert.equal(resolveOutputDir('dir=1', cwd), join(cwd, 'dir=1'));
  assert.equal(resolveOutputDir('docs/diagrams', cwd), join(cwd, 'docs', 'diagrams'));
  assert.equal(resolveOutputDir(join(cwd, 'out'), cwd), join(cwd, 'out'));
  assert.throws(() => resolveOutputDir('../fora', cwd), /must stay inside the project/);
  assert.throws(() => resolveOutputDir('docs/../../fora', cwd), /must stay inside the project/);
  assert.throws(() => resolveOutputDir(join(tmpdir(), 'elsewhere'), cwd), /must stay inside the project/);
  assert.throws(() => resolveOutputDir('dir\nname', cwd), /control characters/);
});
