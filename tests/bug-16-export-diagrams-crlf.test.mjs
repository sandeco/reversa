import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMermaidBlocks } from '../lib/commands/export-diagrams.js';

test('extracts mermaid blocks from LF and CRLF markdown', () => {
  assert.deepEqual(extractMermaidBlocks('```mermaid\ngraph TD;\n```'), ['graph TD;']);
  assert.deepEqual(extractMermaidBlocks('```mermaid\r\ngraph TD;\r\n```'), ['graph TD;']);
  assert.equal(extractMermaidBlocks('a\n```mermaid\nA-->B\n```\nb\n```mermaid\nB-->C\n```').length, 2);
});
