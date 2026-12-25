import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ErrorCodes,
  TodoError,
  addTodoFile,
  archiveTodoFile,
  defaultBackupDir,
  ensureTodoIdsFile,
  hashBytes,
  initTodoFile,
  listTodosFile,
  parseDocument,
  readTodoFile,
  toggleTodoFile,
  undoTodoFile,
  updateTodoFile,
  watchTodoFile,
} from '../src/index.js';
import * as fsp from 'node:fs/promises';
import { FIXED_NOW, cleanupDir, makeTempDir, waitFor } from './helpers.js';

async function withTemp(t, prefix) {
  const dir = await makeTempDir(prefix);
  t.after(async () => cleanupDir(dir));
  return dir;
}

async function backupMdFiles(file) {
  const dir = defaultBackupDir(file);
  try {
    const names = await fs.readdir(dir);
    return names.filter((name) => name.endsWith('.md'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function catchTodo(fn, code) {
  assert.throws(fn, (error) => error instanceof TodoError && error.code === code);
}

async function rejectsTodo(promise, code) {
  await assert.rejects(promise, (error) => error instanceof TodoError && error.code === code);
}

test('initTodoFile creates UTF-8 no-BOM LF file and never overwrites', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-init-');
  const file = path.join(dir, 'nested', '我的待办.md');
  const snapshot = await initTodoFile(file);
  assert.equal(snapshot.tasks.length, 0);
  assert.equal(snapshot.archivedTasks.length, 0);
  assert.equal(snapshot.issues.length, 0);
  assert.equal(snapshot.trailingNewline, true);
  const bytes = await fs.readFile(file);
  assert.equal(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf, false);
  assert.equal(bytes.includes(0x0d), false);
  assert.equal(bytes.equals(Buffer.from(snapshot.text, 'utf8')), true);
  assert.equal(snapshot.revision, hashBytes(bytes));
  const again = await readTodoFile(file);
  assert.equal(again.revision, snapshot.revision);
  await rejectsTodo(initTodoFile(file), ErrorCodes.ALREADY_EXISTS);
  assert.equal((await readTodoFile(file)).revision, snapshot.revision);
});

test('readTodoFile rejects BOM, CRLF, invalid UTF-8 and missing files', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-badbytes-');
  const file = path.join(dir, 'bad.md');
  await fs.writeFile(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('- [ ] x\n')]));
  await rejectsTodo(readTodoFile(file), ErrorCodes.UNSUPPORTED_ENCODING);
  await fs.writeFile(file, '- [ ] x\r\n');
  await rejectsTodo(readTodoFile(file), ErrorCodes.UNSUPPORTED_LINE_ENDING);
  await fs.writeFile(file, Buffer.from([0xff, 0xfe, 0x00, 0x41]));
  await rejectsTodo(readTodoFile(file), ErrorCodes.UNSUPPORTED_ENCODING);
  await fs.writeFile(file, '- [ ] x\u0000y\n');
  await rejectsTodo(readTodoFile(file), ErrorCodes.UNSUPPORTED_ENCODING);
  await rejectsTodo(readTodoFile(path.join(dir, 'missing.md')), ErrorCodes.NOT_FOUND);
});

test('file-level add/update/toggle/archive persist changes and write backups', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-ops-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const added = await addTodoFile(
    file,
    { title: '写周报', detail: '第一行\n- 子项', scheduled: '2026-01-31', due: '2026-02-02', priority: 'high' },
    { now: FIXED_NOW },
  );
  assert.equal(added.changed, true);
  assert.equal(added.task.title, '写周报');
  assert.equal(added.tasks.length, 1);
  assert.equal((await backupMdFiles(file)).length, 1);

  const updated = await updateTodoFile(
    file,
    added.task.id,
    { detail: '改后的详情', due: '2026-02-03', priority: 'highest' },
    { baseRevision: added.revision, now: FIXED_NOW },
  );
  assert.equal(updated.changed, true);
  assert.equal(updated.tasks[0].detail, '改后的详情');
  assert.equal(updated.tasks[0].priority, 'highest');
  assert.equal(updated.tasks[0].due, '2026-02-03');
  assert.equal(updated.revision, hashBytes(await fs.readFile(file)));

  const toggled = await toggleTodoFile(file, added.task.id, { completed: true, baseRevision: updated.revision, now: FIXED_NOW });
  assert.equal(toggled.tasks[0].completed, true);
  assert.equal(toggled.tasks[0].done, '2026-01-31');

  const archived = await archiveTodoFile(file, added.task.id, { baseRevision: toggled.revision, now: FIXED_NOW });
  assert.equal(archived.tasks.length, 0);
  assert.equal(archived.archivedTasks.length, 1);
  assert.equal(archived.archivedTasks[0].archived, true);
  assert.equal(archived.task.archived, true);
  assert.equal((await backupMdFiles(file)).length, 4);
  const bytes = await fs.readFile(file);
  assert.equal(bytes.includes(0x0d), false);
  const onDisk = parseDocument(bytes.toString('utf8'));
  assert.equal(onDisk.tasks.length, 0);
  assert.equal(onDisk.archivedTasks.length, 1);
  assert.equal(archived.revision, hashBytes(bytes));
});

test('stale baseRevision is rejected without touching file or backups; fresh revision succeeds', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-cas-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const base = await readTodoFile(file);
  const first = await addTodoFile(file, { title: '第一条' }, { baseRevision: base.revision });
  const bytesAfterFirst = await fs.readFile(file);
  const backupsAfterFirst = await backupMdFiles(file);
  await rejectsTodo(
    addTodoFile(file, { title: '陈旧写入' }, { baseRevision: base.revision }),
    ErrorCodes.CONFLICT,
  );
  assert.equal((await fs.readFile(file)).equals(bytesAfterFirst), true);
  assert.deepEqual(await backupMdFiles(file), backupsAfterFirst);
  const second = await addTodoFile(file, { title: '第二条' }, { baseRevision: first.revision });
  assert.equal(second.tasks.length, 2);
  await rejectsTodo(addTodoFile(file, { title: '坏 revision' }, { baseRevision: 123 }), ErrorCodes.VALIDATION_ERROR);
});

test('external edits conflict with stale mutations and are never overwritten', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-external-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const base = await readTodoFile(file);
  const externalText = `${base.text}- [ ] 外部编辑器添加 📅 2026-02-01 ^td-20260201-abcdef\n`;
  await fs.writeFile(file, externalText, 'utf8');
  await rejectsTodo(
    updateTodoFile(file, 'td-20260201-abcdef', { title: '覆盖尝试' }, { baseRevision: base.revision }),
    ErrorCodes.CONFLICT,
  );
  assert.equal(await fs.readFile(file, 'utf8'), externalText);
  assert.deepEqual(await backupMdFiles(file), []);
  const latest = await readTodoFile(file);
  const edited = await updateTodoFile(file, 'td-20260201-abcdef', { title: '接受外部版本后编辑' }, { baseRevision: latest.revision });
  assert.equal(edited.tasks[0].title, '接受外部版本后编辑');
});

test('in-process concurrent adds serialize with no lost updates and unique ids', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-concurrent-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const count = 24;
  const results = await Promise.all(
    Array.from({ length: count }, (_, index) => addTodoFile(file, { title: `并发任务 ${index}` })),
  );
  assert.equal(results.every((result) => result.changed === true), true);
  const snapshot = await readTodoFile(file);
  assert.equal(snapshot.tasks.length, count);
  assert.equal(new Set(snapshot.tasks.map((task) => task.id)).size, count);
  assert.deepEqual(snapshot.issues, []);
  assert.equal(new Set(results.map((result) => result.revision)).size, count);
  assert.equal((await backupMdFiles(file)).length, 20);
});

test('concurrent writers sharing one baseRevision: exactly one wins', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-race-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const base = await readTodoFile(file);
  const settled = await Promise.allSettled(
    ['A', 'B', 'C', 'D', 'E'].map((title) => addTodoFile(file, { title }, { baseRevision: base.revision })),
  );
  const fulfilled = settled.filter((item) => item.status === 'fulfilled');
  const rejected = settled.filter((item) => item.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 4);
  assert.equal(rejected.every((item) => item.reason instanceof TodoError && item.reason.code === ErrorCodes.CONFLICT), true);
  const snapshot = await readTodoFile(file);
  assert.equal(snapshot.tasks.length, 1);
});

test('undo restores exact bytes step by step and reports unavailable when empty', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-undo-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const bytes0 = await fs.readFile(file);
  const a = await addTodoFile(file, { title: 'A' }, { baseRevision: hashBytes(bytes0) });
  const bytes1 = await fs.readFile(file);
  const b = await addTodoFile(file, { title: 'B' }, { baseRevision: a.revision });
  const bytes2 = await fs.readFile(file);
  const toggled = await toggleTodoFile(file, a.task.id, { completed: true, baseRevision: b.revision });
  const bytes3 = await fs.readFile(file);
  assert.equal(toggled.revision, hashBytes(bytes3));

  const undo1 = await undoTodoFile(file, { baseRevision: toggled.revision });
  assert.equal(undo1.changed, true);
  assert.equal(undo1.revision, hashBytes(bytes2));
  assert.equal(undo1.undoneFrom, toggled.revision);
  assert.equal((await fs.readFile(file)).equals(bytes2), true);

  const undo2 = await undoTodoFile(file);
  assert.equal(undo2.revision, hashBytes(bytes1));
  assert.equal((await fs.readFile(file)).equals(bytes1), true);
  const undo3 = await undoTodoFile(file);
  assert.equal(undo3.revision, hashBytes(bytes0));
  assert.equal((await fs.readFile(file)).equals(bytes0), true);
  assert.deepEqual(await backupMdFiles(file), []);
  await rejectsTodo(undoTodoFile(file), ErrorCodes.UNDO_UNAVAILABLE);
});

test('undo refuses after external modification or stale baseRevision', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-undo-conflict-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const a = await addTodoFile(file, { title: 'A' });
  const external = `${a.tasks.length ? '' : ''}# 外部改写\n`;
  await fs.writeFile(file, external, 'utf8');
  await rejectsTodo(undoTodoFile(file, { baseRevision: a.revision }), ErrorCodes.CONFLICT);
  assert.equal(await fs.readFile(file, 'utf8'), external);
  const fresh = await readTodoFile(file);
  await rejectsTodo(undoTodoFile(file, { baseRevision: fresh.revision }), ErrorCodes.CONFLICT);
  assert.equal(await fs.readFile(file, 'utf8'), external);
  assert.equal((await backupMdFiles(file)).length, 1);
});

test('undo detects a corrupted backup and leaves the current file unchanged', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-undo-corrupt-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  await addTodoFile(file, { title: 'A' });
  const current = await fs.readFile(file);
  const names = await backupMdFiles(file);
  assert.equal(names.length, 1);
  await fs.writeFile(path.join(defaultBackupDir(file), names[0]), 'tampered backup\n', 'utf8');
  await rejectsTodo(undoTodoFile(file), ErrorCodes.IO_ERROR);
  assert.equal((await fs.readFile(file)).equals(current), true);
});

test('failed rename leaves original intact, cleans temp/backup files and releases the lock', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-atomicfail-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const before = await fs.readFile(file);
  await assert.rejects(
    addTodoFile(file, { title: '不应写入' }, { hooks: { beforeRename: () => { throw new Error('simulated rename block'); } } }),
    (error) => error instanceof TodoError && error.code === ErrorCodes.IO_ERROR && /simulated rename block/.test(error.message),
  );
  assert.equal((await fs.readFile(file)).equals(before), true);
  assert.deepEqual(await backupMdFiles(file), []);
  const entries = await fs.readdir(dir);
  assert.equal(entries.some((name) => name.endsWith('.tmp')), false);
  const backupEntries = await fs.readdir(defaultBackupDir(file));
  assert.equal(backupEntries.includes('lock'), false);
  // A later write is not blocked by a stale lock.
  const after = await addTodoFile(file, { title: '恢复后可写' });
  assert.equal(after.tasks.length, 1);
});

test('atomic write retries transient Windows-style rename sharing violations', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-rename-retry-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  let renameCalls = 0;
  const flakyFs = new Proxy(fsp, {
    get(target, property) {
      if (property === 'rename') {
        return async (...args) => {
          renameCalls += 1;
          if (renameCalls <= 2) {
            const error = new Error('simulated sharing violation');
            error.code = 'EPERM';
            throw error;
          }
          return target.rename(...args);
        };
      }
      const value = Reflect.get(target, property);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const result = await addTodoFile(file, { title: '重试后写入' }, { fsImpl: flakyFs });
  assert.equal(result.changed, true);
  assert.equal(renameCalls, 3);
  const snapshot = await readTodoFile(file);
  assert.equal(snapshot.tasks.length, 1);
  assert.equal(snapshot.tasks[0].title, '重试后写入');
  assert.equal((await backupMdFiles(file)).length, 1);
});

test('invalid mutations do not write, back up, or change the revision', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-invalid-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const before = await fs.readFile(file);
  await rejectsTodo(addTodoFile(file, { title: '' }), ErrorCodes.VALIDATION_ERROR);
  await rejectsTodo(addTodoFile(file, { title: 'ok', due: '2026-02-30' }), ErrorCodes.VALIDATION_ERROR);
  await rejectsTodo(updateTodoFile(file, 'td-20260131-aaaaaa', { title: 'missing' }), ErrorCodes.NOT_FOUND);
  assert.equal((await fs.readFile(file)).equals(before), true);
  assert.deepEqual(await backupMdFiles(file), []);
  assert.equal((await listTodosFile(file)).revision, hashBytes(before));
});

test('backupRetention prunes old backups and bounds the undo chain', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-retention-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  for (let i = 0; i < 6; i += 1) {
    await addTodoFile(file, { title: `任务 ${i}` }, { backupRetention: 3 });
    assert.ok((await backupMdFiles(file)).length <= 3);
  }
  assert.equal((await backupMdFiles(file)).length, 3);
  for (let i = 0; i < 3; i += 1) await undoTodoFile(file);
  assert.equal((await readTodoFile(file)).tasks.length, 3);
  await rejectsTodo(undoTodoFile(file), ErrorCodes.UNDO_UNAVAILABLE);
});

test('ensureTodoIdsFile repairs ids on disk and reports assignments with backup', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-syncfile-');
  const file = path.join(dir, '待办.md');
  await fs.writeFile(file, '- [ ] 无 ID\n- [ ] 重复一 ^td-20260131-aaaaaa\n- [ ] 重复二 ^td-20260131-aaaaaa\n', 'utf8');
  const before = await readTodoFile(file);
  assert.equal(before.issues.length, 2);
  const result = await ensureTodoIdsFile(file, { now: FIXED_NOW });
  assert.equal(result.changed, true);
  assert.equal(result.assignments.length, 2);
  assert.equal(result.issues.length, 0);
  const after = await readTodoFile(file);
  assert.equal(after.tasks.length, 3);
  assert.equal(new Set(after.tasks.map((task) => task.id)).size, 3);
  assert.equal(after.tasks[1].id, 'td-20260131-aaaaaa');
  assert.equal((await backupMdFiles(file)).length, 1);
  const noop = await ensureTodoIdsFile(file, { baseRevision: result.revision });
  assert.equal(noop.changed, false);
  assert.equal(noop.revision, result.revision);
  assert.equal(noop.backupPath, null);
});

test('watchTodoFile reports changed, removed, created, error and ignores same-content touches', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-watch-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const events = [];
  const errors = [];
  const watcher = watchTodoFile(file, {
    intervalMs: 25,
    onChange: (event) => events.push(event),
    onError: (error) => errors.push(error),
  });
  t.after(() => watcher.close());
  await watcher.ready;
  const added = await addTodoFile(file, { title: '观测任务' });
  await waitFor(() => events.some((event) => event.type === 'changed' && event.revision === added.revision));
  assert.equal(events.length, 1);
  const original = await fs.readFile(file);
  const later = new Date(Date.now() + 5000);
  await fs.utimes(file, later, later);
  await new Promise((resolve) => setTimeout(resolve, 130));
  assert.equal(events.length, 1, 'same-content timestamp touch must not emit');
  await fs.unlink(file);
  await waitFor(() => events.some((event) => event.type === 'removed'));
  await fs.writeFile(file, original);
  await waitFor(() => events.some((event) => event.type === 'created'));
  await fs.writeFile(file, '- [ ] bad\r\n', 'utf8');
  await waitFor(() => errors.some((error) => error.code === ErrorCodes.UNSUPPORTED_LINE_ENDING));
  await fs.writeFile(file, original);
  await waitFor(() => events.filter((event) => event.type === 'changed').length >= 2);
  watcher.close();
  const countAtClose = events.length;
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(events.length, countAtClose);
});

test('lock timeout reports LOCK_TIMEOUT when a fresh lock file is held', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-lock-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const backupDir = defaultBackupDir(file);
  await fs.mkdir(backupDir, { recursive: true });
  await fs.writeFile(path.join(backupDir, 'lock'), JSON.stringify({ pid: 99999, createdAt: Date.now() }), 'utf8');
  await rejectsTodo(
    addTodoFile(file, { title: '无法加锁' }, { lockTimeoutMs: 60 }),
    ErrorCodes.LOCK_TIMEOUT,
  );
  assert.equal((await readTodoFile(file)).tasks.length, 0);
});
