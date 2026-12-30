import { ErrorCodes, TodoError } from './errors.js';
import { isValidDate } from './dates.js';
import { literalLines } from './regions.js';
import { isValidId } from './ids.js';

/** Managed archive markers. Lines equal to these markers are reserved. */
export const ARCHIVE_START = '<!-- dsh-todo:archive:start -->';
export const ARCHIVE_END = '<!-- dsh-todo:archive:end -->';

/** Canonical priority metadata. */
export const PRIORITY_EMOJI = Object.freeze({
  highest: '🔺',
  high: '⏫',
  medium: '🔼',
  low: '🔽',
});

/** @type {Record<string, string>} */
export const EMOJI_PRIORITY = Object.freeze(
  Object.fromEntries(Object.entries(PRIORITY_EMOJI).map(([name, emoji]) => [emoji, name])),
);

/** Task date fields in canonical serialization order, with their Tasks emoji. */
export const DATE_FIELDS = Object.freeze([
  ['created', '➕'],
  ['start', '🛫'],
  ['scheduled', '⏳'],
  ['due', '📅'],
  ['done', '✅'],
  ['cancelled', '❌'],
]);

/** @type {Record<string, string>} */
export const EMOJI_DATE_FIELD = Object.freeze(
  Object.fromEntries(DATE_FIELDS.map(([field, emoji]) => [emoji, field])),
);

const TASK_LINE_PATTERN = /^- \[([ xX])\](?: (.*))?$/;
const ID_AT_END_PATTERN = /(?:^|[ \t])\^(td-\d{8}-[a-z0-9]{6})[ \t]*$/;
// A custom Obsidian anchor (or a malformed td- anchor) is user data.
// Never append a second ID, and never rewrite the original identifier.
const BLOCK_ANCHOR = /(?:^|[ \t])\^[A-Za-z0-9-]+[ \t]*$/;
const DATE_MARKER_SOURCE = `(${DATE_FIELDS.map(([, emoji]) => emoji).join('|')})\\uFE0F?[ \\t]*(\\d{4}-\\d{2}-\\d{2})(?=[ \\t]|$)`;
const PRIORITY_SOURCE = `(${Object.values(PRIORITY_EMOJI).join('|')})\\uFE0F?`;
const EMPTY_METADATA = Object.freeze({
  priority: null,
  created: null,
  start: null,
  scheduled: null,
  due: null,
  done: null,
  cancelled: null,
});

/**
 * @param {string} line
 * @returns {boolean}
 */
export function isArchiveMarker(line) {
  const trimmed = line.trim();
  return trimmed === ARCHIVE_START || trimmed === ARCHIVE_END;
}

/**
 * @param {string} title
 * @returns {boolean} true when serializing this title would re-parse as metadata
 */
export function containsReservedMetadata(title) {
  // Invalid dates stay literal; a later valid marker is still reserved.
  for (const match of title.matchAll(new RegExp(DATE_MARKER_SOURCE, 'gu'))) {
    if (isValidDate(match[2])) return true;
  }
  return new RegExp(PRIORITY_SOURCE, 'u').test(title);
}

/**
 * Parse one top-level task line. Indented lines are never tasks. Metadata may
 * appear in any order; recognized metadata is removed from the title, while
 * unknown emoji/text stay in the title. Malformed dates stay literal text.
 *
 * @param {string} line a single line without its newline
 * @returns {null | { id: string|null, title: string, completed: boolean,
 *   priority: string|null, created: string|null, start: string|null,
 *   scheduled: string|null, due: string|null, done: string|null,
 *   cancelled: string|null }}
 */
export function parseTaskLine(line) {
  if (typeof line !== 'string' || /^[ \t]/.test(line)) return null;
  const match = TASK_LINE_PATTERN.exec(line);
  if (!match) return null;
  const completed = match[1].toLowerCase() === 'x';
  let rest = match[2] ?? '';

  let id = null;
  const idMatch = ID_AT_END_PATTERN.exec(rest);
  if (idMatch && isValidId(idMatch[1])) {
    id = idMatch[1];
    rest = rest.slice(0, idMatch.index);
  }

  /** @type {Record<string, string|null>} */
  const metadata = { ...EMPTY_METADATA };
  const datePattern = new RegExp(DATE_MARKER_SOURCE, 'gu');
  rest = rest.replace(datePattern, (whole, emoji, date) => {
    if (!isValidDate(date)) return whole;
    metadata[EMOJI_DATE_FIELD[emoji]] = date;
    return ' ';
  });
  const priorityPattern = new RegExp(PRIORITY_SOURCE, 'gu');
  rest = rest.replace(priorityPattern, (whole, emoji) => {
    metadata.priority = EMOJI_PRIORITY[emoji];
    return ' ';
  });
  const title = rest.replace(/[ \t]+/g, ' ').trim();

  return {
    id,
    title,
    completed,
    priority: metadata.priority,
    created: metadata.created,
    start: metadata.start,
    scheduled: metadata.scheduled,
    due: metadata.due,
    done: metadata.done,
    cancelled: metadata.cancelled,
  };
}

/**
 * Split text into line records with absolute offsets. `lines` never contains a
 * synthetic empty record for the final newline.
 * @param {string} text
 * @returns {{ lines: { text: string, start: number, end: number }[], trailingNewline: boolean }}
 */
export function splitLinesWithOffsets(text) {
  const trailingNewline = text.endsWith('\n');
  const raw = text.split('\n');
  if (raw[raw.length - 1] === '') raw.pop();
  /** @type {{ text: string, start: number, end: number }[]} */
  const lines = [];
  let offset = 0;
  for (const lineText of raw) {
    lines.push({ text: lineText, start: offset, end: offset + lineText.length });
    offset += lineText.length + 1;
  }
  return { lines, trailingNewline };
}

/**
 * Validate the LF/UTF-8 no-BOM text invariant. BOM, CR and lone CR are rejected
 * rather than normalized, so every untouched byte stays exactly as it was.
 * @param {unknown} text
 */
export function assertTodoText(text) {
  if (typeof text !== 'string') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '待办内容必须是字符串。');
  }
  if (text.startsWith('\uFEFF')) {
    throw new TodoError(
      ErrorCodes.UNSUPPORTED_ENCODING,
      '检测到 UTF-8 BOM。请先把文件另存为 UTF-8 无 BOM，再使用 dsh-todo。',
    );
  }
  if (text.includes('\r')) {
    throw new TodoError(
      ErrorCodes.UNSUPPORTED_LINE_ENDING,
      '检测到 CR/CRLF 换行。请先把文件转换为 LF（\\n）换行，再使用 dsh-todo。',
    );
  }
  if (text.includes('\u0000')) {
    throw new TodoError(ErrorCodes.UNSUPPORTED_ENCODING, '待办文件包含 NUL 字节，不是有效的 Markdown 文本。');
  }
}

/**
 * @param {string[]} lines
 * @returns {string}
 */
function leadingWhitespace(lines) {
  const nonBlank = lines.filter((line) => line.trim() !== '');
  if (nonBlank.length === 0) return '';
  let prefix = (/^[ \t]*/.exec(nonBlank[0]) ?? [''])[0];
  for (const line of nonBlank.slice(1)) {
    const next = (/^[ \t]*/.exec(line) ?? [''])[0];
    let shared = 0;
    while (shared < prefix.length && shared < next.length && prefix[shared] === next[shared]) shared += 1;
    prefix = prefix.slice(0, shared);
    if (prefix === '') break;
  }
  return prefix;
}

/**
 * Dedent continuation lines by their common leading whitespace. Blank lines are
 * normalized to the empty string. The inverse serializer prefixes every
 * non-blank line with exactly two spaces.
 * @param {string[]} lines
 * @returns {string}
 */
export function dedentDetail(lines) {
  if (lines.length === 0) return '';
  const prefix = leadingWhitespace(lines);
  const result = lines.map((line) => (line.trim() === '' ? '' : line.slice(prefix.length)));
  while (result.length > 0 && result[0] === '') result.shift();
  while (result.length > 0 && result[result.length - 1] === '') result.pop();
  return result.join('\n');
}

/**
 * Parse top-level task blocks from a line range. Archive marker lines are not
 * passed into ranges. A block is its task line plus blank/indented continuation
 * lines; trailing blank separator lines are not part of the block.
 *
 * @param {{ text: string, start: number, end: number }[]} records
 * @param {number} from inclusive line index
 * @param {number} to exclusive line index
 * @param {boolean} archived
 * @param {Set<number>} hidden
 * @returns {object[]}
 */
function parseRegion(records, from, to, archived, hidden) {
  const tasks = [];
  let i = from;
  while (i < to) {
    const parsed = hidden.has(i) ? null : parseTaskLine(records[i].text);
    if (!parsed) {
      i += 1;
      continue;
    }
    const continuation = [];
    let j = i + 1;
    while (j < to && !hidden.has(j)) {
      const text = records[j].text;
      if (parseTaskLine(text)) break;
      if (text.trim() === '') {
        let k = j;
        while (k < to && records[k].text.trim() === '') k += 1;
        if (k < to && !hidden.has(k) && /^[ \t]/.test(records[k].text)) {
          while (j < k) {
            continuation.push(records[j].text);
            j += 1;
          }
          continue;
        }
        break;
      }
      if (!/^[ \t]/.test(text)) break;
      continuation.push(text);
      j += 1;
    }
    tasks.push({
      ...parsed,
      detail: dedentDetail(continuation),
      line: i,
      endLine: j,
      archived,
    });
    i = j > i ? j : i + 1;
  }
  return tasks;
}

/**
 * Parse a complete managed Markdown note.
 *
 * @param {string} text LF-only, UTF-8 decoded (no BOM) text
 * @returns {{
 *   tasks: object[], archivedTasks: object[], allTasks: object[],
 *   archive: { startMarkerLine: number, endMarkerLine: number, headingLine: number|null, regionStartLine: number }|null,
 *   lines: { text: string, start: number, end: number }[],
 *   trailingNewline: boolean, issues: object[], duplicateIds: string[]
 * }}
 */
export function parseDocument(text) {
  assertTodoText(text);
  const { lines, trailingNewline } = splitLinesWithOffsets(text);

  const hidden = literalLines(lines);
  const starts = [];
  const ends = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (hidden.has(i)) continue;
    const trimmed = lines[i].text.trim();
    if (trimmed === ARCHIVE_START) starts.push(i);
    else if (trimmed === ARCHIVE_END) ends.push(i);
  }
  if (starts.length !== ends.length || starts.length > 1) {
    throw new TodoError(
      ErrorCodes.MALFORMED_DOCUMENT,
      '归档区标记不成对：必须恰好各有一个 dsh-todo:archive:start / end 标记。',
      { starts, ends },
    );
  }
  let archive = null;
  if (starts.length === 1) {
    if (starts[0] >= ends[0]) {
      throw new TodoError(ErrorCodes.MALFORMED_DOCUMENT, '归档区标记顺序错误：start 必须在 end 之前。', {
        starts,
        ends,
      });
    }
    let headingLine = null;
    let cursor = starts[0] - 1;
    while (cursor >= 0 && lines[cursor].text.trim() === '') cursor -= 1;
    if (cursor >= 0 && !hidden.has(cursor) && lines[cursor].text.trim() === '## 归档') headingLine = cursor;
    archive = {
      startMarkerLine: starts[0],
      endMarkerLine: ends[0],
      headingLine,
      regionStartLine: headingLine ?? starts[0],
    };
  }

  let tasks;
  let archivedTasks;
  if (archive) {
    tasks = [
      ...parseRegion(lines, 0, archive.startMarkerLine, false, hidden),
      ...parseRegion(lines, archive.endMarkerLine + 1, lines.length, false, hidden),
    ];
    archivedTasks = parseRegion(lines, archive.startMarkerLine + 1, archive.endMarkerLine, true, hidden);
  } else {
    tasks = parseRegion(lines, 0, lines.length, false, hidden);
    archivedTasks = [];
  }
  tasks.sort((a, b) => a.line - b.line);
  const allTasks = [...tasks, ...archivedTasks].sort((a, b) => a.line - b.line);

  /** @type {Map<string, object[]>} */
  const byId = new Map();
  for (const task of allTasks) {
    if (!task.id) continue;
    const holders = byId.get(task.id) ?? [];
    holders.push(task);
    byId.set(task.id, holders);
  }
  const issues = [];
  const duplicateIds = [];
  for (const task of allTasks) {
    if (!task.id) {
      const line = task.line + 1;
      issues.push(BLOCK_ANCHOR.test(lines[task.line].text)
        ? { code: 'missing-id', line, protected: true, message: '已有自定义或格式异常的块 ID，已保留。请先在原笔记中核对引用。' }
        : { code: 'missing-id', line, message: '任务缺少合法的 block id。' });
    }
  }
  for (const [id, holders] of byId) {
    if (holders.length > 1) {
      duplicateIds.push(id);
      issues.push({
        code: 'duplicate-id',
        id,
        lines: holders.map((task) => task.line + 1),
        message: `block id ${id} 在文件中出现了 ${holders.length} 次。`,
      });
    }
  }
  duplicateIds.sort();

  return { tasks, archivedTasks, allTasks, archive, lines, trailingNewline, issues, duplicateIds };
}

/**
 * @param {unknown} value
 * @returns {string | null} canonical priority name or null
 */
export function normalizePriority(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string' && Object.hasOwn(PRIORITY_EMOJI, value)) return value;
  if (typeof value === 'string' && Object.hasOwn(EMOJI_PRIORITY, value)) return EMOJI_PRIORITY[value];
  throw new TodoError(
    ErrorCodes.VALIDATION_ERROR,
    'priority 只能是 highest / high / medium / low（或 null 清除）。',
    { value },
  );
}

/**
 * Validate and canonicalize a single-line title.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeTitle(value) {
  if (typeof value !== 'string') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '标题必须是文本。');
  }
  if (value.includes('\r') || value.includes('\n')) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '标题只能是一行；多行内容请写进详情。');
  }
  if (value.includes('\u0000')) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '标题不能包含 NUL 字符。');
  }
  const title = value.replace(/[ \t]+/g, ' ').trim();
  if (title === '') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '标题不能为空。');
  }
  if (BLOCK_ANCHOR.test(title)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '标题末尾已有块 ID。请勿在标题中手动追加第二个 ID。');
  }
  if (containsReservedMetadata(title)) {
    throw new TodoError(
      ErrorCodes.VALIDATION_ERROR,
      '标题里包含会被 Obsidian Tasks 当作日期/优先级的元数据 emoji。请把日期、优先级填到对应字段，或删掉这些 emoji。',
      { title },
    );
  }
  return title;
}

/**
 * Normalize free-form detail. The returned string is dedented logical content;
 * the serializer adds two-space continuation indentation.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeDetail(value) {
  if (value === null || value === undefined) return '';
  const text = Array.isArray(value) ? value.join('\n') : value;
  if (typeof text !== 'string') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '详情必须是文本（或文本行数组）。');
  }
  if (text.includes('\r')) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '详情只能使用 LF 换行。');
  }
  if (text.includes('\u0000')) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '详情不能包含 NUL 字符。');
  }
  const lines = text.split('\n');
  // parseDocument trims each line when recognizing archive boundaries.
  // Reject even a balanced pair here: it could silently capture other tasks.
  if (lines.some(isArchiveMarker)) {
    throw new TodoError(
      ErrorCodes.VALIDATION_ERROR,
      '详情里不能单独放一行归档区标记。请在标记前加说明文字，或移除该行。',
    );
  }
  while (lines.length > 0 && lines[0].trim() === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  return lines.join('\n');
}

/**
 * Serialize one complete task block (task line + indented detail). No trailing
 * newline is included.
 *
 * @param {object} task
 * @param {string} task.id
 * @param {string} task.title
 * @param {string|string[]} [task.detail]
 * @param {boolean} task.completed
 * @param {string|null} [task.priority]
 * @param {string|null} [task.created]
 * @param {string|null} [task.start]
 * @param {string|null} [task.scheduled]
 * @param {string|null} [task.due]
 * @param {string|null} [task.done]
 * @param {string|null} [task.cancelled]
 * @returns {string}
 */
export function serializeTask(task) {
  if (!task || typeof task !== 'object') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'serializeTask 需要一个任务对象。');
  }
  const id = task.id;
  if (!isValidId(id)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'serializeTask 需要合法的 block id。', { id });
  }
  if (typeof task.title !== 'string') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '标题必须是文本。');
  }
  if (task.title.includes('\r') || task.title.includes('\n') || task.title.includes('\u0000')) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '标题不能包含换行或 NUL。');
  }
  const title = task.title.replace(/[ \t]+/g, ' ').trim();
  if (BLOCK_ANCHOR.test(title)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '标题末尾已有块 ID。请勿在标题中手动追加第二个 ID。');
  }
  if (containsReservedMetadata(title)) {
    throw new TodoError(
      ErrorCodes.VALIDATION_ERROR,
      '标题里包含会被解析为日期/优先级的元数据 emoji，无法稳定序列化。',
    );
  }
  if (typeof task.completed !== 'boolean') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'completed 必须是布尔值。');
  }
  const priority = normalizePriority(task.priority);
  let line = `- [${task.completed ? 'x' : ' '}] ${title}`;
  if (priority) line += ` ${PRIORITY_EMOJI[priority]}`;
  for (const [field, emoji] of DATE_FIELDS) {
    const value = task[field] ?? null;
    if (value === null) continue;
    if (!isValidDate(value)) {
      throw new TodoError(ErrorCodes.VALIDATION_ERROR, `${field} 必须是有效的 YYYY-MM-DD 或 null。`, {
        field,
        value,
      });
    }
    line += ` ${emoji} ${value}`;
  }
  line += ` ^${id}`;

  const detail = normalizeDetail(task.detail);
  if (detail === '') return line;
  const detailLines = detail.split('\n').map((text) => (text === '' ? '' : `  ${text}`));
  return [line, ...detailLines].join('\n');
}

/**
 * Plain task object without parser location metadata, suitable for API output.
 * @param {object} task
 * @returns {object}
 */
export function publicTask(task) {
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
    archived: Boolean(task.archived),
  };
}
