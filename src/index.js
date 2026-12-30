export { ErrorCodes, TodoError, isTodoError, toTodoError } from './core/errors.js';
export {
  DATE_PATTERN,
  assertDate,
  compareOptionalDates,
  dateToUtcMs,
  addDays,
  daysBetween,
  formatLocalDate,
  isValidDate,
  normalizeOptionalDate,
  todayLocal,
} from './core/dates.js';
export {
  ID_PATTERN, ID_SUFFIX_ALPHABET, ID_SUFFIX_LENGTH, assertId, dateStamp, generateId, idDate, isValidId,
} from './core/ids.js';
export {
  ARCHIVE_START,
  ARCHIVE_END,
  PRIORITY_EMOJI,
  EMOJI_PRIORITY,
  DATE_FIELDS,
  EMOJI_DATE_FIELD,
  assertTodoText,
  dedentDetail,
  isArchiveMarker,
  splitLinesWithOffsets,
  containsReservedMetadata,
  parseTaskLine,
  parseDocument,
  serializeTask,
  normalizePriority,
  normalizeTitle,
  normalizeDetail,
  publicTask,
} from './core/markdown.js';
export {
  taskFields,
  applyTaskPatch,
  findTask,
  getTaskInText,
  addTaskToText,
  updateTaskInText,
  toggleTaskInText,
  archiveTaskInText,
  ensureIdsInText,
  createInitialNoteText,
} from './core/document.js';
export {
  PRIORITY_RANK,
  isDueForDay,
  classifyForDay,
  compareTasksForDay,
  getTodayView,
} from './core/today.js';
export {
  hashBytes,
  decodeTodoBytes,
  encodeTodoText,
  atomicWriteFile,
  initTodoFile,
  defaultBackupDir,
  inspectTodoBackups,
  readTodoFile,
  listTodosFile,
  mutateTodoFile,
  undoTodoFile,
  addTodoFile,
  updateTodoFile,
  toggleTodoFile,
  archiveTodoFile,
  ensureTodoIdsFile,
  watchTodoFile,
} from './core/store.js';
export {
  PROJECTION_START,
  PROJECTION_END,
  renderWikilinkProjection,
  upsertProjectionBlock,
} from './projections.js';
export { resolveTodoConfig } from './config.js';
export { resolveUserConfigPath, readUserConfig, writeUserConfig, mergeExplicitConfig } from './user-config.js';
export { syncDiaryProjection, insertProjectionUnderHeading } from './diary-sync.js';
export { VERSION, PACKAGE_NAME } from './version.js';
// The package root is also the Cordis bundle entry named by cordis.patch.yml:
// re-exporting the Host plugin here lets DSH load the package without a
// separate main entry, while Node consumers keep the same core API at root.
export { apply, inject, name } from './host/index.js';
