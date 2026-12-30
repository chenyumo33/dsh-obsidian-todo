import { ErrorCodes, TodoError } from './core/errors.js';
import { assertDate } from './core/dates.js';
import { literalLines } from './core/regions.js';
import { assertTodoText, parseDocument, splitLinesWithOffsets } from './core/markdown.js';
import { getTodayView } from './core/today.js';

export const PROJECTION_START = '<!-- dsh-todo:projection:start -->';
export const PROJECTION_END = '<!-- dsh-todo:projection:end -->';
const PRIORITY_LABEL = Object.freeze({ highest: '最高', high: '高', medium: '中', low: '低' });

/**
 * @param {string} noteName
 * @returns {string}
 */
function normalizeNoteTarget(noteName) {
  if (typeof noteName !== 'string' || noteName.trim() === '') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'noteName 不能为空。');
  }
  const target = noteName.trim().replace(/\.md$/i, '');
  if (!target || /[#^[\]|\r\n\0]/.test(target)) {
    throw new TodoError(
      ErrorCodes.VALIDATION_ERROR,
      'noteName 不能包含 # ^ [ ] | 或换行；请只传笔记名或文件夹/笔记名。',
    );
  }
  return target;
}

/**
 * Make a title safe inside an Obsidian wikilink alias. Full-width lookalikes
 * avoid breaking the link without dropping any visible characters.
 * @param {string} title
 * @returns {string}
 */
function linkAlias(title) {
  return String(title)
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '｜')
    .replace(/\[/g, '［')
    .replace(/\]/g, '］')
    .replace(/#/g, '＃')
    .replace(/\^/g, '＾');
}

/**
 * Render a diary projection made only of wikilinks (no checkboxes, no copied
 * task state). Obsidian renders the link; clicking it jumps to the SSOT task
 * block, where completion is actually toggled.
 *
 * @param {object} options
 * @param {string} options.noteName note name (or folder/note) of the SSOT note
 * @param {string} options.date YYYY-MM-DD view date
 * @param {string | { tasks: object[] } | object[]} options.source Markdown text, parsed document or task array
 * @returns {string} marker-wrapped Markdown block
 */
export function renderWikilinkProjection({ noteName, date, source }) {
  const target = normalizeNoteTarget(noteName);
  assertDate(date, 'date');
  // Check the complete note before filtering: archived, future and done
  // rows can all make an otherwise valid Obsidian block reference ambiguous.
  const parsed = typeof source === 'string' ? parseDocument(source) : source;
  const rows = Array.isArray(parsed) ? parsed : [...(parsed?.tasks ?? []), ...(parsed?.archivedTasks ?? [])];
  const seen = new Set();
  for (const { id } of rows) {
    if (!id) continue;
    if (seen.has(id)) {
      throw new TodoError(ErrorCodes.DUPLICATE_ID, '待办里有重复的块 ID。请先运行 sync --check 核对，再生成投影。', { id });
    }
    seen.add(id);
  }
  const view = getTodayView(parsed, date);
  const lines = [
    PROJECTION_START,
    `### 今日待办 · ${date}`,
    '',
  ];
  if (view.items.length === 0) {
    lines.push('- 今天没有到期的待办。');
  } else {
    for (const item of view.items) {
      if (!item.id) {
        lines.push(`- ${linkAlias(item.title)}（缺少 block id，无法链接）`);
        continue;
      }
      const alias = linkAlias(item.title || '（无标题）');
      const meta = [];
      meta.push(item.status === 'overdue' ? `逾期 ${item.overdueDays} 天` : '今天');
      if (item.priority && PRIORITY_LABEL[item.priority]) meta.push(PRIORITY_LABEL[item.priority]);
      if (item.due) meta.push(`截止 ${item.due}`);
      lines.push(`- [[${target}#^${item.id}|${alias}]] · ${meta.join(' · ')}`);
    }
  }
  lines.push(PROJECTION_END);
  return lines.join('\n');
}

/**
 * Insert or replace one managed projection block inside diary text. Pure
 * function: callers decide when/where to persist the returned text. Content
 * outside the projection markers is preserved byte-for-byte.
 *
 * @param {string} diaryText LF-only diary text
 * @param {string} projectionBlock output of renderWikilinkProjection
 * @returns {{ text: string, changed: boolean, mode: 'replaced'|'appended'|'unchanged' }}
 */
export function upsertProjectionBlock(diaryText, projectionBlock) {
  assertTodoText(diaryText);
  if (typeof projectionBlock !== 'string') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'projectionBlock 必须是文本。');
  }
  if (projectionBlock.includes('\r') || projectionBlock.startsWith('\uFEFF')) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'projectionBlock 必须使用 LF 且不能带 BOM。');
  }
  const block = projectionBlock.replace(/\n+$/, '');
  const blockLines = block.split('\n');
  if (block.includes('\0') || blockLines[0] !== PROJECTION_START || blockLines.at(-1) !== PROJECTION_END ||
      blockLines.slice(1, -1).some((s) => [PROJECTION_START, PROJECTION_END].includes(s.trim()))) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '投影内容必须由一对完整的投影标记包围。');
  }
  try {
    literalLines(blockLines.map((text) => ({ text })));
  } catch (error) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '投影内容包含未闭合的 Markdown 区域。', {}, error);
  }
  const { lines } = splitLinesWithOffsets(diaryText);
  const hidden = literalLines(lines);
  const starts = [];
  const ends = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (hidden.has(i)) continue;
    const trimmed = lines[i].text.trim();
    if (trimmed === PROJECTION_START) starts.push(i);
    else if (trimmed === PROJECTION_END) ends.push(i);
  }
  if (starts.length !== ends.length || starts.length > 1) {
    throw new TodoError(
      ErrorCodes.MALFORMED_DOCUMENT,
      '日记里的 dsh-todo:projection 标记不成对；请先修复标记再写入投影。',
      { starts, ends },
    );
  }
  if (starts.length === 1) {
    if (starts[0] >= ends[0]) {
      throw new TodoError(ErrorCodes.MALFORMED_DOCUMENT, '投影区标记顺序错误：start 必须在 end 之前。');
    }
    const startOffset = lines[starts[0]].start;
    const endOffset = lines[ends[0]].end;
    const next = diaryText.slice(0, startOffset) + block + diaryText.slice(endOffset);
    return { text: next, changed: next !== diaryText, mode: next === diaryText ? 'unchanged' : 'replaced' };
  }
  const trailing = diaryText.endsWith('\n');
  let next;
  if (diaryText === '') {
    next = trailing ? `${block}\n` : block;
  } else {
    let prefix = diaryText;
    if (!prefix.endsWith('\n')) prefix += '\n\n';
    else if (!prefix.endsWith('\n\n')) prefix += '\n';
    next = prefix + block + (trailing ? '\n' : '');
  }
  return { text: next, changed: next !== diaryText, mode: 'appended' };
}
