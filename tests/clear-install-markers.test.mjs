import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanupReversaDir } from '../lib/commands/uninstall.js';
import { checkExistingInstallation } from '../lib/installer/validator.js';

test('changed runtime markers do not keep a project installed', t => {
  const root = mkdtempSync(join(tmpdir(), 'uninstall-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, '.reversa');
  mkdirSync(join(dir, '_config'), { recursive: true });
  const changed = ['state.json', 'version', '_config/manifest.yaml', 'plan.md', 'config.toml'];
  for (const file of changed) writeFileSync(join(dir, file), '{}');
  assert.ok(checkExistingInstallation(root).installed);
  cleanupReversaDir(root, changed.map(file => '.reversa/' + file));
  assert.equal(checkExistingInstallation(root).installed, false);
  assert.deepEqual(readdirSync(dir).sort(), ['config.toml', 'plan.md']);
});
