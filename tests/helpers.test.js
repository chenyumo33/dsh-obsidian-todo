import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cleanupDir, makeTempDir } from './helpers.js';

test('temporary fixtures use the physical directory even if the system temp path is an alias', async (t) => {
  const parent = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(parent, 'dsh-temp-root-'));
  t.after(() => cleanupDir(root));
  const physical = path.join(root, 'actual');
  const alias = path.join(root, 'alias');
  await fs.mkdir(physical);
  await fs.symlink(physical, alias, process.platform === 'win32' ? 'junction' : 'dir');
  t.mock.method(os, 'tmpdir', () => alias);

  const dir = await makeTempDir('case-');
  assert.equal(path.dirname(dir), physical);
  assert.equal(dir, await fs.realpath(dir));
  assert.ok(path.basename(dir).startsWith('case-'));
});
