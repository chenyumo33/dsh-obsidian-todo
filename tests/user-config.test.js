import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { makeTempDir, cleanupDir } from './helpers.js';
import { resolveTodoConfig } from '../src/config.js';
import { resolveUserConfigPath, readUserConfig, writeUserConfig, mergeExplicitConfig } from '../src/user-config.js';

test('user config: default location, env override, atomic write/read round trip, no BOM', async (t) => {
  const dir = await makeTempDir('dsh-todo-usercfg-');
  t.after(() => cleanupDir(dir));
  const env = { DSH_OBSIDIAN_TODO_CONFIG: path.join(dir, 'nested', 'todo.json') };
  assert.equal(resolveUserConfigPath(env), env.DSH_OBSIDIAN_TODO_CONFIG);
  assert.deepEqual(readUserConfig(env), {});
  const cfg = { vaultPath: path.join(dir, 'Vault'), notePath: '待办/待办事项.md' };
  assert.equal(await writeUserConfig(cfg, env), env.DSH_OBSIDIAN_TODO_CONFIG);
  assert.deepEqual(readUserConfig(env), cfg);
  const bytes = await fs.readFile(env.DSH_OBSIDIAN_TODO_CONFIG);
  assert.equal(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf, false);
  assert.equal(bytes.includes(0x0d), false);
  const effective = resolveTodoConfig(readUserConfig(env), {}, dir);
  assert.equal(effective.filePath, path.join(dir, 'Vault', '待办', '待办事项.md'));
});

test('user config: malformed JSON rejected; explicit non-empty bundle config wins over user file', async (t) => {
  const dir = await makeTempDir('dsh-todo-usercfg-');
  t.after(() => cleanupDir(dir));
  const env = { DSH_OBSIDIAN_TODO_CONFIG: path.join(dir, 'bad.json') };
  await fs.writeFile(env.DSH_OBSIDIAN_TODO_CONFIG, '{oops', 'utf8');
  assert.throws(() => readUserConfig(env), { code: 'VALIDATION_ERROR' });
  const vault = path.join(dir, 'Vault');
  const merged = mergeExplicitConfig(
    { vaultPath: vault, notePath: '待办/我的待办.md', backupRetention: 7 },
    { vaultPath: '', notePath: '', backupRetention: 20, maxBodyBytes: 9999 },
  );
  assert.deepEqual(merged, { vaultPath: vault, notePath: '待办/我的待办.md', backupRetention: 20, maxBodyBytes: 9999 });
  assert.equal(resolveTodoConfig(merged, {}, dir).filePath, path.join(vault, '待办', '我的待办.md'));
});
