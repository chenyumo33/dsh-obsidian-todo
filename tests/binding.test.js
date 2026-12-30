import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { cleanupDir, makeTempDir } from './helpers.js';
import { resolveTodoConfig } from '../src/config.js';
import { readUserConfig, writeUserConfig } from '../src/user-config.js';
import { hashBytes } from '../src/core/store.js';

const invoke = promisify(execFile);
const note = '- [ ] 测试 ^td-20260101-aaaaaa\n';

async function lab(t) {
  const cwd = await makeTempDir('dsh-m2-bind-');
  t.after(() => cleanupDir(cwd));
  const vault = path.join(cwd, '库 A');
  const home = path.join(cwd, '配置');
  const cfg = path.join(home, 'user.json');
  const env = { ...process.env, DSH_HOME: home, DSH_OBSIDIAN_TODO_CONFIG: cfg };
  delete env.DSH_OBSIDIAN_TODO_FILE;
  delete env.DSH_TODO_SETUP_GUI_SIMULATE;
  await fs.mkdir(vault);
  const a = path.join(vault, '清单.md');
  await fs.writeFile(a, note);
  async function cli(entry, args, success = true) {
    const file = fileURLToPath(new URL(`../src/cli/${entry}.js`, import.meta.url));
    const call = invoke(process.execPath, [file, ...args, '--json'], { env, cwd, windowsHide: true });
    if (!success) {
      await assert.rejects(call, (error) => error.code === 1 || error.code === 2);
      return;
    }
    const { stdout } = await call;
    return JSON.parse(stdout);
  }
  const setup = (args, ok) => cli('setup', args, ok);
  const todo = (args, ok) => cli('index', args, ok);
  return { cwd, vault, cfg, env, a, setup, todo };
}

test('M2: .md is case-insensitive; a text file or a managed backup is not a setup target', async (t) => {
  const { cwd, vault, cfg, setup } = await lab(t);
  await setup(['--vault', vault, '--note', '大写.MD', '--init']);
  const before = await fs.readFile(cfg);
  const text = path.join(cwd, '普通.txt');
  await fs.writeFile(text, note);
  const backup = path.join(vault, '.dsh-todo-backups', '旧备份.md');
  await fs.mkdir(path.dirname(backup));
  await fs.writeFile(backup, note);
  await setup(['--file', text], false);
  await setup(['--file', backup], false);
  await setup(['--vault', vault, '--note', '误填.json', '--init'], false);
  assert.deepEqual(await fs.readFile(cfg), before);
  await assert.rejects(fs.stat(path.join(vault, '误填.json')), { code: 'ENOENT' });
  assert.equal(await fs.readFile(text, 'utf8'), note);
});

test('M2: a custom default note stays in the vault, including the --init path', async (t) => {
  const { cwd, vault, cfg, setup } = await lab(t);
  const first = await setup(['--vault', vault, '--default-note', '便览/自选.md', '--init']);
  assert.equal(first.noteFile, path.join(vault, '便览/自选.md'));
  const before = await fs.readFile(cfg);
  const outside = path.join(cwd, '库外.md');
  for (const name of ['../库外.md', outside, 'bad.txt', ' ']) {
    await setup(['--vault', vault, '--default-note', name, '--init'], false);
    assert.deepEqual(await fs.readFile(cfg), before);
  }
  await assert.rejects(fs.access(outside), { code: 'ENOENT' });
});

test('M2: an in-vault name beginning with two dots is not a parent traversal', async (t) => {
  const { vault, setup } = await lab(t);
  const out = await setup(['--vault', vault, '--note', '..我的清单.md', '--init']);
  assert.equal(out.noteFile, path.join(vault, '..我的清单.md'));
});

test('M2: a relative selection must not escape through a directory alias, even for a new file', async (t) => {
  const { cwd, vault, cfg, setup, a } = await lab(t);
  const elsewhere = path.join(cwd, '库外');
  await fs.mkdir(elsewhere);
  await fs.writeFile(path.join(elsewhere, '已有.md'), note);
  await fs.symlink(elsewhere, path.join(vault, '映射'), process.platform === 'win32' ? 'junction' : 'dir');
  await setup(['--file', a]);
  const before = await fs.readFile(cfg);
  await setup(['--vault', vault, '--note', '映射/已有.md'], false);
  await setup(['--vault', vault, '--note', '映射/深层/新建.md', '--init'], false);
  assert.deepEqual(await fs.readFile(cfg), before);
  await assert.rejects(fs.access(path.join(elsewhere, '深层')), { code: 'ENOENT' });
  // A separately chosen absolute file remains a supported explicit binding.
  assert.equal((await setup(['--file', path.join(elsewhere, '已有.md')])).existed, true);
});

test('M2: invalid default and parent-relative saved note cannot resolve outside a vault', async (t) => {
  const { vault } = await lab(t);
  for (const config of [{ defaultNoteName: '../x.md' }, { notePath: '../x.md' }]) {
    assert.throws(() => resolveTodoConfig({ vaultPath: vault, ...config }, {}), { code: 'VALIDATION_ERROR' });
  }
});

test('M2: read-only CLI status uses the saved destination, policy, and stable note key', async (t) => {
  const { cfg, vault, cwd, setup, todo } = await lab(t);
  const first = await setup(['--vault', vault, '--note', '清单.md', '--backup-dir', './集中', '--backup-retention', '2']);
  const root = path.join(cwd, '集中');
  assert.equal(first.config.backupDir, root);
  assert.equal(first.config.backupRetention, 2);
  const before = await fs.readFile(cfg);
  const shown = await setup(['--show']);
  const empty = await todo(['backups', '--bound']);
  assert.equal(empty.noteKey, shown.noteKey);
  assert.match(shown.noteKey, /^[a-f0-9]{10}$/);
  assert.equal(empty.backups.retention, 2);
  assert.equal(empty.backups.count, 0);
  assert.equal(empty.backups.storage, 'custom');
  assert.equal(path.dirname(empty.backupDirectory), root);
  assert.equal(shown.backupDirectory, empty.backupDirectory);
  await assert.rejects(fs.access(root), { code: 'ENOENT' });
  assert.deepEqual(await fs.readFile(cfg), before);
});

test('M2: --bound mutations and undo use exactly the same backup chain as explicit CLI options', async (t) => {
  const { a, cwd, setup, todo } = await lab(t);
  const root = path.join(cwd, 'history');
  await setup(['--file', a, '--backup-dir', root, '--backup-retention', '2']);
  const added = await todo(['add', '新增', '--bound']);
  await todo(['edit', added.task.id, '--title', '改名', '--bound']);
  await todo(['done', added.task.id, '--bound']);
  const bound = await todo(['backups', '--bound']);
  const other = await todo(['backups', '--file', a, '--backup-dir', root, '--backup-retention', '2']);
  assert.deepEqual(bound.backups, other.backups);
  assert.equal(bound.backups.status, 'ready');
  assert.equal(other.backups.count, 2);
  await todo(['undo', '--last', '--bound']);
  const reopened = await todo(['show', added.task.id, '--bound']);
  assert.equal(reopened.task.completed, false);
  await todo(['undo', '--last', '--file', a, '--backup-dir', root]);
  assert.equal((await todo(['backups', '--bound'])).backups.count, 0);
  await todo(['undo', '--last', '--bound'], false);
  assert.equal((await todo(['show', added.task.id, '--bound'])).task.title, '新增');
});

test('M2: setup can reset backup policy without migrating or deleting old data', async (t) => {
  const { a, setup, todo } = await lab(t);
  await setup(['--file', a]);
  await setup(['--backup-dir', '共享', '--backup-retention', '1']);
  await todo(['add', '测试', '--bound']);
  const custom = await todo(['backups', '--bound']);
  const files = await fs.readdir(custom.backupDirectory);
  const reset = await setup(['--default-backups']);
  assert.equal(reset.config.notePath, a);
  assert.equal(reset.config.backupDir, undefined);
  assert.equal(reset.config.backupRetention, undefined);
  const current = await todo(['backups', '--bound']);
  assert.equal(current.backups.storage, 'default');
  assert.equal(current.backups.retention, 20);
  assert.equal(current.backups.count, 0);
  assert.deepEqual(await fs.readdir(custom.backupDirectory), files);
});

test('M2: a saved default name is honored by CLI but cannot override an explicit selection', async (t) => {
  const { setup, vault, a } = await lab(t);
  await setup(['--vault', vault, '--default-note', '自定义.md', '--init']);
  const chosen = await setup(['--vault', vault, '--note', '清单.md']);
  assert.equal(chosen.noteFile, a);
  assert.equal((await setup(['--vault', vault])).noteFile, path.join(vault, '自定义.md'));
});

test('M2: invalid backup policy and ambiguous CLI combinations fail before any mutation', async (t) => {
  const { a, cfg, vault, todo, setup } = await lab(t);
  await setup(['--file', a]);
  const before = await fs.readFile(cfg);
  for (const value of ['-1', '1.5', '1001', 'NaN', '']) {
    await setup(['--backup-retention', value], false);
  }
  await setup(['--backup-dir', a], false);
  await setup(['--backup-dir', vault, '--default-backups'], false);
  await setup(['--show', '--file', a], false);
  await todo(['add', '错误', '--bound', '--file', a], false);
  await todo(['add', '错误', '--file', a, '--backup-retention', '-1'], false);
  await todo(['add', '错误'], false);
  assert.equal(await fs.readFile(a, 'utf8'), note);
  assert.deepEqual(await fs.readFile(cfg), before);
});

test('M2: --bound never falls back to an unrelated environment file or creates a config', async (t) => {
  const { a, env, cfg, todo } = await lab(t);
  env.DSH_OBSIDIAN_TODO_FILE = a;
  await todo(['add', '旧窗口', '--bound'], false);
  assert.equal(await fs.readFile(a, 'utf8'), note);
  await assert.rejects(fs.access(cfg), { code: 'ENOENT' });
});

test('M2: stale configuration writers cannot replace intervening changes, even on first bind', async (t) => {
  const { cfg, env, a } = await lab(t);
  await writeUserConfig({ notePath: a }, env);
  const previous = hashBytes(await fs.readFile(cfg));
  await writeUserConfig({ notePath: a, backupRetention: 7 }, env);
  const expected = await fs.readFile(cfg);
  for (const revision of [previous, null]) {
    await assert.rejects(writeUserConfig({ notePath: 'old.md' }, env, { expectedRevision: revision }), {
      code: 'CONFLICT',
    });
    assert.deepEqual(await fs.readFile(cfg), expected);
  }
  assert.equal(readUserConfig(env).backupRetention, 7);
});

test('M2: two writers holding the same configuration baseline cannot both commit', async (t) => {
  const { cfg, env, a } = await lab(t);
  await writeUserConfig({ notePath: a }, env);
  const expectedRevision = hashBytes(await fs.readFile(cfg));
  const results = await Promise.allSettled([1, 2].map((backupRetention) =>
    writeUserConfig({ notePath: a, backupRetention }, env, { expectedRevision })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected')?.reason.code, 'CONFLICT');
  assert.ok([1, 2].includes(readUserConfig(env).backupRetention));
});

test('M2: the shipped patch must not silently override a saved retention policy', async () => {
  const patch = await fs.readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(patch, /^\s+backupRetention\s*:/m);
  assert.equal(resolveTodoConfig({ backupRetention: 0 }).backupRetention, 0);
  assert.equal(resolveTodoConfig({}).backupRetention, 20);
});

test('M2: a saved binding must not address the contents of a hidden managed backup folder', async (t) => {
  const { vault } = await lab(t);
  assert.throws(
    () => resolveTodoConfig({ vaultPath: vault, notePath: '.dsh-todo-backups/history/old.md' }, {}),
    { code: 'VALIDATION_ERROR' },
  );
});

test('M2: configuration parse errors do not echo the user path', async (t) => {
  const { cfg, env } = await lab(t);
  await fs.mkdir(path.dirname(cfg));
  await fs.writeFile(cfg, '{');
  assert.throws(() => readUserConfig(env), (e) =>
    e.code === 'VALIDATION_ERROR' && !e.message.includes(cfg) && !e.message.includes('user.json'));
  assert.equal(await fs.readFile(cfg, 'utf8'), '{');
});

test('M2: reject a proposed backup root equal to or below a new note before --init', async (t) => {
  const { vault, cfg, setup } = await lab(t);
  const next = path.join(vault, '新绑定.md');
  for (const root of [next, path.join(next, '备份')]) {
    await setup(['--file', next, '--init', '--backup-dir', root], false);
    await assert.rejects(fs.access(next), { code: 'ENOENT' });
    await assert.rejects(fs.access(cfg), { code: 'ENOENT' });
  }
});

test('M2: a missing CLI backup option value cannot swallow the next flag or cause an add', async (t) => {
  const { a, todo } = await lab(t);
  await todo(['add', '不应成功', '--file', a, '--backup-dir'], false);
  assert.equal(await fs.readFile(a, 'utf8'), note);
});

test('M2: managed history via --bound includes sync, mark, reopen, archive and undo', async (t) => {
  const { a, setup, todo } = await lab(t);
  await setup(['--file', a, '--backup-dir', '备份区']);
  await fs.appendFile(a, '- [ ] 需补号\n');
  const id = 'td-20260101-aaaaaa';
  await todo(['sync', '--bound']);
  await todo(['done', id, '--bound']);
  await todo(['undo', id, '--bound']);
  await todo(['remove', id, '--bound']);
  const all = await todo(['backups', '--bound', '--history']);
  assert.equal(all.backups.count, 4);
  assert.equal(all.backups.history.length, 4);
  assert.ok(all.backups.history.every((v) => v.integrity === 'ok'));
  await todo(['undo', '--last', '--bound']);
  assert.equal((await todo(['show', id, '--bound'])).task.archived, false);
  assert.equal((await todo(['backups', '--bound'])).backups.count, 3);
});

test('M2: a previously saved relative backup root is pinned when confirming a binding', async (t) => {
  const { a, cfg, env, cwd, setup } = await lab(t);
  await writeUserConfig({ notePath: a, backupDir: '旧目录' }, env);
  await setup(['--file', a]);
  assert.equal(JSON.parse(await fs.readFile(cfg, 'utf8')).backupDir, path.join(cwd, '旧目录'));
});

test('M2: creation-only config commit can succeed exactly once and is readable', async (t) => {
  const { env, a } = await lab(t);
  const out = await Promise.allSettled([2, 4].map((backupRetention) =>
    writeUserConfig({ notePath: a, backupRetention }, env, { expectedRevision: null })));
  assert.equal(out.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(out.find((r) => r.status === 'rejected').reason.code, 'CONFLICT');
  assert.equal(readUserConfig(env).notePath, a);
});

test('M2: an explicitly vault-local path starting with a literal tilde directory stays in that vault', async (t) => {
  const { vault, setup, env, cwd } = await lab(t);
  env.USERPROFILE = env.HOME = path.join(cwd, '临时家目录');
  await fs.mkdir(env.HOME);
  const selected = await setup(['--vault', vault, '--default-note', './~/literal.md', '--init']);
  assert.equal(selected.noteFile, path.join(vault, '~', 'literal.md'));
  assert.equal((await setup(['--show'])).noteFile, selected.noteFile);
  await assert.rejects(fs.access(path.join(env.HOME, 'literal.md')), { code: 'ENOENT' });
});

test('M2: the common picker commits the promised filename, not an earlier CLI default', async (t) => {
  const { vault, a, env } = await lab(t);
  await writeUserConfig({ vaultPath: vault, notePath: '清单.md', defaultNoteName: '旧名.md' }, env);
  const { bindFromPicker } = await import('../src/binding.js');
  const result = await bindFromPicker(async () => ({ vault, create: true }), { env });
  assert.equal(result.noteFile, path.join(vault, 'DSH待办.md'));
  assert.equal(readUserConfig(env).defaultNoteName, '旧名.md');
  assert.equal(await fs.readFile(a, 'utf8'), note);
  await assert.rejects(fs.access(path.join(vault, '旧名.md')), { code: 'ENOENT' });
});

test('M2: a stale open picker cannot overwrite config or initialize a new target', async (t) => {
  const { vault, env, a } = await lab(t);
  await writeUserConfig({ notePath: a }, env);
  const { bindFromPicker } = await import('../src/binding.js');
  await assert.rejects(
    bindFromPicker(async () => {
      await writeUserConfig({ notePath: a, backupRetention: 3 }, env);
      return { vault, create: true };
    }, { env }),
    { code: 'CONFLICT' },
  );
  assert.equal(readUserConfig(env).backupRetention, 3);
  await assert.rejects(fs.access(path.join(vault, 'DSH待办.md')), { code: 'ENOENT' });
});

test('M2: the picker uses profile policy without copying it into the user config', async (t) => {
  const { vault, env, cwd } = await lab(t);
  const { bindFromPicker } = await import('../src/binding.js');
  const profile = { backupDir: path.join(cwd, '固定根'), backupRetention: 0, maxBodyBytes: 12345 };
  const r = await bindFromPicker(async () => ({ vault, note: '清单.md' }), { env, profile });
  assert.equal(r.effective.backupRetention, 0);
  assert.equal(r.effective.maxBodyBytes, 12345);
  assert.equal(path.dirname(r.backupDirectory), profile.backupDir);
  assert.deepEqual(readUserConfig(env), { vaultPath: vault, notePath: '清单.md' });
  await assert.rejects(fs.access(profile.backupDir), { code: 'ENOENT' });
});
