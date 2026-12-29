import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

// M6: on Windows, findMmdc returned the npm .cmd shim with `shell: true`, and
// runMmdc passed the paths unquoted. Node joins the arguments with spaces
// without escaping them, so a path with a space broke the export and a file
// name with `&` ran a command. The export now runs the mermaid-cli JS that
// the shim points to with Node itself (no shell); only an unresolvable shim
// still goes through cmd.exe, with every argument quoted.
//
// The scenario is simulated on any OS: a child process fakes
// process.platform = 'win32', answers `where mmdc` with a fake npm shim and
// records every execFileSync call (a shell is never actually invoked).

const MODULE_URL = new URL('../lib/commands/export-diagrams.js', import.meta.url).href;

const DRIVER = `
import cp from 'node:child_process';
import 'node:os'; // loaded before faking the platform: tmpdir() stays native
import { syncBuiltinESMExports } from 'node:module';
import { writeFileSync } from 'node:fs';

const [moduleUrl, shim, resultFile] = process.argv.slice(1);
const realExecFileSync = cp.execFileSync;
const calls = [];
Object.defineProperty(process, 'platform', { value: 'win32' });
cp.execFileSync = (file, args = [], opts = {}) => {
  if (file === 'where') return Buffer.from(shim + '\\r\\n');
  calls.push({ file, args, shell: Boolean(opts.shell) });
  if (opts.shell) return Buffer.from('');
  return realExecFileSync(file, args, opts);
};
syncBuiltinESMExports();
const { default: exportDiagrams } = await import(moduleUrl);
await exportDiagrams(['--format=svg']);
writeFileSync(resultFile, JSON.stringify(calls));
`;

const NPM_SHIM = [
  '@ECHO off',
  'GOTO start',
  ':find_dp0',
  'SET dp0=%~dp0',
  'EXIT /b',
  ':start',
  'SETLOCAL',
  'CALL :find_dp0',
  'IF EXIST "%dp0%\\node.exe" (',
  '  SET "_prog=%dp0%\\node.exe"',
  ') ELSE (',
  '  SET "_prog=node"',
  ')',
  'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@mermaid-js\\mermaid-cli\\src\\cli.js" %*',
  '',
].join('\r\n');

function setup(t, { projectName, shimContent = NPM_SHIM, withCli = true }) {
  // realpath: process.cwd() in the child resolves symlinks such as macOS /tmp
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'reversa-m6-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const project = join(root, projectName);
  mkdirSync(join(project, '.reversa'), { recursive: true });
  writeFileSync(join(project, '.reversa', 'state.json'), JSON.stringify({ output_folder: '_reversa_sdd' }));
  mkdirSync(join(project, '_reversa_sdd'));
  writeFileSync(join(project, '_reversa_sdd', 'flow.md'), '# Flow\n\n```mermaid\ngraph TD; A-->B\n```\n');

  // Global npm prefix: %APPDATA%\npm\mmdc.cmd + node_modules\@mermaid-js\mermaid-cli
  const npmDir = join(root, 'npm');
  mkdirSync(npmDir);
  const shim = join(npmDir, 'mmdc.cmd');
  writeFileSync(shim, shimContent);
  let cli = null;
  if (withCli) {
    const pkg = join(npmDir, 'node_modules', '@mermaid-js', 'mermaid-cli');
    cli = join(pkg, 'src', 'cli.js');
    mkdirSync(dirname(cli), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), '{"type":"commonjs"}');
    writeFileSync(cli, "const o = process.argv.indexOf('-o');\nrequire('fs').writeFileSync(process.argv[o + 1], '<svg/>');\n");
  }
  return {
    root, project, shim, cli,
    outPath: join(project, '_reversa_sdd', 'diagrams', 'flow.svg'),
  };
}

function exportWithFakeWindows(env) {
  const resultFile = join(env.root, 'calls.json');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', DRIVER, MODULE_URL, env.shim, resultFile], {
    cwd: env.project,
    encoding: 'utf8',
  });
  assert.ok(existsSync(resultFile), `export did not finish:\n${r.stdout}\n${r.stderr}`);
  return { calls: JSON.parse(readFileSync(resultFile, 'utf8')), output: r.stdout + r.stderr };
}

test('npm .cmd shim: runs the mermaid-cli JS with Node, without a shell', (t) => {
  const env = setup(t, { projectName: 'John Doe & Co' });
  const { calls, output } = exportWithFakeWindows(env);

  assert.equal(calls.length, 1, output);
  const [call] = calls;
  assert.equal(call.shell, false, 'mmdc must not be started through cmd.exe');
  assert.equal(call.file, process.execPath);
  assert.equal(call.args[0], env.cli);
  // The path with a space and `&` reaches mmdc as one intact argument
  assert.equal(call.args[call.args.indexOf('-o') + 1], env.outPath);
  assert.equal(readFileSync(env.outPath, 'utf8'), '<svg/>');
});

test('shim whose JS cannot be found: one cmd.exe line with every argument quoted', (t) => {
  const env = setup(t, { projectName: 'John Doe & Co', shimContent: '@ECHO off\r\nexotic-launcher %*\r\n', withCli: false });
  const { calls, output } = exportWithFakeWindows(env);

  assert.equal(calls.length, 1, output);
  const [call] = calls;
  assert.equal(call.shell, true);
  assert.deepEqual(call.args, [], 'arguments must not be left for Node to join unquoted');
  assert.ok(call.file.startsWith(`"${env.shim}" "-i" "`), call.file);
  assert.ok(call.file.endsWith(`"-o" "${env.outPath}"`), call.file);
});

test('shim whose JS cannot be found: a path cmd.exe would expand (%) is refused', (t) => {
  const env = setup(t, { projectName: 'pct%PATH%dir', shimContent: '@ECHO off\r\nexotic-launcher %*\r\n', withCli: false });
  const { calls, output } = exportWithFakeWindows(env);

  assert.deepEqual(calls, [], 'nothing may reach cmd.exe');
  assert.match(output, /install @mermaid-js\/mermaid-cli in the project/);
});
