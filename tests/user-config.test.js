import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTempDir, cleanupDir } from './helpers.js';
import { resolveTodoConfig } from '../src/config.js';
import { initTodoFile, readTodoFile } from '../src/core/store.js';
import { resolveUserConfigPath, readUserConfig, writeUserConfig, mergeExplicitConfig } from '../src/user-config.js';

const SETUP = fileURLToPath(new URL('../src/cli/setup.js', import.meta.url));

const CLEAN_ENV = { ...process.env };
delete CLEAN_ENV.DSH_OBSIDIAN_TODO_CONFIG;
delete CLEAN_ENV.DSH_OBSIDIAN_TODO_FILE;

function runSetup(args, { env = {}, cwd = process.cwd() } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SETUP, ...args], {
      cwd,
      env: { ...CLEAN_ENV, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.once('error', reject);
    child.once('close', (code) => resolve({
      code,
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8'),
    }));
  });
}

function setupJson(result) {
  assert.equal(result.code, 0, `setup failed: ${result.stderr}\n${result.stdout}`);
  return JSON.parse(result.stdout);
}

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

test('setup CLI: --vault + --note --init creates note and config; rerun leaves both untouched; --show reports it', async (t) => {
  const dir = await makeTempDir('dsh-todo-setup-');
  t.after(() => cleanupDir(dir));
  const vault = path.join(dir, 'VaultA');
  await fs.mkdir(path.join(vault, '清单'), { recursive: true });
  const cfg = path.join(dir, 'home', 'obsidian-todo.json');
  const env = { DSH_OBSIDIAN_TODO_CONFIG: cfg };
  const noteRel = '清单/我的待办.md';
  const noteAbs = path.join(vault, '清单', '我的待办.md');

  const first = setupJson(await runSetup(['--vault', vault, '--note', noteRel, '--init', '--json'], { env }));
  assert.equal(first.ok, true);
  assert.equal(first.userConfigFile, cfg);
  assert.equal(first.noteFile, noteAbs);
  assert.equal(first.initialized, true);
  assert.equal(first.existed, false);
  assert.deepEqual(first.config, { vaultPath: vault, notePath: noteRel });
  assert.deepEqual(readUserConfig(env), { vaultPath: vault, notePath: noteRel });
  const noteBytes = await fs.readFile(noteAbs);
  assert.match(noteBytes.toString('utf8'), /^# 我的待办/);
  assert.equal((await readTodoFile(noteAbs)).tasks.length, 0);
  const cfgBytes = await fs.readFile(cfg);

  const second = setupJson(await runSetup(['--vault', vault, '--note', noteRel, '--init', '--json'], { env }));
  assert.equal(second.existed, true);
  assert.equal(second.initialized, false);
  assert.deepEqual(await fs.readFile(noteAbs), noteBytes);
  assert.deepEqual(await fs.readFile(cfg), cfgBytes);

  const shown = setupJson(await runSetup(['--show', '--json'], { env, cwd: dir }));
  assert.equal(shown.ok, true);
  assert.equal(shown.noteFile, noteAbs);
  assert.equal(shown.noteExists, true);
  assert.equal(shown.envFile, null);
  assert.deepEqual(shown.saved, { vaultPath: vault, notePath: noteRel });
});

test('setup CLI: rebind via --note/--file/--vault only; relative paths resolve; vault-only resets to default note', async (t) => {
  const dir = await makeTempDir('dsh-todo-setup-rebind-');
  t.after(() => cleanupDir(dir));
  const cfg = path.join(dir, 'user.json');
  const env = { DSH_OBSIDIAN_TODO_CONFIG: cfg };
  const vaultA = path.join(dir, 'VaultA');
  const vaultB = path.join(dir, 'VaultB');
  await fs.mkdir(vaultA, { recursive: true });
  await fs.mkdir(vaultB, { recursive: true });

  const rel = setupJson(await runSetup(['--vault', './VaultA', '--note', 'notes/first.md', '--init', '--json'], { env, cwd: dir }));
  assert.equal(rel.config.vaultPath, vaultA);
  assert.equal(rel.config.notePath, 'notes/first.md');
  assert.equal(rel.noteFile, path.join(vaultA, 'notes', 'first.md'));
  assert.equal(rel.initialized, true);

  const second = path.join(vaultA, 'second.md');
  await initTodoFile(second);
  const rebound = setupJson(await runSetup(['--note', 'second.md', '--json'], { env, cwd: dir }));
  assert.deepEqual(rebound.config, { vaultPath: vaultA, notePath: 'second.md' });
  assert.equal(rebound.noteFile, second);

  await fs.mkdir(path.join(vaultA, 'sub'), { recursive: true });
  const fileRel = setupJson(await runSetup(['--file', './VaultA/sub/third.md', '--init', '--json'], { env, cwd: dir }));
  assert.deepEqual(fileRel.config, { notePath: path.join(vaultA, 'sub', 'third.md') });
  assert.equal(fileRel.noteFile, path.join(vaultA, 'sub', 'third.md'));
  assert.equal(fileRel.initialized, true);

  // --vault only: missing default note fails without touching the saved config.
  const before = await fs.readFile(cfg);
  const missing = await runSetup(['--vault', vaultB, '--json'], { env, cwd: dir });
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /目标笔记不存在/);
  assert.deepEqual(await fs.readFile(cfg), before);

  // --vault only + --init: resets notePath to DSH待办.md in the new vault.
  const vaultOnly = setupJson(await runSetup(['--vault', vaultB, '--init', '--json'], { env, cwd: dir }));
  assert.deepEqual(vaultOnly.config, { notePath: 'DSH待办.md', vaultPath: vaultB });
  assert.equal(vaultOnly.noteFile, path.join(vaultB, 'DSH待办.md'));
  assert.equal(vaultOnly.initialized, true);

  const noteB = await fs.readFile(vaultOnly.noteFile);
  const again = setupJson(await runSetup(['--vault', vaultB, '--init', '--json'], { env, cwd: dir }));
  assert.equal(again.existed, true);
  assert.equal(again.initialized, false);
  assert.deepEqual(await fs.readFile(vaultOnly.noteFile), noteB);

  // A stale notePath from the previous binding must not leak into vault A.
  const back = setupJson(await runSetup(['--vault', vaultA, '--init', '--json'], { env, cwd: dir }));
  assert.equal(back.config.notePath, 'DSH待办.md');
  assert.equal(back.noteFile, path.join(vaultA, 'DSH待办.md'));
});

test('setup CLI: invalid input never writes or changes user config', async (t) => {
  const dir = await makeTempDir('dsh-todo-setup-bad-');
  t.after(() => cleanupDir(dir));
  const vault = path.join(dir, 'Vault');
  await fs.mkdir(vault, { recursive: true });
  const cfg = path.join(dir, 'user.json');
  const env = { DSH_OBSIDIAN_TODO_CONFIG: cfg };
  const good = setupJson(await runSetup(['--vault', vault, '--note', 'ok.md', '--init', '--json'], { env }));
  assert.equal(good.noteFile, path.join(vault, 'ok.md'));
  const cfgBefore = await fs.readFile(cfg);
  const noteBefore = await fs.readFile(good.noteFile);
  await fs.writeFile(path.join(vault, 'crlf.md'), '- [ ] x\r\n', 'utf8');

  const cases = [
    [['--vault', path.join(dir, 'NoSuchVault')], /不存在或不是目录/],
    [['--vault', vault, '--file', path.join(vault, 'ok.md')], /只能二选一/],
    [['--vault', vault, '--note', ''], /不能为空/],
    [['--vault', vault, '--note', '../escape.md'], /库内/],
    [['--vault', vault, '--note', 'missing.md'], /目标笔记不存在/],
    [['--file', vault], /不是文件/],
    [['--vault', vault, '--note', 'crlf.md'], /无法读取或格式不受支持/],
    [['--definitely-unknown'], /未知参数/],
    [['--vault'], /需要一个值/],
  ];
  for (const [args, pattern] of cases) {
    const result = await runSetup(args, { env });
    assert.equal(result.code, 1, `expected failure for ${args.join(' ')}: ${result.stdout}`);
    assert.match(result.stderr, pattern);
    assert.deepEqual(await fs.readFile(cfg), cfgBefore, `config changed after failing args: ${args.join(' ')}`);
  }
  assert.deepEqual(await fs.readFile(good.noteFile), noteBefore);

  // Relative --note without any vault (fresh config) is rejected and writes no config.
  const freshCfg = path.join(dir, 'fresh', 'user.json');
  const fresh = await runSetup(['--note', 'relative.md', '--json'], { env: { DSH_OBSIDIAN_TODO_CONFIG: freshCfg }, cwd: dir });
  assert.equal(fresh.code, 1);
  assert.match(fresh.stderr, /必须同时提供 --vault/);
  await assert.rejects(fs.access(freshCfg));
});

test('M1: a vault note whose name starts with ~ is not a file in the process directory', async (t) => {
  const dir = await makeTempDir('dsh-todo-literal-tilde-');
  t.after(() => cleanupDir(dir));
  const vault = path.join(dir, '专用库');
  const config = path.join(dir, '绑定.json');
  const name = '~会议.md';
  const intended = path.join(vault, name);
  await fs.mkdir(vault);
  await fs.writeFile(intended, '# 库内\n');
  await fs.writeFile(path.join(dir, name), '# 同名\n');
  const env = { DSH_OBSIDIAN_TODO_CONFIG: config };
  const selected = setupJson(await runSetup(['--vault', vault, '--note', name, '--json'], { cwd: dir, env }));
  assert.equal(selected.noteFile, intended);
  assert.equal(resolveTodoConfig(readUserConfig(env), {}, dir).filePath, intended);
  assert.equal(resolveTodoConfig({ vaultPath: vault, notePath: name }, {}, dir).filePath, intended);
  assert.equal((await fs.readFile(path.join(dir, name), 'utf8')), '# 同名\n');
});
