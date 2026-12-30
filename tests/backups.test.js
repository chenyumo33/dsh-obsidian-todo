import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as todo from '../src/index.js';
import { cleanupDir, makeTempDir, FIXED_NOW } from './helpers.js';

const id = 'td-20260101-aaaaaa';
const text = (title) => `# 清单\n\n- [ ] ${title} ^${id}\n`;

async function fixture(t) {
  const dir = await makeTempDir('dsh-m2-backup-');
  t.after(() => cleanupDir(dir));
  const a = path.join(dir, '甲库', '同名.md');
  const b = path.join(dir, '乙库', '同名.md');
  await Promise.all([a, b].map((p) => fs.mkdir(path.dirname(p))));
  await fs.writeFile(a, text('甲'));
  await fs.writeFile(b, text('共同'));
  const root = path.join(dir, '集中备份');
  const opt = { backupDir: root, now: FIXED_NOW };
  const edit = (file, title, retention = 20) =>
    todo.updateTodoFile(file, id, { title }, { ...opt, backupRetention: retention });
  const info = (file) => {
    assert.equal(typeof todo.inspectTodoBackups, 'function', 'backup status must be callable without mutating a note');
    return todo.inspectTodoBackups(file, opt);
  };
  return { dir, a, b, root, opt, edit, info };
}

test('M2: same root, name and bytes never allow a generic undo from the other file', async (t) => {
  const { a, b, opt, edit } = await fixture(t);
  const saved = await edit(a, '共同');
  const untouched = await fs.readFile(b);
  assert.equal(saved.revision, todo.hashBytes(untouched));
  await assert.rejects(todo.undoTodoFile(b, opt), { code: 'UNDO_UNAVAILABLE' });
  assert.deepEqual(await fs.readFile(b), untouched);
  await todo.undoTodoFile(a, opt);
  assert.equal(await fs.readFile(a, 'utf8'), text('甲'));
});

test('M2: shared root has independent stacks, including interleaved operations', async (t) => {
  const { a, b, root, opt, edit } = await fixture(t);
  const first = await edit(a, '甲一');
  const second = await edit(b, '乙一');
  const later = await edit(a, '甲二');
  assert.notEqual(path.dirname(first.backupPath), path.dirname(second.backupPath));
  assert.equal(path.dirname(later.backupPath), path.dirname(first.backupPath));
  assert.equal(path.dirname(path.dirname(first.backupPath)), root);
  await todo.undoTodoFile(b, { ...opt, undoId: second.undoId });
  assert.equal(await fs.readFile(b, 'utf8'), text('共同'));
  await todo.undoTodoFile(a, opt);
  await todo.undoTodoFile(a, opt);
  assert.equal(await fs.readFile(a, 'utf8'), text('甲'));
});

for (const limit of [0, 1, 2]) {
  test(`M2: retention ${limit} for B does not prune A in the same root`, async (t) => {
    const { a, b, opt, edit } = await fixture(t);
    const first = await edit(a, '甲一', 2);
    const second = await edit(a, '甲二', 2);
    for (let n = 1; n <= 4; n++) await edit(b, '乙' + n, limit);
    assert.equal(await fs.readFile(first.backupPath, 'utf8'), text('甲'));
    assert.equal(await fs.readFile(second.backupPath, 'utf8'), text('甲一'));
    await todo.undoTodoFile(a, opt);
    await todo.undoTodoFile(a, opt);
    assert.equal(await fs.readFile(a, 'utf8'), text('甲'));
    for (let n = 0; n < limit; n++) await todo.undoTodoFile(b, opt);
    await assert.rejects(todo.undoTodoFile(b, opt), { code: 'UNDO_UNAVAILABLE' });
    assert.equal(await fs.readFile(b, 'utf8'), text('乙' + (4 - limit)));
  });
}

test('M2: old flat files remain unclaimed, even if the after hash matches', async (t) => {
  const { a, b, root, opt, edit, info } = await fixture(t);
  await fs.mkdir(root);
  const prior = Buffer.from(text('未归属'));
  const after = todo.hashBytes(await fs.readFile(a));
  const name = `1790000000000-deadbeef-${todo.hashBytes(prior)}-${after}.md`;
  const legacy = path.join(root, name);
  await fs.writeFile(legacy, prior);
  await fs.writeFile(path.join(root, '普通文档.md'), '不动');
  await assert.rejects(todo.undoTodoFile(a, opt), { code: 'UNDO_UNAVAILABLE' });
  await edit(b, '乙变更', 0);
  assert.deepEqual(await fs.readFile(legacy), prior);
  assert.equal(await fs.readFile(path.join(root, '普通文档.md'), 'utf8'), '不动');
  const meta = await info(a);
  assert.equal(meta.count, 0);
  assert.equal(meta.legacyCount, 1);
  assert.equal(meta.status, 'empty');
});

test('M2: even retention zero leaves old flat history and unrelated files intact', async (t) => {
  const { a, root, edit } = await fixture(t);
  await fs.mkdir(root);
  const legacy = path.join(root, `1790000000000-00000000-${'0'.repeat(64)}-${'1'.repeat(64)}.md`);
  await fs.writeFile(legacy, '故意保留');
  await edit(a, '只清理新分区', 0);
  assert.equal(await fs.readFile(legacy, 'utf8'), '故意保留');
});

test('M2: default backup directories and existing history remain usable', async (t) => {
  const { a } = await fixture(t);
  const dir = todo.defaultBackupDir(a);
  const previous = Buffer.from(text('历史'));
  const current = todo.hashBytes(await fs.readFile(a));
  await fs.mkdir(dir, { recursive: true });
  const name = `1790000000000-1234abcd-${todo.hashBytes(previous)}-${current}.md`;
  await fs.writeFile(path.join(dir, name), previous);
  await todo.undoTodoFile(a);
  assert.deepEqual(await fs.readFile(a), previous);
});

test('M2: inspection is read-only, including a missing backup directory and missing IDs', async (t) => {
  const { a, root, info } = await fixture(t);
  await fs.writeFile(a, '- [ ] 别帮我补号\n');
  const before = await fs.readFile(a);
  const meta = await info(a);
  assert.equal(meta.count, 0);
  assert.equal(meta.status, 'empty');
  assert.equal(meta.storage, 'custom');
  assert.equal(meta.retention, 20);
  assert.equal(meta.latestAt, null);
  assert.equal(meta.revision, todo.hashBytes(before));
  assert.deepEqual(await fs.readFile(a), before);
  await assert.rejects(fs.access(root), { code: 'ENOENT' });
  await assert.rejects(fs.access(todo.defaultBackupDir(a)), { code: 'ENOENT' });
});

test('M2: status distinguishes ready, diverged, damaged and empty without consuming a backup', async (t) => {
  const { a, opt, edit, info } = await fixture(t);
  const saved = await edit(a, '已改');
  const before = await fs.readFile(saved.backupPath);
  const good = await info(a);
  assert.equal(good.status, 'ready');
  assert.equal(good.count, 1);
  assert.ok(Number.isFinite(Date.parse(good.latestAt)));
  await fs.appendFile(a, '外部一行\n');
  assert.equal((await info(a)).status, 'diverged');
  await fs.writeFile(a, saved.text);
  await fs.writeFile(saved.backupPath, '损坏');
  assert.equal((await info(a)).status, 'damaged');
  assert.equal(await fs.readFile(a, 'utf8'), saved.text);
  await fs.writeFile(saved.backupPath, before);
  await todo.undoTodoFile(a, opt);
  assert.equal((await info(a)).status, 'empty');
});

test('M2: changing the backup root does not bypass the source write lock', async (t) => {
  const { a, opt } = await fixture(t);
  const lockDir = todo.defaultBackupDir(a);
  await fs.mkdir(lockDir, { recursive: true });
  await fs.writeFile(path.join(lockDir, 'lock'), 'busy');
  await assert.rejects(todo.updateTodoFile(a, id, { title: '不应写入' }, { ...opt, lockTimeoutMs: 25 }), {
    code: 'LOCK_TIMEOUT',
  });
  assert.equal(await fs.readFile(a, 'utf8'), text('甲'));
});

test('M2: a directory alias cannot split the same file into two undo histories', async (t) => {
  const { a, dir } = await fixture(t);
  const alias = path.join(dir, '库入口');
  await fs.symlink(path.dirname(a), alias, process.platform === 'win32' ? 'junction' : 'dir');
  const via = path.join(alias, path.basename(a));
  const saved = await todo.updateTodoFile(via, id, { title: '别名' });
  await todo.undoTodoFile(a, { undoId: saved.undoId });
  assert.equal(await fs.readFile(a, 'utf8'), text('甲'));
});

test('M2: a corrupt backup does not count as ready just because the filename matches', async (t) => {
  const { a, info, opt, edit } = await fixture(t);
  const saved = await edit(a, '更新');
  const malformed = Buffer.from('<!-- dsh-todo:archive:start -->\n');
  const name = path.basename(saved.backupPath).replace(todo.hashBytes(text('甲')), todo.hashBytes(malformed));
  const renamed = path.join(path.dirname(saved.backupPath), name);
  await fs.rename(saved.backupPath, renamed);
  await fs.writeFile(renamed, malformed);
  assert.equal((await info(a)).status, 'damaged');
  await assert.rejects(todo.undoTodoFile(a, opt));
  assert.equal(await fs.readFile(a, 'utf8'), saved.text);
});

test('M2: invalid retention never silently clears an existing chain', async (t) => {
  const { a, edit } = await fixture(t);
  const saved = await edit(a, '正常');
  for (const value of [-1, 1.5, NaN, '0', 1001]) {
    await assert.rejects(edit(a, '错误', value), { code: 'VALIDATION_ERROR' });
    assert.equal(await fs.readFile(a, 'utf8'), saved.text);
    assert.equal(await fs.readFile(saved.backupPath, 'utf8'), text('甲'));
  }
});

test('M2: missing source keeps read-only history discoverable but creates nothing', async (t) => {
  const { a, info, edit } = await fixture(t);
  const result = await edit(a, '新内容');
  const prior = await fs.readFile(result.backupPath);
  await fs.rename(a, a + '.moved');
  const meta = await info(a);
  assert.equal(meta.status, 'missing');
  assert.equal(meta.revision, null);
  assert.equal(meta.count, 1);
  assert.equal(meta.latestAt.endsWith('Z'), true);
  await assert.rejects(fs.access(a), { code: 'ENOENT' });
  assert.deepEqual(await fs.readFile(result.backupPath), prior);
});

test('M2: explicit history inspects all managed versions newest first, without returning text', async (t) => {
  const { a, info, opt, edit } = await fixture(t);
  const old = await edit(a, '重要正文一');
  const fresh = await edit(a, '重要正文二');
  await fs.writeFile(old.backupPath, '人为损坏');
  const latest = await info(a);
  assert.equal(latest.status, 'ready');
  assert.equal(latest.history, undefined);
  const meta = await todo.inspectTodoBackups(a, { ...opt, includeHistory: true });
  assert.deepEqual(meta.history.map((v) => v.name), [fresh, old].map((r) => path.basename(r.backupPath)));
  assert.deepEqual(meta.history.map((v) => v.integrity), ['ok', 'damaged']);
  assert.equal(meta.history[0].bytes, Buffer.byteLength(text('重要正文一')));
  assert.doesNotMatch(JSON.stringify(meta), /重要正文|人为损坏/);
  assert.equal(await fs.readFile(old.backupPath, 'utf8'), '人为损坏');
  assert.equal(await fs.readFile(a, 'utf8'), text('重要正文二'));
});

test('M2: refuse a shared root whose partition has been redirected into another note', async (t) => {
  const { a, b, edit, opt } = await fixture(t);
  const first = await edit(a, '甲一');
  const second = await edit(b, '乙一');
  const aDir = path.dirname(first.backupPath);
  const bDir = path.dirname(second.backupPath);
  assert.notEqual(aDir, bDir);
  await fs.rename(bDir, bDir + '-original');
  await fs.symlink(aDir, bDir, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(edit(b, '不应落盘', 0), { code: 'IO_ERROR' });
  await assert.rejects(todo.undoTodoFile(b, opt), { code: 'IO_ERROR' });
  assert.equal(await fs.readFile(first.backupPath, 'utf8'), text('甲'));
  assert.equal(await fs.readFile(b, 'utf8'), text('乙一'));
});

test('M2: an old lock owner must not unlink the next writer’s lock', async (t) => {
  const { a, opt } = await fixture(t);
  const lock = path.join(todo.defaultBackupDir(a), 'lock');
  const replacement = 'a new owner';
  await assert.rejects(todo.updateTodoFile(a, id, { title: '暂缓' }, {
    ...opt,
    hooks: { beforeRename: async () => {
      await fs.writeFile(lock, replacement);
      throw new Error('owner changed');
    } },
  }));
  assert.equal(await fs.readFile(lock, 'utf8'), replacement);
  assert.equal(await fs.readFile(a, 'utf8'), text('甲'));
});

test('M2: a redirected partition or changed lock cannot be used during the final swap', async (t) => {
  const { a, opt } = await fixture(t);
  const lock = path.join(todo.defaultBackupDir(a), 'lock');
  await assert.rejects(todo.updateTodoFile(a, id, { title: '无锁写入' }, {
    ...opt,
    hooks: { beforeRename: () => fs.writeFile(lock, 'a different owner') },
  }), { code: 'CONFLICT' });
  assert.equal(await fs.readFile(a, 'utf8'), text('甲'));
  assert.equal(await fs.readFile(lock, 'utf8'), 'a different owner');
});

for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
  test(`M2: short-lived ${code} while opening a handed-off lock is retried before a write`, async (t) => {
    const { a, opt, info } = await fixture(t);
    let opens = 0;
    const fsImpl = {
      ...fs,
      async open(name, flags, mode) {
        if (path.basename(name) === 'lock' && flags === 'wx' && ++opens < 3) {
          throw Object.assign(new Error('previous lock pending removal'), { code, syscall: 'open' });
        }
        return fs.open(name, flags, mode);
      },
    };
    const result = await todo.updateTodoFile(a, id, { title: '只写一次' }, { ...opt, fsImpl });
    assert.equal(opens, 3);
    assert.equal(result.changed, true);
    assert.equal((await info(a)).count, 1);
    assert.equal(await fs.readFile(a, 'utf8'), text('只写一次'));
  });
}

test('M2: actual persistent lock permission failures stay bounded and never write', async (t) => {
  const { a, opt, root } = await fixture(t);
  let calls = 0;
  const fsImpl = {
    ...fs,
    async open(name, flags, mode) {
      if (path.basename(name) === 'lock' && flags === 'wx') {
        calls++;
        throw Object.assign(new Error('permission denied'), { code: 'EACCES', syscall: 'open' });
      }
      return fs.open(name, flags, mode);
    },
  };
  await assert.rejects(todo.updateTodoFile(a, id, { title: '未授权' }, { ...opt, fsImpl }), { code: 'IO_ERROR' });
  assert.ok(calls >= 1 && calls <= 8);
  assert.equal(await fs.readFile(a, 'utf8'), text('甲'));
  await assert.rejects(fs.access(root), { code: 'ENOENT' });
});

test('M2: transient lock release failure is retried; no leftover lock after commit', async (t) => {
  const { a, opt } = await fixture(t);
  let attempts = 0;
  const fsImpl = {
    ...fs,
    async unlink(name) {
      if (path.basename(name) === 'lock' && ++attempts === 1) {
        throw Object.assign(new Error('busy'), { code: 'EBUSY', syscall: 'unlink' });
      }
      return fs.unlink(name);
    },
  };
  const changed = await todo.updateTodoFile(a, id, { title: '提交成功' }, { ...opt, fsImpl });
  assert.equal(changed.changed, true);
  assert.equal(attempts, 2);
  await assert.rejects(fs.access(path.join(todo.defaultBackupDir(a), 'lock')), { code: 'ENOENT' });
});

test('M2: a successor lock survives an interrupted release and is not deleted on retry', async (t) => {
  const { a, opt } = await fixture(t);
  let attempts = 0;
  const fsImpl = {
    ...fs,
    async unlink(name) {
      if (path.basename(name) === 'lock' && ++attempts === 1) {
        await fs.writeFile(name, '第二个持有者');
        throw Object.assign(new Error('lock replaced'), { code: 'EPERM', syscall: 'unlink' });
      }
      return fs.unlink(name);
    },
  };
  await todo.updateTodoFile(a, id, { title: '第一次提交' }, { ...opt, fsImpl });
  assert.equal(attempts, 1);
  assert.equal(await fs.readFile(path.join(todo.defaultBackupDir(a), 'lock'), 'utf8'), '第二个持有者');
});
