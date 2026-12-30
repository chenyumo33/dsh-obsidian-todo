import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ARCHIVE_END, ARCHIVE_START, ErrorCodes, addTodoFile, archiveTodoFile, defaultBackupDir,
  hashBytes, initTodoFile, mutateTodoFile, readTodoFile, undoTodoFile, updateTodoFile,
} from '../src/index.js';
import { cleanupDir, FIXED_NOW, makeTempDir, sampleNote } from './helpers.js';

const id = 'td-20260131-aaaaaa';

async function fixture(t) {
  const dir = await makeTempDir('dsh-m1-');
  t.after(() => cleanupDir(dir));
  const file = path.join(dir, '测试.md');
  const original = Buffer.from(sampleNote());
  await fs.writeFile(file, original);
  const backups = async () => {
    try {
      return (await fs.readdir(defaultBackupDir(file))).sort();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return [];
    }
  };
  return { dir, file, original, backups };
}

for (const [label, marker] of [
  ['start', ARCHIVE_START],
  ['end', ARCHIVE_END],
  ['both', `${ARCHIVE_START}\n${ARCHIVE_END}`],
]) {
  test(`M1 X4: ${label} marker in a detail is rejected before changing a file or backup`, async (t) => {
    const { file, original, backups } = await fixture(t);
    const detail = `摘录\n \t${marker}  \n下文`;
    const error = await updateTodoFile(file, id, { detail }).catch((e) => e);
    assert.deepEqual(await fs.readFile(file), original);
    assert.deepEqual(await backups(), []);
    assert.equal(error.code, ErrorCodes.VALIDATION_ERROR);
    const snapshot = await readTodoFile(file);
    assert.equal(snapshot.revision, hashBytes(original));
    assert.equal(snapshot.tasks.length, 2);
  });
}

test('M1 X4: a balanced marker pair in a new task must not claim an archive region', async (t) => {
  const { file, backups } = await fixture(t);
  const plain = '# 正常笔记\n';
  await fs.writeFile(file, plain);
  await assert.rejects(
    addTodoFile(file, { title: '示例', detail: ['内容', ARCHIVE_START, '文字', ARCHIVE_END] }),
    { code: ErrorCodes.VALIDATION_ERROR },
  );
  assert.equal(await fs.readFile(file, 'utf8'), plain);
  assert.deepEqual(await backups(), []);
});

test('M1 X4: inline mention, multiple lines and nested checks are still valid', async (t) => {
  const { file, original } = await fixture(t);
  const detail = `参考：${ARCHIVE_START}\n  - [ ] 子任务\n\n下一步`;
  const changed = await updateTodoFile(file, id, { detail });
  const reread = await readTodoFile(file);
  assert.equal(reread.tasks[0].detail, detail);
  assert.equal(reread.tasks.length, 2);
  assert.equal(reread.archivedTasks.length, 1);
  assert.equal(changed.revision, reread.revision);
  await undoTodoFile(file);
  assert.deepEqual(await fs.readFile(file), original);
});

test('M1: a valid date following an invalid one cannot move out of the title', async (t) => {
  const { file, original, backups } = await fixture(t);
  await assert.rejects(
    addTodoFile(file, { title: '示例 📅 2026-02-30 📅 2026-03-01' }),
    { code: ErrorCodes.VALIDATION_ERROR },
  );
  assert.deepEqual(await fs.readFile(file), original);
  assert.deepEqual(await backups(), []);
  const good = await addTodoFile(file, { title: '保留字面量 📅 2026-02-30' });
  assert.equal(good.task.due, null);
  assert.equal(good.tasks.find((task) => task.id === good.task.id).title, good.task.title);
});

test('M1: a non-round-trippable detail cannot silently lose indentation on save', async (t) => {
  const { file, original, backups } = await fixture(t);
  await assert.rejects(updateTodoFile(file, id, { detail: '    首行\n      子行' }), {
    code: ErrorCodes.VALIDATION_ERROR,
  });
  assert.deepEqual(await fs.readFile(file), original);
  assert.deepEqual(await backups(), []);
});

test('M1: reject malformed whole-document mutations even outside the task helpers', async (t) => {
  const { file, original, backups } = await fixture(t);
  let reachedRename = false;
  await assert.rejects(
    mutateTodoFile(file, (snap) => ({ text: snap.text + ARCHIVE_END + '\n' }), {
      hooks: { beforeRename: () => { reachedRename = true; } },
    }),
    { code: ErrorCodes.MALFORMED_DOCUMENT },
  );
  assert.equal(reachedRename, false);
  assert.deepEqual(await fs.readFile(file), original);
  assert.deepEqual(await backups(), []);
});

test('M1: invalid initial contents leave no newly created note', async (t) => {
  const { dir } = await fixture(t);
  const file = path.join(dir, '空白.md');
  await assert.rejects(initTodoFile(file, { text: ARCHIVE_START }), { code: ErrorCodes.MALFORMED_DOCUMENT });
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
});

test('M1: late external edits win; clean up temporary file, lock and speculative backup', async (t) => {
  const { dir, file, original, backups } = await fixture(t);
  const external = Buffer.concat([original, Buffer.from('\n外部写入\n')]);
  await assert.rejects(
    updateTodoFile(file, id, { title: '本地编辑' }, {
      baseRevision: hashBytes(original),
      hooks: { beforeRename: () => fs.writeFile(file, external) },
    }),
    { code: ErrorCodes.CONFLICT },
  );
  assert.deepEqual(await fs.readFile(file), external);
  assert.deepEqual(await backups(), []);
  assert.equal((await fs.readdir(dir)).some((name) => name.endsWith('.tmp')), false);
});

test('M1: recheck the source on rename retries, not just before the first attempt', async (t) => {
  const { file, backups } = await fixture(t);
  let tries = 0;
  const fsImpl = {
    ...fs,
    async rename(from, to) {
      if (++tries === 1) {
        await fs.writeFile(file, '其他程序已保存\n');
        throw Object.assign(new Error('sharing violation'), { code: 'EBUSY' });
      }
      await fs.rename(from, to);
    },
  };
  await assert.rejects(addTodoFile(file, { title: '不覆盖' }, { fsImpl }), { code: ErrorCodes.CONFLICT });
  assert.equal(tries, 1);
  assert.equal(await fs.readFile(file, 'utf8'), '其他程序已保存\n');
  assert.deepEqual(await backups(), []);
});

test('M1: late changes also stop undo without consuming its backup', async (t) => {
  const { file, backups } = await fixture(t);
  const saved = await archiveTodoFile(file, id, { now: FIXED_NOW });
  const names = await backups();
  await assert.rejects(
    undoTodoFile(file, {
      baseRevision: saved.revision,
      hooks: { beforeRename: () => fs.writeFile(file, '外部改动，必须保留\n') },
    }),
    { code: ErrorCodes.CONFLICT },
  );
  assert.equal(await fs.readFile(file, 'utf8'), '外部改动，必须保留\n');
  assert.deepEqual(await backups(), names);
});

test('M1 X1: generic undo must not skip a newer write to find an old matching hash', async (t) => {
  const { file, backups } = await fixture(t);
  const first = await updateTodoFile(file, id, { title: '第一个写操作' });
  await updateTodoFile(file, id, { title: '第二个写操作' });
  const names = await backups();
  await fs.writeFile(file, first.text);
  await assert.rejects(undoTodoFile(file, { baseRevision: first.revision }), { code: ErrorCodes.CONFLICT });
  assert.equal(await fs.readFile(file, 'utf8'), first.text);
  assert.deepEqual(await backups(), names);
});

for (const kind of ['lock', 'backup', 'temporary']) {
  test(`M1: a failed ${kind} write leaves the prior archive and undo usable`, async (t) => {
    const { dir, file, original, backups } = await fixture(t);
    const saved = await archiveTodoFile(file, id, { now: FIXED_NOW });
    const names = await backups();
    const fsImpl = {
      ...fs,
      async open(name, flags, mode) {
        const handle = await fs.open(name, flags, mode);
        const role = path.basename(name) === 'lock' ? 'lock' : name.endsWith('.md') ? 'backup' : 'temporary';
        if (flags === 'wx' && role === kind) {
          handle.writeFile = async () => {
            await handle.write('partial');
            throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
          };
        }
        return handle;
      },
    };
    await assert.rejects(addTodoFile(file, { title: '不应提交' }, { fsImpl }), { code: ErrorCodes.IO_ERROR });
    assert.equal(await fs.readFile(file, 'utf8'), saved.text);
    assert.deepEqual(await backups(), names);
    assert.equal((await fs.readdir(dir)).some((name) => name.endsWith('.tmp')), false);
    await undoTodoFile(file, { baseRevision: saved.revision, undoId: saved.undoId });
    assert.deepEqual(await fs.readFile(file), original);
  });
}

test('M1: failure to create a staging file must not unlink a file owned by someone else', async (t) => {
  const { dir, file, backups, original } = await fixture(t);
  const pending = path.join(dir, `.${path.basename(file)}.${process.pid}.000000000000.tmp`);
  await fs.writeFile(pending, '已有文件');
  await assert.rejects(addTodoFile(file, { title: '不覆盖' }, { randomBytes: (n) => Buffer.alloc(n) }), {
    code: ErrorCodes.IO_ERROR,
  });
  assert.deepEqual(await fs.readFile(file), original);
  assert.equal(await fs.readFile(pending, 'utf8'), '已有文件');
  assert.deepEqual(await backups(), []);
});

test('M1: another file cannot consume a specific undo id even in a shared backup directory', async (t) => {
  const { dir, file, original } = await fixture(t);
  const other = path.join(dir, '乙.md');
  const backupDir = path.join(dir, '自定义备份');
  const removed = await archiveTodoFile(file, id, { now: FIXED_NOW, backupDir });
  await fs.writeFile(other, removed.text);
  const intent = { backupDir, undoId: removed.undoId, baseRevision: removed.revision };
  await assert.rejects(undoTodoFile(other, intent), { code: ErrorCodes.CONFLICT });
  assert.equal(await fs.readFile(other, 'utf8'), removed.text);
  await undoTodoFile(file, intent);
  assert.deepEqual(await fs.readFile(file), original);
});

test('M1 X3: a header-only update retains the exact bytes of an externally indented detail', async (t) => {
  const { file } = await fixture(t);
  const raw = `- [ ] 旧标题 ^${id}\n\t从外部编辑器复制  \n\t   子行\n\n## 普通段落\n`;
  await fs.writeFile(file, raw);
  const result = await updateTodoFile(file, id, { title: '新标题' });
  assert.equal(result.text, raw.replace('旧标题', '新标题'));
  assert.equal(await fs.readFile(file, 'utf8'), result.text);
});

test('M1 X3: a detail-only update leaves existing header spacing and tag order untouched', async (t) => {
  const { file } = await fixture(t);
  const raw = `- [X]  双  空格 📅 2026-01-31 ⏫ ^${id}  \n  旧详情\n`;
  await fs.writeFile(file, raw);
  const result = await updateTodoFile(file, id, { detail: '新详情' });
  assert.equal(result.text, raw.replace('旧详情', '新详情'));
  const clear = await updateTodoFile(file, id, { detail: null });
  assert.equal(clear.text, raw.split('\n')[0] + '\n');
  await undoTodoFile(file);
  assert.equal(await fs.readFile(file, 'utf8'), result.text);
});

test('M1: a failed initialization cannot leave a partial file or remove a pre-existing one', async (t) => {
  const { dir, file, original } = await fixture(t);
  const next = path.join(dir, '新清单.md');
  const fsImpl = {
    ...fs,
    async open(name, flags, mode) {
      const handle = await fs.open(name, flags, mode);
      if (flags === 'wx') {
        handle.sync = async () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); };
      }
      return handle;
    },
  };
  await assert.rejects(initTodoFile(next, { fsImpl }), { code: ErrorCodes.IO_ERROR });
  await assert.rejects(fs.stat(next), { code: 'ENOENT' });
  await assert.rejects(initTodoFile(file, { fsImpl }), { code: ErrorCodes.ALREADY_EXISTS });
  assert.deepEqual(await fs.readFile(file), original);
});

test('M1: a Uint8Array randomness provider still creates a restorable backup', async (t) => {
  const { file, original } = await fixture(t);
  const saved = await addTodoFile(file, { title: '随机输入' }, {
    randomBytes: (size) => new Uint8Array(size).fill(7), now: FIXED_NOW,
  });
  await undoTodoFile(file, { baseRevision: saved.revision, undoId: saved.undoId });
  assert.deepEqual(await fs.readFile(file), original);
});
