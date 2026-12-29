import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// A5: inside a double-quoted PowerShell string, `$name:` is read as a
// scope/drive-qualified variable (`$env:PATH`). When no variable name follows
// the colon, the parser rejects the WHOLE script (ParserError), so even the
// happy path of prepare-roadmap.ps1 never ran. The name must be delimited:
// `${name}:`.

const PS_DIR = new URL('../templates/forward/scripts/ps/', import.meta.url);
const ps1Files = readdirSync(PS_DIR).filter((f) => f.endsWith('.ps1'));

// Double-quoted literals on one line; PowerShell escapes with a backtick or "".
const DOUBLE_QUOTED = /"((?:[^"`]|`.|"")*)"/g;
// `$name:` not followed by a variable-name character (nor `::`).
const BROKEN_QUALIFIED_VAR = /\$[A-Za-z_][A-Za-z0-9_]*:(?![A-Za-z0-9_?:])/;

function brokenInterpolations(source) {
  const hits = [];
  source.split(/\r?\n/).forEach((line, i) => {
    if (line.trimStart().startsWith('#')) return;
    for (const [, literal] of line.matchAll(DOUBLE_QUOTED)) {
      if (BROKEN_QUALIFIED_VAR.test(literal)) hits.push(`${i + 1}: ${line.trim()}`);
    }
  });
  return hits;
}

test('the forward PowerShell scripts are present', () => {
  assert.ok(ps1Files.includes('prepare-roadmap.ps1'), `found: ${ps1Files.join(', ')}`);
});

test('no double-quoted string in the forward .ps1 scripts interpolates `$name:` without braces', () => {
  for (const file of ps1Files) {
    const hits = brokenInterpolations(readFileSync(new URL(file, PS_DIR), 'utf8'));
    assert.deepEqual(hits, [], `${file} has an interpolation PowerShell cannot parse; use \${name}: instead`);
  }
});

test('the detector flags the broken form and accepts the valid ones', () => {
  assert.equal(brokenInterpolations('Write-Error "nao foi possivel criar $dir: $($_.Exception.Message)"').length, 1);
  assert.equal(brokenInterpolations('Write-Error "nao foi possivel criar ${dir}: $($_.Exception.Message)"').length, 0);
  assert.equal(brokenInterpolations('Write-Output "home: $env:USERPROFILE"').length, 0);
  assert.equal(brokenInterpolations("Write-Output 'literal $dir: is fine in single quotes'").length, 0);
});

// With PowerShell available (e.g. GitHub's ubuntu and windows runners), ask
// the real parser too.
const pwshProbe = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { encoding: 'utf8' });
const hasPwsh = !pwshProbe.error && pwshProbe.status === 0;

test('PowerShell parses every forward .ps1 script without errors', { skip: !hasPwsh && 'pwsh not installed' }, () => {
  for (const file of ps1Files) {
    const path = fileURLToPath(new URL(file, PS_DIR)).replace(/'/g, "''");
    const script = [
      '$errors = $null',
      `[void][System.Management.Automation.Language.Parser]::ParseFile('${path}', [ref]$null, [ref]$errors)`,
      '$errors | ForEach-Object { $_.Message }',
      'exit $errors.Count',
    ].join('; ');
    const r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${file}: ${r.stdout}${r.stderr}`);
  }
});
