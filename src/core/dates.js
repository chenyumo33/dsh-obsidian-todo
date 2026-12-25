import { ErrorCodes, TodoError } from './errors.js';

/** Strict ISO calendar date; Tasks supports dates without a time component. */
export const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
export const DATE_ONLY_HINT = '日期必须是有效的 YYYY-MM-DD（例如 2026-01-31）。';

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidDate(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * @param {unknown} value
 * @param {string} [field]
 * @returns {string}
 */
export function assertDate(value, field = 'date') {
  if (!isValidDate(value)) {
    throw new TodoError(
      ErrorCodes.VALIDATION_ERROR,
      `${field}: ${DATE_ONLY_HINT}`,
      { field, value },
    );
  }
  return /** @type {string} */ (value);
}

/**
 * Normalize a nullable date field. `undefined` means "not provided" and is
 * returned as undefined; null or an empty string clears the field.
 * @param {unknown} value
 * @param {string} [field]
 * @returns {string | null | undefined}
 */
export function normalizeOptionalDate(value, field = 'date') {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return assertDate(value, field);
}

/**
 * Local calendar date formatted as YYYY-MM-DD.
 * @param {Date} [date]
 * @returns {string}
 */
export function formatLocalDate(date = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '无法格式化无效的 Date。');
  }
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * @param {Date} [date]
 * @returns {string}
 */
export function todayLocal(date = new Date()) {
  return formatLocalDate(date);
}

/**
 * Convert a validated YYYY-MM-DD into a UTC-midnight timestamp. Calendar math
 * uses UTC so DST transitions never change a day count.
 * @param {string} date
 * @returns {number}
 */
export function dateToUtcMs(date) {
  assertDate(date);
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

/**
 * @param {string} date
 * @param {number} days
 * @returns {string}
 */
export function addDays(date, days) {
  assertDate(date);
  if (!Number.isInteger(days)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'addDays: days 必须是整数。');
  }
  const value = new Date(dateToUtcMs(date) + days * 86_400_000);
  return value.toISOString().slice(0, 10);
}

/**
 * Whole calendar days from `from` to `to` (positive when `to` is later).
 * @param {string} from
 * @param {string} to
 * @returns {number}
 */
export function daysBetween(from, to) {
  return Math.round((dateToUtcMs(to) - dateToUtcMs(from)) / 86_400_000);
}

/**
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 * @returns {number} -1, 0 or 1; null-ish sorts last
 */
export function compareOptionalDates(a, b) {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a < b ? -1 : a > b ? 1 : 0;
}
