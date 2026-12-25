/**
 * Error taxonomy shared by the core, CLI and DSH host adapter.
 * Every operational failure carries a stable machine-readable code.
 */

export const ErrorCodes = Object.freeze({
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  NOT_FOUND: 'NOT_FOUND',
  ALREADY_EXISTS: 'ALREADY_EXISTS',
  DUPLICATE_ID: 'DUPLICATE_ID',
  CONFLICT: 'CONFLICT',
  UNSUPPORTED_ENCODING: 'UNSUPPORTED_ENCODING',
  UNSUPPORTED_LINE_ENDING: 'UNSUPPORTED_LINE_ENDING',
  MALFORMED_DOCUMENT: 'MALFORMED_DOCUMENT',
  LOCK_TIMEOUT: 'LOCK_TIMEOUT',
  UNDO_UNAVAILABLE: 'UNDO_UNAVAILABLE',
  IO_ERROR: 'IO_ERROR',
  NOT_CONFIGURED: 'NOT_CONFIGURED',
});

export class TodoError extends Error {
  /**
   * @param {string} code stable error code from ErrorCodes
   * @param {string} message human-readable message
   * @param {Record<string, unknown>} [details] structured, non-secret context
   * @param {unknown} [cause] original error, if any
   */
  constructor(code, message, details = {}, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'TodoError';
    this.code = code;
    this.details = details;
  }
}

/**
 * @param {unknown} error
 * @returns {error is TodoError}
 */
export function isTodoError(error) {
  return error instanceof TodoError;
}

/**
 * Coerce any thrown value into a TodoError without hiding the original message.
 * @param {unknown} error
 * @param {string} [fallbackCode]
 * @returns {TodoError}
 */
export function toTodoError(error, fallbackCode = ErrorCodes.IO_ERROR) {
  if (error instanceof TodoError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new TodoError(fallbackCode, message, {}, error);
}
