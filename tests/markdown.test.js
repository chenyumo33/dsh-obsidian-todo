import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARCHIVE_END,
  ARCHIVE_START,
  ErrorCodes,
  TodoError,
  containsReservedMetadata,
  normalizeDetail,
  normalizePriority,
  normalizeTitle,
  parseDocument,
  parseTaskLine,
  serializeTask,
  publicTask,
} from '../src/index.js';
import { sampleNote } from './helpers.js';

function catchTodo(fn, code) {
  assert.throws(fn, (error) => error instanceof TodoError && error.code === code);
}

test('parseTaskLine: canonical line with every metadata field', () => {
  const line = '- [ ] 写周报 🔺 ➕ 2026-01-01 🛫 2026-01-02 ⏳ 2026-01-03 📅 2026-01-04 ✅ 2026-01-05 ❌ 2026-01-06 ^td-20260131-abc123';
  const task = parseTaskLine(line);
  assert.equal(task.title, '写周报');
  assert.equal(task.completed, false);
  assert.equal(task.priority, 'highest');
  assert.equal(task.created, '2026-01-01');
  assert.equal(task.start, '2026-01-02');
  assert.equal(task.scheduled, '2026-01-03');
  assert.equal(task.due, '2026-01-04');
  assert.equal(task.done, '2026-01-05');
  assert.equal(task.cancelled, '2026-01-06');
  assert.equal(task.id, 'td-20260131-abc123');
});

test('parseTaskLine: uppercase X is completed and no id yields null', () => {
  const task = parseTaskLine('- [X] 完成的事情');
  assert.equal(task.completed, true);
  assert.equal(task.id, null);
  assert.equal(task.title, '完成的事情');
});

test('parseTaskLine: metadata order is free and unknown emoji stays in title', () => {
  const task = parseTaskLine('- [ ] 买牛奶 🧠 📅 2026-02-01 🔽 ⏳ 2026-01-30 低脂的 ^td-20260130-abc123');
  assert.equal(task.title, '买牛奶 🧠 低脂的');
  assert.equal(task.priority, 'low');
  assert.equal(task.due, '2026-02-01');
  assert.equal(task.scheduled, '2026-01-30');
  assert.equal(task.id, 'td-20260130-abc123');
});

test('parseTaskLine: invalid calendar dates stay literal instead of becoming metadata', () => {
  const task = parseTaskLine('- [ ] 检查 📅 2026-02-30 报告 ^td-20260131-abc123');
  assert.equal(task.due, null);
  assert.equal(task.title, '检查 📅 2026-02-30 报告');
});

test('parseTaskLine: only top-level dash tasks are recognized', () => {
  assert.equal(parseTaskLine('  - [ ] 缩进任务'), null);
  assert.equal(parseTaskLine('* [ ] 星号任务'), null);
  assert.equal(parseTaskLine('- [?] 奇怪状态'), null);
  assert.equal(parseTaskLine('- [ ]没有空格'), null);
  assert.equal(parseTaskLine('普通段落'), null);
  assert.deepEqual(parseTaskLine('- [ ]').title, '');
});

test('serializeTask: canonical output and exact round-trip for canonical input', () => {
  const line = '- [x] 已完成 ✅ 2026-01-31 ^td-20260131-abc123';
  const task = { ...parseTaskLine(line), detail: '' };
  assert.equal(serializeTask(task), line);
  const full = {
    id: 'td-20260131-abc123',
    title: '写周报',
    detail: '第一段\n  - 子项',
    completed: false,
    priority: 'high',
    created: '2026-01-01',
    start: '2026-01-02',
    scheduled: '2026-01-03',
    due: '2026-01-04',
    done: null,
    cancelled: null,
  };
  const text = serializeTask(full);
  assert.equal(text, '- [ ] 写周报 ⏫ ➕ 2026-01-01 🛫 2026-01-02 ⏳ 2026-01-03 📅 2026-01-04 ^td-20260131-abc123\n  第一段\n    - 子项');
  const reparsed = parseDocument(`${text}\n`);
  assert.deepEqual(publicTask(reparsed.tasks[0]), {
    id: full.id,
    title: full.title,
    detail: full.detail,
    completed: false,
    priority: 'high',
    created: '2026-01-01',
    start: '2026-01-02',
    scheduled: '2026-01-03',
    due: '2026-01-04',
    done: null,
    cancelled: null,
    archived: false,
  });
  assert.equal(serializeTask(reparsed.tasks[0]), text);
});

test('parseDocument: blocks, dedented detail, nested bullet, and field extraction', () => {
  const doc = parseDocument(sampleNote());
  assert.equal(doc.tasks.length, 2);
  assert.equal(doc.archivedTasks.length, 1);
  assert.equal(doc.trailingNewline, true);
  const first = doc.tasks[0];
  assert.equal(first.detail, '整理本周完成事项。\n- 数据来自项目周报');
  assert.equal(first.line, 4);
  assert.equal(first.endLine, 7);
  assert.equal(first.due, '2026-02-02');
  assert.equal(first.scheduled, '2026-01-31');
  assert.equal(first.priority, 'high');
  assert.equal(doc.tasks[1].completed, true);
  assert.equal(doc.tasks[1].done, '2026-01-31');
  assert.equal(doc.archivedTasks[0].archived, true);
  assert.equal(doc.archivedTasks[0].title, '已归档任务');
  assert.equal(doc.duplicateIds.length, 0);
  assert.equal(doc.issues.length, 0);
});

test('parseDocument: detail stops at top-level text/heading and excludes trailing blank lines', () => {
  const text = [
    '- [ ] 任务 ^td-20260131-aaaaaa',
    '  第一段',
    '',
    '    缩进代码',
    '',
    '顶层段落不属于详情',
    '- [ ] 第二个 ^td-20260131-bbbbbb',
    '',
    '## 标题',
    '',
  ].join('\n');
  const doc = parseDocument(text);
  assert.equal(doc.tasks.length, 2);
  assert.equal(doc.tasks[0].detail, '第一段\n\n  缩进代码');
  assert.equal(doc.tasks[0].endLine, 4);
  assert.equal(doc.tasks[1].detail, '');
  assert.equal(doc.tasks[1].endLine, 7);
});

test('parseDocument: nested indented checkbox is detail, not a top-level task', () => {
  const text = '- [ ] 父任务 ^td-20260131-aaaaaa\n  - [ ] 子任务文本\n    - 普通子项\n';
  const doc = parseDocument(text);
  assert.equal(doc.tasks.length, 1);
  assert.equal(doc.tasks[0].detail, '- [ ] 子任务文本\n  - 普通子项');
});

test('parseDocument: duplicate and missing ids are reported, not silently guessed', () => {
  const text = [
    '- [ ] 无 ID 任务',
    '- [ ] 第一个 ^td-20260131-aaaaaa',
    '- [ ] 第二个 ^td-20260131-aaaaaa',
    '- [ ] 无效 ^td-20261340-zzzzzz',
  ].join('\n');
  const doc = parseDocument(text);
  assert.equal(doc.tasks[0].id, null);
  assert.equal(doc.tasks[3].id, null);
  assert.deepEqual(doc.duplicateIds, ['td-20260131-aaaaaa']);
  assert.ok(doc.issues.some((issue) => issue.code === 'missing-id' && issue.line === 1));
  assert.ok(doc.issues.some((issue) => issue.code === 'missing-id' && issue.line === 4));
  assert.ok(doc.issues.some((issue) => issue.code === 'duplicate-id' && issue.id === 'td-20260131-aaaaaa'));
});

test('parseDocument: archive regions and malformed markers', () => {
  const noArchive = parseDocument('- [ ] a ^td-20260131-aaaaaa\n');
  assert.equal(noArchive.archive, null);
  assert.equal(noArchive.archivedTasks.length, 0);
  const one = parseDocument(`${ARCHIVE_START}\n- [x] a ✅ 2026-01-31 ^td-20260131-aaaaaa\n${ARCHIVE_END}\n`);
  assert.equal(one.tasks.length, 0);
  assert.equal(one.archivedTasks.length, 1);
  assert.equal(one.archive.startMarkerLine, 0);
  catchTodo(() => parseDocument(`${ARCHIVE_START}\n`), ErrorCodes.MALFORMED_DOCUMENT);
  catchTodo(() => parseDocument(`${ARCHIVE_END}\n${ARCHIVE_START}\n`), ErrorCodes.MALFORMED_DOCUMENT);
  catchTodo(() => parseDocument(`${ARCHIVE_START}\n${ARCHIVE_START}\n${ARCHIVE_END}\n`), ErrorCodes.MALFORMED_DOCUMENT);
  catchTodo(() => parseDocument(`${ARCHIVE_START}\n${ARCHIVE_END}\n${ARCHIVE_END}\n`), ErrorCodes.MALFORMED_DOCUMENT);
});

test('text and serializer validation reject unsafe inputs', () => {
  catchTodo(() => parseDocument('\uFEFF# x\n'), ErrorCodes.UNSUPPORTED_ENCODING);
  catchTodo(() => parseDocument('- [ ] x\r\n'), ErrorCodes.UNSUPPORTED_LINE_ENDING);
  catchTodo(() => parseDocument('- [ ] x\ry'), ErrorCodes.UNSUPPORTED_LINE_ENDING);
  catchTodo(() => parseDocument('- [ ] x\u0000y'), ErrorCodes.UNSUPPORTED_ENCODING);
  catchTodo(() => parseDocument(123), ErrorCodes.VALIDATION_ERROR);
  const base = { id: 'td-20260131-aaaaaa', title: 'ok', completed: false };
  catchTodo(() => serializeTask({ ...base, title: 'a\nb' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => serializeTask({ ...base, title: '写 📅 2026-01-01' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => serializeTask({ ...base, title: '写 🔺' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => serializeTask({ ...base, priority: 'urgent' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => serializeTask({ ...base, due: '2026-02-30' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => serializeTask({ ...base, id: 'bad-id' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => serializeTask({ ...base, completed: 'yes' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => serializeTask({ ...base, detail: 'a\r\nb' }), ErrorCodes.VALIDATION_ERROR);
  assert.throws(() => normalizeTitle('   '), TodoError);
  assert.throws(() => normalizeTitle(42), TodoError);
  assert.throws(() => normalizeDetail(42), TodoError);
  assert.throws(() => normalizePriority('P0'), TodoError);
});

test('normalizers accept emoji priority and detail line arrays', () => {
  assert.equal(normalizePriority('🔺'), 'highest');
  assert.equal(normalizePriority(''), null);
  assert.equal(normalizePriority(null), null);
  assert.equal(normalizeDetail(['  第一行  ', '', '第二行', '']), '  第一行  \n\n第二行');
  assert.equal(normalizeDetail(undefined), '');
  assert.equal(containsReservedMetadata('普通标题 🧠'), false);
  assert.equal(containsReservedMetadata('标题 📅 2026-01-01'), true);
});
