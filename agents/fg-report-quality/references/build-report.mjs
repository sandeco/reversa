// Usage: node build-report.mjs <data.json> <out.html>
// Injects the report data into template.html. Pure string work, no dependencies.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , dataPath, outPath] = process.argv;
if (!dataPath || !outPath) {
  console.error('Usage: node build-report.mjs <data.json> <out.html>');
  process.exit(2);
}

const here = dirname(fileURLToPath(import.meta.url));
const template = readFileSync(join(here, 'template.html'), 'utf8');
const marker = '/*__REPORT_DATA__*/null';
if (!template.includes(marker)) {
  console.error('Marcador de dados não encontrado em template.html');
  process.exit(1);
}

const data = JSON.parse(readFileSync(resolve(dataPath), 'utf8'));
// Escape <, U+2028 and U+2029 so the JSON can never close the <script> block.
const json = JSON.stringify(data, null, 2)
  .replace(/</g, '\\u003c')
  .replace(/\u2028/g, '\\u2028')
  .replace(/\u2029/g, '\\u2029');

const html = template.replace(marker, () => json);
const out = resolve(outPath);
const tmp = out + '.tmp';
writeFileSync(tmp, html, 'utf8');
renameSync(tmp, out);
console.log(out);
