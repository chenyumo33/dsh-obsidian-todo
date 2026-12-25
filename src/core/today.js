import { ErrorCodes, TodoError } from './errors.js';
import { assertDate, compareOptionalDates, daysBetween } from './dates.js';
import { parseDocument, publicTask } from './markdown.js';

/** Lower number sorts first. */
export const PRIORITY_RANK = Object.freeze({
  highest: 0,
  high: 1,
  medium: 2,
  low: 3,
});

/**
 * Extract the active-task list from raw text, a parsed document, or an array.
 * @param {string | { tasks: object[] } | object[]} source
 * @returns {object[]}
 */
function toTasks(source) {
  if (typeof source === 'string') return parseDocument(source).tasks;
  if (Array.isArray(source)) return source;
  if (source && typeof source === 'object' && Array.isArray(source.tasks)) return source.tasks;
  throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'today 视图需要 Markdown 文本、解析结果或任务数组。');
}

/**
 * Is this open task actionable on `date`? A task is included when it is not
 * completed and either scheduled on/before the date or due on/before the date.
 * @param {object} task
 * @param {string} date
 * @returns {boolean}
 */
export function isDueForDay(task, date) {
  if (task.completed) return false;
  const scheduledHit = Boolean(task.scheduled && task.scheduled <= date);
  const dueHit = Boolean(task.due && task.due <= date);
  return scheduledHit || dueHit;
}

/**
 * Overdue is judged by the due date when present; otherwise the scheduled date
 * acts as the deadline. This avoids flagging a task as overdue merely because
 * its start/scheduled day was yesterday while it is still due later.
 * @param {object} task
 * @param {string} date
 * @returns {{ status: 'overdue'|'today', overdueDays: number, sortDate: string|null }}
 */
export function classifyForDay(task, date) {
  const sortDate = task.due ?? task.scheduled ?? null;
  const overdue = Boolean(
    (task.due && task.due < date) || (!task.due && task.scheduled && task.scheduled < date),
  );
  return {
    status: overdue ? 'overdue' : 'today',
    overdueDays: overdue && sortDate ? daysBetween(sortDate, date) : 0,
    sortDate,
  };
}

/**
 * Compare two tasks for the day view: overdue before today, then nearest due
 * date (scheduled when there is no due date), then priority high→low, then id.
 * @param {object} a
 * @param {object} b
 * @param {string} date
 */
export function compareTasksForDay(a, b, date) {
  const ca = classifyForDay(a, date);
  const cb = classifyForDay(b, date);
  const rankA = ca.status === 'overdue' ? 0 : 1;
  const rankB = cb.status === 'overdue' ? 0 : 1;
  if (rankA !== rankB) return rankA - rankB;
  const dateOrder = compareOptionalDates(ca.sortDate, cb.sortDate);
  if (dateOrder !== 0) return dateOrder;
  const pa = PRIORITY_RANK[a.priority] ?? 99;
  const pb = PRIORITY_RANK[b.priority] ?? 99;
  if (pa !== pb) return pa - pb;
  return String(a.id ?? '').localeCompare(String(b.id ?? ''));
}

/**
 * Build the "today" view for a given local calendar date.
 *
 * Completed tasks are never included, even if they were due earlier. Undated
 * tasks are not included. Returned items are plain clones (no parser line
 * offsets) augmented with `status`, `overdueDays`, and `sortDate`.
 *
 * @param {string | { tasks: object[] } | object[]} source
 * @param {string} date YYYY-MM-DD
 * @returns {{ date: string, items: object[], overdue: object[], today: object[], counts: { total: number, overdue: number, today: number } }}
 */
export function getTodayView(source, date) {
  assertDate(date, 'date');
  const tasks = toTasks(source).filter((task) => isDueForDay(task, date));
  const sorted = [...tasks].sort((a, b) => compareTasksForDay(a, b, date));
  const items = sorted.map((task) => {
    const info = classifyForDay(task, date);
    return { ...publicTask(task), ...info };
  });
  const overdue = items.filter((item) => item.status === 'overdue');
  const today = items.filter((item) => item.status === 'today');
  return {
    date,
    items,
    overdue,
    today,
    counts: { total: items.length, overdue: overdue.length, today: today.length },
  };
}
