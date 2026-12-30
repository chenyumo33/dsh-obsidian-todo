import { ErrorCodes, TodoError } from './errors.js';
import { normalizeOptionalDate, todayLocal } from './dates.js';
import { assertId, generateId, isValidId } from './ids.js';
import {
  ARCHIVE_END,
  ARCHIVE_START,
  normalizeDetail,
  normalizePriority,
  normalizeTitle,
  parseDocument,
  serializeTask,
} from './markdown.js';

const CREATE_KEYS = new Set([
  'id',
  'title',
  'detail',
  'completed',
  'priority',
  'created',
  'start',
  'scheduled',
  'due',
  'done',
  'cancelled',
]);
const PATCH_KEYS = new Set([...CREATE_KEYS].filter((key) => key !== 'id'));
const DATE_FIELDS = ['created', 'start', 'scheduled', 'due', 'done', 'cancelled'];
const COMPARE_FIELDS = [
  'title',
  'detail',
  'completed',
  'priority',
  'created',
  'start',
  'scheduled',
  'due',
  'done',
  'cancelled',
];

/**
 * @param {unknown} value
 * @param {string} message
 * @returns {asserts value is Record<string, any>}
 */
function assertPlainObject(value, message) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, message);
  }
}

/**
 * @param {Record<string, unknown>} input
 * @param {Set<string>} allowed
 * @param {string} context
 */
function rejectUnknownKeys(input, allowed, context) {
  const unknown = Object.keys(input).filter((key) => !allowed.has(key));
  if (unknown.length > 0) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, `${context} 包含不支持的字段：${unknown.join(', ')}`, {
      fields: unknown,
    });
  }
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {boolean}
 */
function assertBoolean(value, field) {
  if (typeof value !== 'boolean') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, `${field} 必须是布尔值。`, { field, value });
  }
  return value;
}

/**
 * Validate and normalize all fields of a new task. The returned object excludes
 * id and parser location fields.
 * @param {unknown} input
 * @param {{ now?: Date }} [options]
 */
function normalizeCreateInput(input, { now = new Date() } = {}) {
  assertPlainObject(input, '创建任务需要一个对象。');
  rejectUnknownKeys(input, CREATE_KEYS, '创建任务');
  const completed = input.completed === undefined ? false : assertBoolean(input.completed, 'completed');
  const priority = input.priority === undefined ? null : normalizePriority(input.priority);
  /** @type {Record<string, string|null>} */
  const dates = {};
  for (const field of DATE_FIELDS) {
    dates[field] = normalizeOptionalDate(input[field], field) ?? null;
  }
  if (completed && input.done === undefined) dates.done = todayLocal(now);
  return {
    title: normalizeTitle(input.title),
    detail: normalizeDetail(input.detail ?? ''),
    completed,
    priority,
    created: dates.created,
    start: dates.start,
    scheduled: dates.scheduled,
    due: dates.due,
    done: dates.done,
    cancelled: dates.cancelled,
  };
}

/**
 * Apply a partial patch to an existing task, returning canonical logical
 * fields. Completion transitions manage the Tasks done date; an explicit
 * patch.done always wins.
 * @param {object} existing
 * @param {unknown} patch
 * @param {{ now?: Date }} [options]
 */
export function applyTaskPatch(existing, patch, { now = new Date() } = {}) {
  assertPlainObject(patch, 'patch 必须是一个对象。');
  rejectUnknownKeys(patch, PATCH_KEYS, 'patch');
  const next = taskFields(existing);
  if (next.id) delete next.id;
  if (Object.hasOwn(patch, 'title')) next.title = normalizeTitle(patch.title);
  if (Object.hasOwn(patch, 'detail')) next.detail = normalizeDetail(patch.detail);
  if (Object.hasOwn(patch, 'priority')) next.priority = normalizePriority(patch.priority);
  if (Object.hasOwn(patch, 'completed')) next.completed = assertBoolean(patch.completed, 'completed');
  for (const field of DATE_FIELDS) {
    if (Object.hasOwn(patch, field)) {
      next[field] = normalizeOptionalDate(patch[field], field) ?? null;
    }
  }
  const completedChanged =
    Object.hasOwn(patch, 'completed') && next.completed !== Boolean(existing.completed);
  if (completedChanged) {
    if (next.completed) {
      if (!Object.hasOwn(patch, 'done') && next.done === null) next.done = todayLocal(now);
    } else if (!Object.hasOwn(patch, 'done')) {
      next.done = null;
    }
  }
  return next;
}

/**
 * Plain logical fields of a task (no parser offsets or archived flag).
 * @param {object} task
 * @returns {Record<string, any>}
 */
export function taskFields(task) {
  return {
    id: task.id ?? null,
    title: task.title,
    detail: task.detail ?? '',
    completed: Boolean(task.completed),
    priority: task.priority ?? null,
    created: task.created ?? null,
    start: task.start ?? null,
    scheduled: task.scheduled ?? null,
    due: task.due ?? null,
    done: task.done ?? null,
    cancelled: task.cancelled ?? null,
  };
}

/**
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 * @returns {boolean}
 */
function fieldsEqual(a, b) {
  return COMPARE_FIELDS.every((field) => (a[field] ?? null) === (b[field] ?? null));
}

/**
 * Find one task by id across active/archive regions. Duplicate ids are an
 * error, never resolved by guessing which occurrence was meant.
 * @param {ReturnType<typeof parseDocument>} doc
 * @param {unknown} id
 * @param {{ includeArchived?: boolean }} [options]
 */
export function findTask(doc, id, { includeArchived = true } = {}) {
  const validId = assertId(id);
  const holders = doc.allTasks.filter((task) => task.id === validId);
  if (holders.length > 1) {
    throw new TodoError(
      ErrorCodes.DUPLICATE_ID,
      `block id ${validId} 在文件中出现多次，请先运行 dsh-todo sync 修复 ID。`,
      { id: validId, lines: holders.map((task) => task.line + 1) },
    );
  }
  if (holders.length === 0) {
    throw new TodoError(ErrorCodes.NOT_FOUND, `找不到 id 为 ${validId} 的待办。`, { id: validId });
  }
  const task = holders[0];
  if (task.archived && !includeArchived) {
    throw new TodoError(
      ErrorCodes.NOT_FOUND,
      `id ${validId} 位于归档区，不能作为活动待办修改；可用 undo 恢复上一次归档。`,
      { id: validId, archived: true },
    );
  }
  return task;
}

/**
 * Look up a task in raw text, including archived tasks.
 * @param {string} text
 * @param {string} id
 */
export function getTaskInText(text, id) {
  const doc = parseDocument(text);
  return findTask(doc, id, { includeArchived: true });
}

/**
 * Append a complete block at the end of the document, preserving whether the
 * original text ended with a newline.
 * @param {string} text
 * @param {string} block
 * @returns {string}
 */
function appendBlockAtEnd(text, block) {
  const trailing = text.endsWith('\n');
  if (text === '') return trailing ? `${block}\n` : block;
  let prefix = text;
  if (!prefix.endsWith('\n')) prefix += '\n\n';
  else if (!prefix.endsWith('\n\n')) prefix += '\n';
  return prefix + block + (trailing ? '\n' : '');
}

/**
 * Add a task to in-memory text. Only the insertion point changes; every other
 * byte (including CR-free LF and trailing-newline policy) is preserved.
 * @param {string} text
 * @param {object} input
 * @param {{ now?: Date, randomBytes?: (size: number) => Uint8Array }} [options]
 */
export function addTaskToText(text, input, { now = new Date(), randomBytes } = {}) {
  const doc = parseDocument(text);
  const fields = normalizeCreateInput(input, { now });
  let id;
  if (input.id !== undefined && input.id !== null && input.id !== '') {
    id = assertId(input.id);
    if (doc.allTasks.some((task) => task.id === id)) {
      throw new TodoError(ErrorCodes.DUPLICATE_ID, `block id ${id} 已存在。`, { id });
    }
  } else {
    const taken = new Set(doc.allTasks.map((task) => task.id).filter(Boolean));
    id = generateId({ now, isTaken: (candidate) => taken.has(candidate), randomBytes });
  }
  const task = { id, ...fields };
  const block = serializeTask(task);
  let next;
  if (doc.archive) {
    const pos = doc.lines[doc.archive.regionStartLine].start;
    let before = text.slice(0, pos);
    const after = text.slice(pos);
    if (before !== '') {
      if (!before.endsWith('\n')) before += '\n\n';
      else if (!before.endsWith('\n\n')) before += '\n';
    }
    next = `${before}${block}\n\n${after}`;
  } else {
    next = appendBlockAtEnd(text, block);
  }
  return { text: next, changed: true, task: { ...task } };
}

/**
 * Replace only the target task block. Prefix before the task and suffix after
 * its last detail line are copied verbatim.
 * @param {string} text
 * @param {string} id
 * @param {unknown} patch
 * @param {{ now?: Date }} [options]
 */
export function updateTaskInText(text, id, patch, { now = new Date() } = {}) {
  const doc = parseDocument(text);
  const existing = findTask(doc, id, { includeArchived: false });
  const nextFields = applyTaskPatch(existing, patch, { now });
  if (fieldsEqual(nextFields, existing)) {
    return { text, changed: false, task: taskFields(existing) };
  }
  // Preserve the bytes of the untouched half of a task. A title change
  // must not normalize an externally edited detail's tabs or whitespace.
  const first = doc.lines[existing.line];
  const end = doc.lines[existing.endLine - 1].end;
  const serialized = serializeTask({ ...nextFields, id: existing.id });
  const lineBreak = serialized.indexOf('\n');
  const headerChanged = COMPARE_FIELDS.some((field) => field !== 'detail' && nextFields[field] !== existing[field]);
  const header = headerChanged ? serialized.split('\n', 1)[0] : first.text;
  const detail = nextFields.detail === existing.detail
    ? text.slice(first.end, end)
    : lineBreak < 0 ? '' : serialized.slice(lineBreak);
  const next = text.slice(0, first.start) + header + detail + text.slice(end);
  return {
    text: next,
    changed: true,
    task: { id: existing.id, ...nextFields },
  };
}

/**
 * Toggle completion. With `completed` given, acts as an idempotent set.
 * @param {string} text
 * @param {string} id
 * @param {{ completed?: boolean, now?: Date }} [options]
 */
export function toggleTaskInText(text, id, { completed, now = new Date() } = {}) {
  const doc = parseDocument(text);
  const existing = findTask(doc, id, { includeArchived: false });
  const target = completed === undefined ? !existing.completed : assertBoolean(completed, 'completed');
  return updateTaskInText(text, id, { completed: target }, { now });
}

/**
 * Soft-delete: move a task block into the managed archive area, marking it
 * completed with a done date when it was still open. The active task and its
 * immediately following blank separator lines are removed.
 * @param {string} text
 * @param {string} id
 * @param {{ now?: Date }} [options]
 */
export function archiveTaskInText(text, id, { now = new Date() } = {}) {
  const doc = parseDocument(text);
  const existing = findTask(doc, id, { includeArchived: false });
  const archivedFields = {
    ...applyTaskPatch(existing, { completed: true }, { now }),
  };
  if (!existing.completed) archivedFields.done = existing.done ?? todayLocal(now);
  const archivedTask = { id: existing.id, ...archivedFields, archived: true };
  const block = serializeTask(archivedTask);

  let endLine = existing.endLine;
  while (endLine < doc.lines.length && doc.lines[endLine].text.trim() === '') endLine += 1;
  const startOffset = doc.lines[existing.line].start;
  const endOffset = endLine < doc.lines.length ? doc.lines[endLine].start : text.length;
  const without = text.slice(0, startOffset) + text.slice(endOffset);
  const withoutDoc = parseDocument(without);

  let next;
  if (withoutDoc.archive) {
    const pos = withoutDoc.lines[withoutDoc.archive.endMarkerLine].start;
    let before = without.slice(0, pos);
    const after = without.slice(pos);
    if (before !== '' && !before.endsWith('\n')) before += '\n';
    next = `${before}${block}\n${after}`;
  } else {
    // The archive section is appended at the end of the file, so the original
    // file's trailing-newline policy is what must survive. `without` may end
    // with separator newlines that used to sit before the removed task.
    const trailing = text.endsWith('\n');
    const archiveBody = `## 归档\n\n${ARCHIVE_START}\n${block}\n${ARCHIVE_END}`;
    if (without === '') {
      next = trailing ? `${archiveBody}\n` : archiveBody;
    } else {
      let prefix = without;
      if (!prefix.endsWith('\n')) prefix += '\n\n';
      else if (!prefix.endsWith('\n\n')) prefix += '\n';
      next = prefix + archiveBody + (trailing ? '\n' : '');
    }
  }
  return { text: next, changed: true, task: { ...archivedTask }, archivedFromId: existing.id };
}

/**
 * Assign ids to tasks that lack one and replace later occurrences of duplicate
 * ids. The first occurrence of a duplicate keeps its id. Only affected task
 * lines are rewritten; every other byte is kept.
 *
 * @param {string} text
 * @param {{ now?: Date, randomBytes?: (size: number) => Uint8Array }} [options]
 */
export function ensureIdsInText(text, { now = new Date(), randomBytes } = {}) {
  const doc = parseDocument(text);
  const reserved = new Set(doc.allTasks.map((task) => task.id).filter((id) => isValidId(id)));
  const seen = new Set();
  const protectedLines = new Set(doc.issues.filter((issue) => issue.protected).map((issue) => issue.line));
  /** @type {{ task: object, newId: string }[]} */
  const changes = [];
  for (const task of doc.allTasks) {
    if (protectedLines.has(task.line + 1)) continue;
    if (task.id && !seen.has(task.id)) {
      seen.add(task.id);
      continue;
    }
    const newId = generateId({
      now,
      randomBytes,
      isTaken: (candidate) => reserved.has(candidate) || seen.has(candidate),
    });
    reserved.add(newId);
    seen.add(newId);
    changes.push({ task, newId });
  }
  if (changes.length === 0) return { text, changed: false, assignments: [] };

  const pieces = [];
  let cursor = 0;
  const assignments = [];
  for (const { task, newId } of changes) {
    const record = doc.lines[task.line];
    // Replace just the suffix. Re-serializing a hand-edited line would
    // collapse spaces and silently reorder or discard repeated metadata.
    const end = record.text.replace(/[ \t]+$/, '').length;
    const start = task.id ? end - task.id.length : end;
    const newLine = record.text.slice(0, start) + (task.id ? '' : ' ^') + newId + record.text.slice(end);
    pieces.push(text.slice(cursor, record.start), newLine);
    cursor = record.end;
    assignments.push({
      line: task.line + 1,
      oldId: task.id ?? null,
      newId,
      archived: Boolean(task.archived),
    });
  }
  pieces.push(text.slice(cursor));
  return { text: pieces.join(''), changed: true, assignments };
}

/**
 * Deterministic starter note used by `dsh-todo init`. No sample task is added,
 * so a new file starts clean.
 * @returns {string}
 */
export function createInitialNoteText() {
  return [
    '# 我的待办',
    '',
    '> 本文件是个人待办的唯一事实源，可直接在 Obsidian 中阅读、勾选和编辑。',
    '> 每条任务的稳定 block id 写在行尾（例如 `^td-20260131-a1b2c3`），请不要手工改动。',
    '> 日期使用 YYYY-MM-DD；优先级用 🔺（最高）/⏫（高）/🔼（中）/🔽（低）。',
    '> 缩进在任务行下方的内容是详情；归档任务由 dsh-todo 移动到文末的归档区。',
    '',
  ].join('\n');
}
