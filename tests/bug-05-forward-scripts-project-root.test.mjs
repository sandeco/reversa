import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize, sep, win32 } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const bash = { skip: spawnSync('bash', ['--version']).status !== 0 && 'bash unavailable' };
const FORWARD_SCRIPTS = fileURLToPath(new URL('../templates/forward/scripts/', import.meta.url));

// Os scripts forward rodam instalados em <projeto>/.reversa/scripts/{sh,ps}/.
function installShScript(t, name) {
  const dir = mkdtempSync(join(tmpdir(), 'reversa-bug05-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const scriptsDir = join(dir, '.reversa', 'scripts', 'sh');
  mkdirSync(scriptsDir, { recursive: true });
  const script = join(scriptsDir, name);
  copyFileSync(join(FORWARD_SCRIPTS, 'sh', name), script);
  return { dir, script };
}

function runJson(script, args, cwd) {
  const r = spawnSync('bash', [script, ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return JSON.parse(r.stdout);
}

// Git Bash may return /c/path or C:/path. Compare the same absolute path
// that Node would construct on the runner, including its drive and root.
function nativePath(value) {
  return process.platform === 'win32' ? normalize(value.replace(/^\/([a-z])\//i, '$1:/')) : value;
}

const assertUnder = (dir, path) => assert.ok(nativePath(path).startsWith(dir + sep), `${path} should be under ${dir}`);

test('forward verify-prerequisites resolves project root three levels up', bash, (t) => {
  const { dir, script } = installShScript(t, 'verify-prerequisites.sh');
  mkdirSync(join(dir, '_reversa_sdd'), { recursive: true });
  const json = runJson(script, ['--json', '--require', 'sdd'], dir);
  assert.equal(nativePath(json['project-root']), dir);
  assert.deepEqual(json.missing, []);
});

test('forward bind-to-extraction reads _reversa_sdd at the project root', bash, (t) => {
  const { dir, script } = installShScript(t, 'bind-to-extraction.sh');
  mkdirSync(join(dir, '_reversa_sdd'), { recursive: true });
  writeFileSync(join(dir, '_reversa_sdd', 'architecture.md'), '# Architecture\n');
  const json = runJson(script, ['--json', '--for', 'plan'], dir);
  assert.equal(nativePath(json['sdd-dir']), join(dir, '_reversa_sdd'));
  assert.equal(json.target, 'plan');
  assert.deepEqual(json.present.map(nativePath), [join(dir, '_reversa_sdd', 'architecture.md')]);
  assert.deepEqual(json.absent, ['c4-context.md', 'state-machines.md', 'dependencies.md', 'code-analysis.md']);
});

test('forward prepare-roadmap reads .reversa/active-requirements.json at the project root', bash, (t) => {
  const { dir, script } = installShScript(t, 'prepare-roadmap.sh');
  writeFileSync(join(dir, '.reversa', 'active-requirements.json'),
    JSON.stringify({ 'feature-dir': '_reversa_forward/001-login' }, null, 2));
  const json = runJson(script, ['--json'], dir);
  const featureDir = join(dir, '_reversa_forward', '001-login');
  assert.equal(nativePath(json['project-root']), dir);
  assert.equal(nativePath(json['sdd-dir']), join(dir, '_reversa_sdd'));
  assert.equal(nativePath(json['feature-dir']), featureDir);
  assert.equal(nativePath(json['interfaces-dir']), join(featureDir, 'interfaces'));
  assert.ok(existsSync(nativePath(json['interfaces-dir'])), 'interfaces/ is created under the feature dir');
  assert.equal(nativePath(json.template), join(dir, '.reversa', 'templates', 'roadmap-template.md'));
  for (const path of [json.requirements.path, json.roadmap.path, json.investigation, json['data-delta'], json.onboarding]) {
    assertUnder(featureDir, path);
  }
});

// Sem pwsh no ambiente de teste: valida estaticamente que o caminho relativo
// usado por cada .ps1 sai de .reversa\scripts\ps e chega à raiz do projeto.
test('forward PowerShell scripts resolve project root three levels up', () => {
  for (const name of ['verify-prerequisites.ps1', 'bind-to-extraction.ps1', 'prepare-roadmap.ps1']) {
    const src = readFileSync(join(FORWARD_SCRIPTS, 'ps', name), 'utf8');
    const m = /^\$projectRoot\s*=\s*\(Resolve-Path \(Join-Path \$scriptDir '([^']+)'\)\)\.Path\s*$/m.exec(src);
    assert.ok(m, `${name}: $projectRoot line not found`);
    assert.equal(win32.resolve('C:\\proj\\.reversa\\scripts\\ps', m[1]), 'C:\\proj', `${name} uses '${m[1]}'`);
  }
});
