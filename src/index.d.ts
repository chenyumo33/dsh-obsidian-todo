export type Priority = 'highest' | 'high' | 'medium' | 'low';

export interface TodoFields {
  id: string;
  title: string;
  detail: string;
  completed: boolean;
  priority: Priority | null;
  created: string | null;
  start: string | null;
  scheduled: string | null;
  due: string | null;
  done: string | null;
  cancelled: string | null;
}

export interface ParsedTask {
  id: string | null;
  title: string;
  detail: string;
  completed: boolean;
  priority: Priority | null;
  created: string | null;
  start: string | null;
  scheduled: string | null;
  due: string | null;
  done: string | null;
  cancelled: string | null;
  line: number;
  endLine: number;
  archived: boolean;
}

export interface PublicTask extends Omit<ParsedTask, 'line' | 'endLine'> {
  archived: boolean;
}

export interface TodoInput {
  id?: string;
  title: string;
  detail?: string | string[] | null;
  completed?: boolean;
  priority?: Priority | string | null;
  created?: string | null;
  start?: string | null;
  scheduled?: string | null;
  due?: string | null;
  done?: string | null;
  cancelled?: string | null;
}

export type TaskPatch = Partial<Omit<TodoInput, 'id'>>;

export interface TodoIssue {
  code: 'missing-id' | 'duplicate-id' | string;
  line?: number;
  lines?: number[];
  id?: string;
  message: string;
}

export interface ArchiveRegion {
  startMarkerLine: number;
  endMarkerLine: number;
  headingLine: number | null;
  regionStartLine: number;
}

export interface LineRecord {
  text: string;
  start: number;
  end: number;
}

export interface ParsedDocument {
  tasks: ParsedTask[];
  archivedTasks: ParsedTask[];
  allTasks: ParsedTask[];
  archive: ArchiveRegion | null;
  lines: LineRecord[];
  trailingNewline: boolean;
  issues: TodoIssue[];
  duplicateIds: string[];
}

export interface TodayItem extends PublicTask {
  status: 'overdue' | 'today';
  overdueDays: number;
  sortDate: string | null;
}

export interface TodayView {
  date: string;
  items: TodayItem[];
  overdue: TodayItem[];
  today: TodayItem[];
  counts: { total: number; overdue: number; today: number };
}

export interface Snapshot {
  filePath: string;
  text: string;
  buffer: Buffer;
  document: ParsedDocument;
  tasks: PublicTask[];
  archivedTasks: PublicTask[];
  archive: ArchiveRegion | null;
  issues: TodoIssue[];
  duplicateIds: string[];
  revision: string;
  mtimeMs: number;
  size: number;
  mode: number;
  trailingNewline: boolean;
}

export interface MutationResult {
  text: string;
  changed: boolean;
  revision: string;
  mtimeMs: number;
  size: number;
  backupPath: string | null;
  task?: PublicTask | { id: string } & Omit<TodoFields, 'id'>;
  assignments?: Array<{ line: number; oldId: string | null; newId: string; archived: boolean }>;
  archivedFromId?: string;
  document?: ParsedDocument;
  tasks?: PublicTask[];
  archivedTasks?: PublicTask[];
  issues?: TodoIssue[];
  duplicateIds?: string[];
}

export interface FileMutationOptions {
  baseRevision?: string;
  backupDir?: string;
  backupRetention?: number;
  lockTimeoutMs?: number;
  lockStaleMs?: number;
  now?: Date;
  randomBytes?: (size: number) => Uint8Array;
  hooks?: { beforeRename?: (info: { filePath: string; tempPath: string }) => void | Promise<void> };
  fsImpl?: unknown;
}

export interface ResolvedTodoConfig {
  configured: boolean;
  filePath: string | null;
  vaultPath: string | null;
  backupDir: string | null;
  backupRetention: number;
  maxBodyBytes: number;
}

export declare class TodoError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;
  constructor(code: string, message: string, details?: Record<string, unknown>, cause?: unknown);
}

export declare const ErrorCodes: Readonly<Record<string, string>>;
export declare function isTodoError(error: unknown): error is TodoError;
export declare function toTodoError(error: unknown, fallbackCode?: string): TodoError;

export declare const DATE_PATTERN: RegExp;
export declare function isValidDate(value: unknown): value is string;
export declare function assertDate(value: unknown, field?: string): string;
export declare function normalizeOptionalDate(value: unknown, field?: string): string | null | undefined;
export declare function formatLocalDate(date?: Date): string;
export declare function todayLocal(date?: Date): string;
export declare function dateToUtcMs(date: string): number;
export declare function addDays(date: string, days: number): string;
export declare function daysBetween(from: string, to: string): number;
export declare function compareOptionalDates(a: string | null | undefined, b: string | null | undefined): number;

export declare const ID_PATTERN: RegExp;
export declare const ID_SUFFIX_ALPHABET: string;
export declare const ID_SUFFIX_LENGTH: number;
export declare function isValidId(value: unknown): value is string;
export declare function assertId(value: unknown, field?: string): string;
export declare function dateStamp(now?: Date): string;
export declare function generateId(options?: {
  now?: Date;
  isTaken?: (id: string) => boolean;
  randomBytes?: (size: number) => Uint8Array;
  maxAttempts?: number;
}): string;
export declare function idDate(id: string): string;

export declare const ARCHIVE_START: string;
export declare const ARCHIVE_END: string;
export declare const PRIORITY_EMOJI: Readonly<Record<Priority, string>>;
export declare const EMOJI_PRIORITY: Readonly<Record<string, Priority>>;
export declare const DATE_FIELDS: ReadonlyArray<[string, string]>;
export declare const EMOJI_DATE_FIELD: Readonly<Record<string, string>>;
export declare function isArchiveMarker(line: string): boolean;
export declare function containsReservedMetadata(title: string): boolean;
export declare function parseTaskLine(line: string): Omit<ParsedTask, 'detail' | 'line' | 'endLine' | 'archived'> | null;
export declare function splitLinesWithOffsets(text: string): { lines: LineRecord[]; trailingNewline: boolean };
export declare function assertTodoText(text: unknown): asserts text is string;
export declare function dedentDetail(lines: string[]): string;
export declare function parseDocument(text: string): ParsedDocument;
export declare function normalizePriority(value: unknown): Priority | null;
export declare function normalizeTitle(value: unknown): string;
export declare function normalizeDetail(value: unknown): string;
export declare function serializeTask(task: Partial<TodoFields> & { id: string; title: string; completed: boolean }): string;
export declare function publicTask(task: Partial<ParsedTask>): PublicTask;

export declare function applyTaskPatch(existing: Partial<TodoFields>, patch: unknown, options?: { now?: Date }): Omit<TodoFields, 'id'>;
export declare function taskFields(task: Partial<ParsedTask>): Partial<TodoFields>;
export declare function findTask(doc: ParsedDocument, id: unknown, options?: { includeArchived?: boolean }): ParsedTask;
export declare function getTaskInText(text: string, id: string): ParsedTask;
export declare function addTaskToText(text: string, input: TodoInput, options?: { now?: Date; randomBytes?: (size: number) => Uint8Array }): { text: string; changed: true; task: TodoFields };
export declare function updateTaskInText(text: string, id: string, patch: unknown, options?: { now?: Date }): { text: string; changed: boolean; task: TodoFields };
export declare function toggleTaskInText(text: string, id: string, options?: { completed?: boolean; now?: Date }): { text: string; changed: boolean; task: TodoFields };
export declare function archiveTaskInText(text: string, id: string, options?: { now?: Date }): { text: string; changed: true; task: TodoFields & { archived: true }; archivedFromId: string };
export declare function ensureIdsInText(text: string, options?: { now?: Date; randomBytes?: (size: number) => Uint8Array }): { text: string; changed: boolean; assignments: Array<{ line: number; oldId: string | null; newId: string; archived: boolean }> };
export declare function createInitialNoteText(): string;

export declare const PRIORITY_RANK: Readonly<Record<Priority, number>>;
export declare function isDueForDay(task: Partial<PublicTask>, date: string): boolean;
export declare function classifyForDay(task: Partial<PublicTask>, date: string): { status: 'overdue' | 'today'; overdueDays: number; sortDate: string | null };
export declare function compareTasksForDay(a: Partial<PublicTask>, b: Partial<PublicTask>, date: string): number;
export declare function getTodayView(source: string | { tasks: Array<Partial<PublicTask>> } | Array<Partial<PublicTask>>, date: string): TodayView;

export declare function hashBytes(input: string | Buffer | Uint8Array): string;
export declare function decodeTodoBytes(bytes: Uint8Array): string;
export declare function encodeTodoText(text: string): Buffer;
export declare function atomicWriteFile(filePath: string, data: Buffer | Uint8Array | string, options?: { mode?: number; hooks?: FileMutationOptions['hooks']; randomBytes?: (size: number) => Uint8Array }): Promise<void>;
export declare function initTodoFile(filePath: string, options?: { text?: string }): Promise<Snapshot>;
export declare function defaultBackupDir(filePath: string): string;
export declare function readTodoFile(filePath: string): Promise<Snapshot>;
export declare function listTodosFile(filePath: string, options?: object): Promise<Snapshot>;
export declare function mutateTodoFile(filePath: string, mutator: (snapshot: Snapshot) => { text: string } & Record<string, unknown> | Promise<{ text: string } & Record<string, unknown>>, options?: FileMutationOptions): Promise<MutationResult>;
export declare function undoTodoFile(filePath: string, options?: FileMutationOptions): Promise<{ changed: boolean; revision: string; undoneFrom: string; restoredFrom: string; mtimeMs: number; size: number }>;
export declare function addTodoFile(filePath: string, input: TodoInput, options?: FileMutationOptions): Promise<MutationResult>;
export declare function updateTodoFile(filePath: string, id: string, patch: unknown, options?: FileMutationOptions): Promise<MutationResult>;
export declare function toggleTodoFile(filePath: string, id: string, options?: FileMutationOptions & { completed?: boolean }): Promise<MutationResult>;
export declare function archiveTodoFile(filePath: string, id: string, options?: FileMutationOptions): Promise<MutationResult>;
export declare function ensureTodoIdsFile(filePath: string, options?: FileMutationOptions): Promise<MutationResult>;
export declare function watchTodoFile(filePath: string, options?: {
  intervalMs?: number;
  onChange?: (event: { type: 'changed' | 'created' | 'removed'; revision?: string; mtimeMs?: number; size?: number }) => void;
  onError?: (error: TodoError) => void;
  unref?: boolean;
}): { close: () => void; refresh: () => Promise<void>; ready: Promise<void> };

export declare const PROJECTION_START: string;
export declare const PROJECTION_END: string;
export declare function renderWikilinkProjection(options: { noteName: string; date: string; source: string | { tasks: Array<Partial<PublicTask>> } | Array<Partial<PublicTask>> }): string;
export declare function upsertProjectionBlock(diaryText: string, projectionBlock: string): { text: string; changed: boolean; mode: 'replaced' | 'appended' | 'unchanged' };

export declare function resolveTodoConfig(config?: Record<string, unknown>, env?: Record<string, string | undefined>, cwd?: string): ResolvedTodoConfig;
export declare const VERSION: string;
export declare const PACKAGE_NAME: string;

/** Cordis Host plugin exports (also available from "dsh-obsidian-todo/host"). */
export declare const name: string;
export declare const inject: string[];
export declare function apply(ctx: any, config?: Record<string, unknown>): void;
