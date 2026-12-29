import test from 'node:test';
import assert from 'node:assert/strict';
import { Writer } from '../lib/installer/writer.js';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'reversa-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
test('plan, policy and TOML preserve literal user values', async t => {
  const root = fixture(t);
  const writer = new Writer(root);
  const name = "Acme $& $' $\u0060 \u007f";
  writer.createReversaDir({ project_name: name, agents: [], engines: [] }, '1.0.0');
  await writer.installEntryFile({ entryFile: 'AGENTS.md', entryTemplate: 'AGENTS.md' }, { outputFolder: "docs$'" });
  const read = file => fs.readFileSync(join(root, file), 'utf8');
  assert.ok(read('.reversa/plan.md').includes(name));
  assert.ok(read('AGENTS.md').includes("docs$'/"));
  assert.ok(read('.reversa/config.toml').includes('\\u007f'));
  assert.equal(JSON.parse(read('.reversa/setup.json'))['project-name'], name);
});
