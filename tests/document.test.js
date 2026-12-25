import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARCHIVE_END,
  ARCHIVE_START,
  ErrorCodes,
  TodoError,
  addTaskToText,
  archiveTaskInText,
  createInitialNoteText,
  ensureIdsInText,
  findTask,
  getTaskInText,
  parseDocument,
  serializeTask,
  toggleTaskInText,
  updateTaskInText,
} from '../src/index.js';
import { FIXED_NOW, sampleNote } from './helpers.js';

function catchTodo(fn, code) {
  assert.throws(fn, (error) => error instanceof TodoError && error.code === code);
}

function bytesSequence(...items) {
  let call = 0;
  return (size) => {
    const value = items[call] ?? items[items.length - 1] ?? 7;
    call += 1;
    return new Uint8Array(size).fill(value);
  };
}

test('addTaskToText: canonical add with all core fields and untouched surrounding bytes', () => {
  const before = sampleNote();
  const result = addTaskToText(
    before,
    {
      title: '准备组会',
      detail: '第一行\n- 子项',
      scheduled: '2026-01-31',
      due: '2026-02-01',
      priority: 'highest',
    },
    { now: FIXED_NOW, randomBytes: bytesSequence(2) },
  );
  assert.equal(result.changed, true);
  assert.equal(result.task.id, 'td-20260131-222222');
  const block = serializeTask(result.task);
  assert.equal(block, '- [ ] 准备组会 🔺 ⏳ 2026-01-31 📅 2026-02-01 ^td-20260131-222222\n  第一行\n  - 子项');
  assert.equal(result.text, before.replace('## 归档', `${block}\n\n## 归档`));
  const doc = parseDocument(result.text);
  assert.equal(doc.tasks.length, 3);
  assert.equal(doc.archivedTasks.length, 1);
  assert.ok(result.text.indexOf(result.task.id) < result.text.indexOf('## 归档'));
});

test('addTaskToText: preserves trailing-newline policy for no-newline, newline and empty files', () => {
  const noNewline = '# 待办\n\n- [ ] 甲 ^td-20260131-aaaaaa';
  const addedNo = addTaskToText(noNewline, { title: '乙' }, { now: FIXED_NOW, randomBytes: bytesSequence(1) });
  assert.equal(addedNo.text.endsWith('\n'), false);
  assert.ok(addedNo.text.startsWith(noNewline));
  assert.equal(parseDocument(addedNo.text).tasks.length, 2);

  const withNewline = `${noNewline}\n`;
  const addedYes = addTaskToText(withNewline, { title: '乙' }, { now: FIXED_NOW, randomBytes: bytesSequence(1) });
  assert.equal(addedYes.text.endsWith('\n'), true);
  assert.equal(addedYes.text.endsWith('\n\n'), false);
  assert.equal(parseDocument(addedYes.text).tasks.length, 2);

  const empty = addTaskToText('', { title: '空文件第一件事' }, { now: FIXED_NOW, randomBytes: bytesSequence(3) });
  assert.equal(empty.text, `- [ ] 空文件第一件事 ^td-20260131-333333`);
  assert.equal(empty.text.endsWith('\n'), false);
  assert.equal(parseDocument(empty.text).tasks.length, 1);
});

test('addTaskToText: retries a generated id collision and rejects an explicit duplicate', () => {
  const text = '- [ ] 已有 ^td-20260131-000000\n';
  let call = 0;
  const seq = [0, 1];
  const result = addTaskToText(text, { title: '新任务' }, {
    now: FIXED_NOW,
    randomBytes: (size) => new Uint8Array(size).fill(seq[call++]),
  });
  assert.equal(result.task.id, 'td-20260131-111111');
  catchTodo(
    () => addTaskToText(text, { title: '重复指定', id: 'td-20260131-000000' }, { now: FIXED_NOW }),
    ErrorCodes.DUPLICATE_ID,
  );
  catchTodo(() => addTaskToText(text, { title: '坏 id', id: 'td-bad' }, { now: FIXED_NOW }), ErrorCodes.VALIDATION_ERROR);
});

test('addTaskToText: validates fields and rejects reserved metadata in titles', () => {
  const text = '';
  catchTodo(() => addTaskToText(text, { title: '' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => addTaskToText(text, { title: '写\n两行' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => addTaskToText(text, { title: '写 📅 2026-02-01' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => addTaskToText(text, { title: '好', due: '2026-02-30' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => addTaskToText(text, { title: '好', priority: 'urgent' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => addTaskToText(text, { title: '好', unknown: true }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => addTaskToText(text, { title: '好', detail: 'a\r\nb' }), ErrorCodes.VALIDATION_ERROR);
});

test('updateTaskInText: changes only the target block, all other bytes identical', () => {
  const before = [
    '# 待办',
    '',
    '- [ ] 甲 ⏳ 2026-01-30 📅 2026-02-01 ^td-20260131-aaaaaa',
    '  甲的第一行',
    '  甲的第二行',
    '',
    '- [ ] 乙 🧠 ⏫ 📅 2026-02-02 ^td-20260131-bbbbbb',
    '  乙详情保持不变',
    '    - 乙子项',
    '',
    '## 归档',
    '',
    ARCHIVE_START,
    '- [x] 旧任务 ✅ 2026-01-29 ^td-20260129-cccccc',
    ARCHIVE_END,
    '',
  ].join('\n');
  const start = before.indexOf('- [ ] 甲');
  const end = before.indexOf('\n\n- [ ] 乙');
  const result = updateTaskInText(
    before,
    'td-20260131-aaaaaa',
    { title: '甲（更新）', due: '2026-02-05', priority: 'high' },
    { now: FIXED_NOW },
  );
  assert.equal(result.changed, true);
  assert.equal(result.text.slice(0, start), before.slice(0, start));
  assert.equal(result.text.slice(result.text.indexOf('\n\n- [ ] 乙')), before.slice(end));
  assert.ok(result.text.slice(start).startsWith('- [ ] 甲（更新） ⏫ ⏳ 2026-01-30 📅 2026-02-05 ^td-20260131-aaaaaa\n  甲的第一行\n  甲的第二行'));
  assert.ok(result.text.includes('- [ ] 乙 🧠 ⏫ 📅 2026-02-02 ^td-20260131-bbbbbb\n  乙详情保持不变\n    - 乙子项'));
  const updated = parseDocument(result.text).tasks[0];
  assert.equal(updated.due, '2026-02-05');
  assert.equal(updated.priority, 'high');
});

test('updateTaskInText: edit detail, dates and priority; clearing uses null/empty', () => {
  const before = sampleNote();
  const result = updateTaskInText(
    before,
    'td-20260131-aaaaaa',
    { detail: '新的详情\n  - 保留缩进', scheduled: null, due: null, priority: null },
    { now: FIXED_NOW },
  );
  const task = result.task;
  assert.equal(task.detail, '新的详情\n  - 保留缩进');
  assert.equal(task.scheduled, null);
  assert.equal(task.due, null);
  assert.equal(task.priority, null);
  assert.match(result.text, /- \[ \] 写周报 \^td-20260131-aaaaaa\n  新的详情\n    - 保留缩进\n\n- \[x\] 买牛奶/);
  const unchanged = updateTaskInText(result.text, 'td-20260131-aaaaaa', {}, { now: FIXED_NOW });
  assert.equal(unchanged.changed, false);
  assert.equal(unchanged.text, result.text);
});

test('updateTaskInText: rejects archive, missing, duplicate and invalid input', () => {
  const before = sampleNote();
  catchTodo(
    () => updateTaskInText(before, 'td-20260130-cccccc', { title: '不能直接改归档' }, { now: FIXED_NOW }),
    ErrorCodes.NOT_FOUND,
  );
  catchTodo(
    () => updateTaskInText(before, 'td-20260131-ffffff', { title: '不存在' }, { now: FIXED_NOW }),
    ErrorCodes.NOT_FOUND,
  );
  catchTodo(() => updateTaskInText(before, 'td-20260131-aaaaaa', { id: 'x' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => updateTaskInText(before, 'td-20260131-aaaaaa', { title: '  ' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => updateTaskInText(before, 'td-20260131-aaaaaa', null), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => updateTaskInText(before, 'not-an-id', { title: 'x' }), ErrorCodes.VALIDATION_ERROR);
  const dup = '- [ ] 一 ^td-20260131-aaaaaa\n- [ ] 二 ^td-20260131-aaaaaa\n';
  catchTodo(() => updateTaskInText(dup, 'td-20260131-aaaaaa', { title: 'x' }), ErrorCodes.DUPLICATE_ID);
  catchTodo(() => getTaskInText(dup, 'td-20260131-aaaaaa'), ErrorCodes.DUPLICATE_ID);
  assert.equal(getTaskInText(before, 'td-20260131-aaaaaa').title, '写周报');
  assert.equal(getTaskInText(before, 'td-20260130-cccccc').archived, true);
  catchTodo(() => findTask(parseDocument(before), 'td-20260130-cccccc', { includeArchived: false }), ErrorCodes.NOT_FOUND);
});

test('toggleTaskInText: completion writes done date, reopening clears it, explicit set is idempotent', () => {
  const before = sampleNote();
  const done = toggleTaskInText(before, 'td-20260131-aaaaaa', { now: FIXED_NOW });
  assert.equal(done.changed, true);
  assert.equal(done.task.completed, true);
  assert.equal(done.task.done, '2026-01-31');
  assert.match(done.text, /- \[x\] 写周报 ⏫ ⏳ 2026-01-31 📅 2026-02-02 ✅ 2026-01-31 \^td-20260131-aaaaaa/);
  const again = toggleTaskInText(done.text, 'td-20260131-aaaaaa', { completed: true, now: FIXED_NOW });
  assert.equal(again.changed, false);
  assert.equal(again.text, done.text);
  const reopened = toggleTaskInText(done.text, 'td-20260131-aaaaaa', { completed: false, now: new Date(2026, 1, 1) });
  assert.equal(reopened.task.completed, false);
  assert.equal(reopened.task.done, null);
  assert.doesNotMatch(reopened.text, /写周报[^\n]*✅/);
  const explicitDone = toggleTaskInText(before, 'td-20260131-aaaaaa', { completed: true, now: new Date(2026, 1, 2) });
  assert.equal(explicitDone.task.done, '2026-02-02');
  catchTodo(() => toggleTaskInText(before, 'td-20260131-aaaaaa', { completed: 'yes' }), ErrorCodes.VALIDATION_ERROR);
});

test('archiveTaskInText: moves a pending block into the managed archive and marks it done', () => {
  const before = sampleNote();
  const result = archiveTaskInText(before, 'td-20260131-aaaaaa', { now: FIXED_NOW });
  assert.equal(result.changed, true);
  assert.equal(result.task.archived, true);
  assert.equal(result.task.completed, true);
  assert.equal(result.task.done, '2026-01-31');
  assert.equal(result.task.detail, '整理本周完成事项。\n- 数据来自项目周报');
  const doc = parseDocument(result.text);
  assert.equal(doc.tasks.length, 1);
  assert.equal(doc.tasks[0].id, 'td-20260131-bbbbbb');
  assert.equal(doc.archivedTasks.length, 2);
  assert.equal(doc.archivedTasks[0].id, 'td-20260130-cccccc');
  assert.equal(doc.archivedTasks[1].id, 'td-20260131-aaaaaa');
  assert.equal((result.text.match(/dsh-todo:archive:start/g) ?? []).length, 1);
  assert.equal((result.text.match(/dsh-todo:archive:end/g) ?? []).length, 1);
  assert.match(result.text, /- \[x\] 写周报 ⏫ ⏳ 2026-01-31 📅 2026-02-02 ✅ 2026-01-31 \^td-20260131-aaaaaa/);
  assert.ok(result.text.indexOf('写周报') > result.text.indexOf(ARCHIVE_START));
  assert.ok(result.text.indexOf('写周报') < result.text.indexOf(ARCHIVE_END));
  catchTodo(() => updateTaskInText(result.text, 'td-20260131-aaaaaa', { title: '找不到' }), ErrorCodes.NOT_FOUND);
});

test('archiveTaskInText: creates the archive section, preserves done dates and trailing newline policy', () => {
  const noArchive = '# 待办\n\n- [ ] 唯一 ⏫ ^td-20260131-aaaaaa\n  详情\n';
  const result = archiveTaskInText(noArchive, 'td-20260131-aaaaaa', { now: FIXED_NOW });
  assert.equal(result.text.endsWith('\n'), true);
  const doc = parseDocument(result.text);
  assert.equal(doc.tasks.length, 0);
  assert.equal(doc.archivedTasks.length, 1);
  assert.equal(doc.archive.headingLine, 2);
  assert.match(result.text, /^# 待办\n\n## 归档\n\n<!-- dsh-todo:archive:start -->\n- \[x\] 唯一 ⏫ ✅ 2026-01-31 \^td-20260131-aaaaaa\n  详情\n<!-- dsh-todo:archive:end -->\n$/);

  const noNewline = '# 待办\n\n- [ ] 唯一 ^td-20260131-aaaaaa';
  const resultNo = archiveTaskInText(noNewline, 'td-20260131-aaaaaa', { now: FIXED_NOW });
  assert.equal(resultNo.text.endsWith('\n'), false);
  assert.equal(parseDocument(resultNo.text).archivedTasks.length, 1);

  const completed = sampleNote();
  const archivedDone = archiveTaskInText(completed, 'td-20260131-bbbbbb', { now: new Date(2026, 1, 5) });
  assert.equal(archivedDone.task.done, '2026-01-31');
  assert.match(archivedDone.text, /买牛奶 🔼 ✅ 2026-01-31 \^td-20260131-bbbbbb/);
});

test('archiveTaskInText: single task file and post-archive add go before archive heading', () => {
  const single = '- [ ] 唯一 ^td-20260131-aaaaaa\n';
  const archived = archiveTaskInText(single, 'td-20260131-aaaaaa', { now: FIXED_NOW });
  assert.equal(archived.text.startsWith('## 归档\n\n'), true);
  assert.equal(parseDocument(archived.text).tasks.length, 0);
  const added = addTaskToText(archived.text, { title: '新任务' }, { now: FIXED_NOW, randomBytes: bytesSequence(4) });
  const doc = parseDocument(added.text);
  assert.equal(doc.tasks.length, 1);
  assert.equal(doc.archivedTasks.length, 1);
  assert.ok(added.text.indexOf('新任务') < added.text.indexOf('## 归档'));
  assert.deepEqual(doc.issues, []);
});

test('ensureIdsInText: repairs missing and duplicate ids in active and archive regions', () => {
  const before = [
    '- [ ] 无 id 一',
    '- [ ] 原始 ^td-20260131-aaaaaa',
    '- [ ] 重复 ^td-20260131-aaaaaa',
    ARCHIVE_START,
    '- [x] 归档无 id ✅ 2026-01-30',
    ARCHIVE_END,
    '',
  ].join('\n');
  let call = 0;
  const result = ensureIdsInText(before, {
    now: FIXED_NOW,
    randomBytes: (size) => new Uint8Array(size).fill([0, 1, 2][call++ % 3]),
  });
  assert.equal(result.changed, true);
  assert.deepEqual(result.assignments, [
    { line: 1, oldId: null, newId: 'td-20260131-000000', archived: false },
    { line: 3, oldId: 'td-20260131-aaaaaa', newId: 'td-20260131-111111', archived: false },
    { line: 5, oldId: null, newId: 'td-20260131-222222', archived: true },
  ]);
  const doc = parseDocument(result.text);
  assert.deepEqual(doc.issues, []);
  assert.deepEqual(doc.tasks.map((task) => task.id), ['td-20260131-000000', 'td-20260131-aaaaaa', 'td-20260131-111111']);
  assert.equal(doc.archivedTasks[0].id, 'td-20260131-222222');
  assert.equal(doc.archivedTasks[0].detail, '');
  assert.ok(result.text.startsWith('- [ ] 无 id 一 ^td-20260131-000000\n- [ ] 原始 ^td-20260131-aaaaaa\n- [ ] 重复 ^td-20260131-111111\n' + ARCHIVE_START + '\n- [x] 归档无 id ✅ 2026-01-30 ^td-20260131-222222\n' + ARCHIVE_END + '\n'));
  const again = ensureIdsInText(result.text, { now: FIXED_NOW });
  assert.equal(again.changed, false);
  assert.equal(again.text, result.text);
});

test('starter note is clean, LF-only, BOM-free and contains no fake tasks', () => {
  const text = createInitialNoteText();
  assert.equal(text.startsWith('\uFEFF'), false);
  assert.equal(text.includes('\r'), false);
  assert.equal(text.endsWith('\n'), true);
  const doc = parseDocument(text);
  assert.equal(doc.tasks.length, 0);
  assert.equal(doc.archivedTasks.length, 0);
  assert.match(text, /# 我的待办/);
});
