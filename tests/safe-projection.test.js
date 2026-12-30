import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ARCHIVE_START, ARCHIVE_END, defaultBackupDir, hashBytes, insertProjectionUnderHeading,
  parseDocument, PROJECTION_START, PROJECTION_END, renderWikilinkProjection,
  syncDiaryProjection, upsertProjectionBlock,
} from '../src/index.js';
import { acquireLock } from '../src/core/store.js';
import { cleanupDir, makeTempDir } from './helpers.js';

const date = '2026-01-31';
const note = '- [ ] 待办 📅 2026-01-31 ^td-20260131-abcdef\n';
const diary = '# 日记\n\n## 今日待办\n\n例行内容  \n## 正文\n  原样保留\n';
const sample = [PROJECTION_START, '示例不是投影', PROJECTION_END].join('\n');
const render = (source) => renderWikilinkProjection({ noteName: '总表', source, date });
const block = render(note);

async function fixture(t, text = diary) {
  const dir = await makeTempDir('dot-proj-');
  t.after(() => cleanupDir(dir));
  const todoFile = path.join(dir, '总表.md');
  const diaryFile = path.join(dir, '日志.md');
  await fs.writeFile(todoFile, note);
  await fs.writeFile(diaryFile, text);
  const root = defaultBackupDir(diaryFile);
  return {
    dir, todoFile, diaryFile, root, lock: path.join(root, 'lock'),
    sync: (options) => syncDiaryProjection({ todoFile, diaryFile, date, write: true, ...options }),
  };
}

test('M3: a duplicate ID outside the visible day also prevents ambiguous wikilinks', async (t) => {
  const source = [note, ARCHIVE_START, note.replace('[ ]', '[x]'), ARCHIVE_END].join('\n');
  const doc = parseDocument(source);
  for (const input of [source, doc, doc.allTasks, { tasks: doc.tasks, archivedTasks: doc.archivedTasks }]) {
    assert.throws(() => render(input), { code: 'DUPLICATE_ID' });
  }
  const f = await fixture(t);
  await fs.writeFile(f.todoFile, source);
  await assert.rejects(f.sync(), { code: 'DUPLICATE_ID' });
  assert.equal(await fs.readFile(f.diaryFile, 'utf8'), diary);
  assert.equal((await fs.readdir(f.dir)).length, 2);
});

test('M3: ignore example headings and marker pairs in both first insertion and later replacements', async (t) => {
  const prefix = ['---', '## 今日待办', '---', '~~~', '## 今日待办', sample, '~~~', ''].join('\n');
  assert.equal(insertProjectionUnderHeading(prefix, block), null);
  assert.equal(upsertProjectionBlock(prefix, block).mode, 'appended');
  const f = await fixture(t, prefix + diary);
  const r = await f.sync();
  assert.equal(r.mode, 'inserted-under-heading');
  const expected = prefix + diary.replace('## 今日待办\n', '## 今日待办\n\n' + block + '\n');
  assert.equal(await fs.readFile(f.diaryFile, 'utf8'), expected);
  assert.equal((await f.sync()).changed, false);
  const next = note.replace('待办', '更新');
  await fs.writeFile(f.todoFile, next);
  assert.equal((await f.sync()).mode, 'replaced');
  assert.equal(await fs.readFile(f.diaryFile, 'utf8'), expected.replace(block, render(next)));
});

test('M3: malformed replacement blocks, unfinished examples and ambiguous headings fail closed', () => {
  for (const invalid of ['插入无标记片段', block + '\n' + block, block + '\n尾巴', block.replace('今天', '\0')]) {
    assert.throws(() => upsertProjectionBlock(diary, invalid), { code: 'VALIDATION_ERROR' });
  }
  assert.throws(() => upsertProjectionBlock('~~~\n示例\n', block), { code: 'MALFORMED_DOCUMENT' });
  assert.throws(() => insertProjectionUnderHeading(diary + '\n## 今日待办', block), { code: 'MALFORMED_DOCUMENT' });
  assert.throws(() => renderWikilinkProjection({ noteName: '.md', source: note, date }), { code: 'VALIDATION_ERROR' });
});

test('M3: a hard link cannot be used to pass the master note as its own diary', async (t) => {
  const f = await fixture(t);
  const alias = path.join(f.dir, 'alias.md');
  await fs.link(f.todoFile, alias);
  await assert.rejects(f.sync({ diaryFile: alias }), { code: 'VALIDATION_ERROR' });
  assert.equal(await fs.readFile(alias, 'utf8'), note);
});

test('M3: dry-run is side-effect free, write checks types and respects the canonical diary lock', async (t) => {
  const f = await fixture(t);
  const preview = await f.sync({ write: false });
  assert.equal(preview.revisionBefore, hashBytes(diary));
  assert.equal((await fs.readdir(f.dir)).length, 2);
  await assert.rejects(f.sync({ write: 'false' }), { code: 'VALIDATION_ERROR' });
  const held = await acquireLock(f.root);
  try {
    await assert.rejects(f.sync({ lockTimeoutMs: 25 }), { code: 'LOCK_TIMEOUT' });
    await held.assertOwned();
    assert.equal(await fs.readFile(f.diaryFile, 'utf8'), diary);
  } finally {
    await held.release();
  }
});

for (const [name, change] of [
  ['diary', (f) => fs.appendFile(f.diaryFile, '外部补写\n')],
  ['master', (f) => fs.appendFile(f.todoFile, '新内容\n')],
  ['ownership', (f) => fs.writeFile(f.lock, '新持有者')],
]) {
  test(`M3: a late ${name} edit after staging cancels replacement, with no orphaned backup`, async (t) => {
    const f = await fixture(t);
    let staged = false;
    const fsImpl = { ...fs, async open(file, flags, mode) {
      const handle = await fs.open(file, flags, mode);
      if (flags === 'wx' && file.endsWith('.tmp')) {
        staged = true;
        await change(f);
      }
      return handle;
    } };
    await assert.rejects(f.sync({ fsImpl }), { code: 'CONFLICT' });
    assert.ok(staged);
    assert.equal(await fs.readFile(f.diaryFile, 'utf8'), diary + (name === 'diary' ? '外部补写\n' : ''));
    assert.equal(await fs.readFile(f.todoFile, 'utf8'), note + (name === 'master' ? '新内容\n' : ''));
    assert.deepEqual(await fs.readdir(f.root), name === 'ownership' ? ['lock'] : []);
    if (name === 'ownership') assert.equal(await fs.readFile(f.lock, 'utf8'), '新持有者');
    assert.ok(!(await fs.readdir(f.dir)).some((s) => s.endsWith('.tmp')));
  });
}

test('M3: every rename retry rechecks the diary, not just the first attempt', async (t) => {
  const f = await fixture(t);
  let calls = 0;
  const fsImpl = { ...fs, async rename(from, to) {
    if (to === f.diaryFile && ++calls === 1) {
      await fs.appendFile(to, '并发写入\n');
      throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    }
    return fs.rename(from, to);
  } };
  await assert.rejects(f.sync({ fsImpl }), { code: 'CONFLICT' });
  assert.equal(calls, 1);
  assert.equal(await fs.readFile(f.diaryFile, 'utf8'), diary + '并发写入\n');
  assert.deepEqual(await fs.readdir(f.root), []);
});

test('M3: readback failure after commit preserves the only pre-write backup', async (t) => {
  const f = await fixture(t);
  let committed = false;
  const fsImpl = { ...fs, async rename(from, to) {
    await fs.rename(from, to);
    if (to === f.diaryFile) {
      committed = true;
      await fs.appendFile(to, '另一次修改\n');
    }
  } };
  await assert.rejects(f.sync({ fsImpl }), { code: 'IO_ERROR' });
  assert.ok(committed);
  const files = await fs.readdir(f.root);
  assert.equal(files.length, 1);
  assert.equal(await fs.readFile(path.join(f.root, files[0]), 'utf8'), diary);
  assert.ok((await fs.readFile(f.diaryFile, 'utf8')).endsWith('另一次修改\n'));
});

test('M3: never evict a live writer by elapsed time alone', async (t) => {
  const f = await fixture(t);
  const held = await acquireLock(f.root);
  try {
    await fs.utimes(f.lock, new Date(0), new Date(0));
    await assert.rejects(acquireLock(f.root, { staleMs: 10, timeoutMs: 35 }), { code: 'LOCK_TIMEOUT' });
    await held.assertOwned();
  } finally { await held.release(); }
});

test('M3: stale lock recovery revalidates identity and leaves a newly arrived writer alone', async (t) => {
  const f = await fixture(t);
  await fs.mkdir(f.root, { recursive: true });
  await fs.writeFile(f.lock, 'old incomplete lock');
  await fs.utimes(f.lock, new Date(0), new Date(0));
  const replacement = JSON.stringify({ pid: process.pid, nonce: 'successor', createdAt: Date.now() });
  let swapped = false;
  const fsImpl = { ...fs, async stat(file, ...args) {
    const stat = await fs.stat(file, ...args);
    if (file === f.lock && !swapped) {
      swapped = true;
      await fs.writeFile(file, replacement);
    }
    return stat;
  } };
  await assert.rejects(acquireLock(f.root, { fsImpl, staleMs: 5000, timeoutMs: 35 }), { code: 'LOCK_TIMEOUT' });
  assert.equal(await fs.readFile(f.lock, 'utf8'), replacement);
});

test('M3: expired incomplete lock files can still be recovered', async (t) => {
  const f = await fixture(t);
  await fs.mkdir(f.root, { recursive: true });
  await fs.writeFile(f.lock, '');
  await fs.utimes(f.lock, new Date(0), new Date(0));
  const lock = await acquireLock(f.root, { timeoutMs: 500 });
  await lock.assertOwned();
  await lock.release();
  assert.deepEqual(await fs.readdir(f.root), []);
});
