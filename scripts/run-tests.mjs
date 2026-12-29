// Node 22 rejects a directory argument and older Windows shells do not expand globs.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const files = readdirSync('tests').filter(name => name.endsWith('.test.mjs'));
if (!files.length) throw new Error('No regression tests found');
const result = spawnSync(process.execPath, ['--test', ...files.map(name => 'tests/' + name)], {
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
