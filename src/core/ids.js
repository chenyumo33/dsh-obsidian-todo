import { randomBytes as nodeRandomBytes } from 'node:crypto';
import { ErrorCodes, TodoError } from './errors.js';
import { dateToUtcMs, formatLocalDate, isValidDate } from './dates.js';

/** Stable block id: ^td-YYYYMMDD-xxxxxx, six lowercase base36 random chars. */
export const ID_PATTERN = /^td-(\d{4})(\d{2})(\d{2})-([0-9a-z]{6})$/;
export const ID_SUFFIX_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
export const ID_SUFFIX_LENGTH = 6;

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidId(value) {
  if (typeof value !== 'string') return false;
  const match = ID_PATTERN.exec(value);
  if (!match) return false;
  return isValidDate(`${match[1]}-${match[2]}-${match[3]}`);
}

/**
 * @param {unknown} value
 * @param {string} [field]
 * @returns {string}
 */
export function assertId(value, field = 'id') {
  if (!isValidId(value)) {
    throw new TodoError(
      ErrorCodes.VALIDATION_ERROR,
      `${field}: 需要形如 td-20260131-a1b2c3 的稳定 block id。`,
      { field, value },
    );
  }
  return /** @type {string} */ (value);
}

/**
 * Date stamp used in generated ids, YYYYMMDD in local calendar time.
 * @param {Date} [now]
 * @returns {string}
 */
export function dateStamp(now = new Date()) {
  return formatLocalDate(now).replaceAll('-', '');
}

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function suffixFromBytes(bytes) {
  let suffix = '';
  for (let i = 0; i < ID_SUFFIX_LENGTH; i += 1) {
    suffix += ID_SUFFIX_ALPHABET[bytes[i] % ID_SUFFIX_ALPHABET.length];
  }
  return suffix;
}

/**
 * Generate a stable, unique id. Collisions with `isTaken` are retried; with the
 * default 36^6 (~2.2 billion) suffix space a collision is already unlikely.
 *
 * @param {object} [options]
 * @param {Date} [options.now] local calendar date source for the 8-digit stamp
 * @param {(id: string) => boolean} [options.isTaken] collision predicate
 * @param {(size: number) => Uint8Array} [options.randomBytes] injectable RNG
 * @param {number} [options.maxAttempts]
 * @returns {string}
 */
export function generateId({
  now = new Date(),
  isTaken = () => false,
  randomBytes = nodeRandomBytes,
  maxAttempts = 128,
} = {}) {
  const stamp = dateStamp(now);
  // Validate the stamp through the same path as parsed ids.
  dateToUtcMs(formatLocalDate(now));
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const bytes = randomBytes(ID_SUFFIX_LENGTH);
    if (!(bytes instanceof Uint8Array) || bytes.length < ID_SUFFIX_LENGTH) {
      throw new TodoError(ErrorCodes.IO_ERROR, '随机数生成器返回的字节数不足。');
    }
    const id = `td-${stamp}-${suffixFromBytes(bytes)}`;
    if (!isTaken(id)) return id;
  }
  throw new TodoError(ErrorCodes.IO_ERROR, '无法生成唯一的待办 ID，请重试。');
}

/**
 * @param {string} id
 * @returns {string} local calendar date encoded in the id (YYYY-MM-DD)
 */
export function idDate(id) {
  assertId(id);
  const match = /** @type {RegExpExecArray} */ (ID_PATTERN.exec(id));
  return `${match[1]}-${match[2]}-${match[3]}`;
}
