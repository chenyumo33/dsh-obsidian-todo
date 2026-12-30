import * as fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes as nodeRandomBytes } from 'node:crypto';
import { ErrorCodes, TodoError, isTodoError, toTodoError } from './errors.js';
import { canonicalPath } from './paths.js';
import {
  addTaskToText,
  archiveTaskInText,
  createInitialNoteText,
  ensureIdsInText,
  findTask,
  toggleTaskInText,
  updateTaskInText,
} from './document.js';
import { assertTodoText, parseDocument, publicTask } from './markdown.js';

const BACKUP_PATTERN = /^(\d{13,})-([0-9a-f]{8})-([0-9a-f]{64})-([0-9a-f]{64})\.md$/;
const queues = new Map();
let lastBackupMs = 0;

/**
 * @param {string | Buffer | Uint8Array} input
 * @returns {string} sha256 hex
 */
export function hashBytes(input) {
  return createHash('sha256').update(input).digest('hex');
}

/**
 * Decode bytes as strict UTF-8, rejecting BOM, CR and NUL.
 * @param {Buffer | Uint8Array} bytes
 * @returns {string}
 */
export function decodeTodoBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'decodeTodoBytes 需要 Buffer 或 Uint8Array。');
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    throw new TodoError(
      ErrorCodes.UNSUPPORTED_ENCODING,
      '待办文件带 UTF-8 BOM。请另存为 UTF-8 无 BOM 后再使用。',
    );
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    throw new TodoError(ErrorCodes.UNSUPPORTED_ENCODING, '待办文件不是合法的 UTF-8 文本。', {}, error);
  }
  assertTodoText(text);
  return text;
}

/**
 * Encode text as strict UTF-8 without silently replacing lone surrogates.
 * @param {string} text
 * @returns {Buffer}
 */
export function encodeTodoText(text) {
  assertTodoText(text);
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.toString('utf8') !== text) {
    throw new TodoError(ErrorCodes.UNSUPPORTED_ENCODING, '文本包含无法编码为 UTF-8 的孤立代理项。');
  }
  return buffer;
}

/**
 * @param {unknown} error
 * @param {string} action
 * @returns {TodoError}
 */
function mapFsError(error, action) {
  if (isTodoError(error)) return error;
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  const message = error instanceof Error ? error.message : String(error);
  if (code === 'ENOENT') {
    return new TodoError(ErrorCodes.NOT_FOUND, `${action}：找不到待办文件。`, { path: true }, error);
  }
  return new TodoError(ErrorCodes.IO_ERROR, `${action}失败：${message}`, { fsCode: code }, error);
}

/**
 * Read and parse a todo file. Throws NOT_FOUND when it does not exist.
 * @param {string} filePath
 * @param {{ fsImpl?: typeof fsp }} [options]
 */
export async function readTodoFile(filePath, { fsImpl = fsp } = {}) {
  const absolute = path.resolve(filePath);
  let handle;
  try {
    handle = await fsImpl.open(absolute, 'r');
    const buffer = await handle.readFile();
    const stat = await handle.stat();
    const text = decodeTodoBytes(buffer);
    const document = parseDocument(text);
    return {
      filePath: absolute,
      text,
      buffer,
      document,
      tasks: document.tasks.map(publicTask),
      archivedTasks: document.archivedTasks.map(publicTask),
      archive: document.archive,
      issues: document.issues,
      duplicateIds: document.duplicateIds,
      revision: hashBytes(buffer),
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      mode: stat.mode & 0o777,
      trailingNewline: document.trailingNewline,
    };
  } catch (error) {
    throw mapFsError(error, '读取待办文件');
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

// A failed exclusive open never grants ownership: in particular, do not
// unlink somebody else's staging file on EEXIST. A short write or fsync
// failure, on the other hand, must not leave a partial lock or backup.
export async function writeExclusive(file, bytes, mode, fsImpl) {
  const handle = await fsImpl.open(file, 'wx', mode);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
  } catch (error) {
    await handle.close().catch(() => {});
    await fsImpl.unlink(file).catch(() => {});
    throw error;
  }
}

/**
 * Atomic temp-file + fsync + rename writer. `hooks.beforeRename` is an
 * injection point for failure tests and for callers that need a final check.
 * @param {string} filePath
 * @param {Buffer | Uint8Array | string} data
 * @param {{ mode?: number, expectedRevision?: string | null, verify?: () => Promise<void>, hooks?: { beforeRename?: (info: { filePath: string, tempPath: string }) => void | Promise<void> }, fsImpl?: typeof fsp, randomBytes?: (size: number) => Uint8Array }} [options]
 */
export async function atomicWriteFile(
  filePath,
  data,
  { mode, hooks, expectedRevision, verify, fsImpl = fsp, randomBytes = nodeRandomBytes } = {},
) {
  const absolute = path.resolve(filePath);
  const directory = path.dirname(absolute);
  const tempPath = path.join(
    directory,
    `.${path.basename(absolute)}.${process.pid}.${Buffer.from(randomBytes(6)).toString('hex')}.tmp`,
  );
  const buffer = typeof data === 'string' ? encodeTodoText(data) : data;
  let staged = false;
  try {
    await writeExclusive(tempPath, buffer, mode ?? 0o666, fsImpl);
    staged = true;
    if (hooks && hooks.beforeRename) await hooks.beforeRename({ filePath: absolute, tempPath });
    await renameWithTransientRetry(fsImpl, tempPath, absolute, expectedRevision, verify);
    staged = false;
    // Durability of the directory entry is best-effort; Windows often refuses
    // opening a directory handle, which is fine after a successful rename.
    try {
      const directoryHandle = await fsImpl.open(directory, 'r');
      try {
        await directoryHandle.sync();
      } catch {
        /* not supported on every platform/filesystem */
      } finally {
        await directoryHandle.close().catch(() => {});
      }
    } catch {
      /* best-effort only */
    }
  } catch (error) {
    if (staged) await fsImpl.unlink(tempPath).catch(() => {});
    throw isTodoError(error) ? error : toTodoError(error, ErrorCodes.IO_ERROR);
  }
}

/**
 * On Windows a concurrent reader (for example a watcher or Obsidian indexing)
 * can briefly hold the destination and make MoveFileEx fail with EPERM/EBUSY/
 * EACCES. Retrying the same rename with a short backoff avoids spurious write
 * failures; a persistent failure still surfaces as IO_ERROR.
 * @param {typeof fsp} fsImpl
 * @param {string} tempPath
 * @param {string} absolute
 * @param {string | null} [expectedRevision] null means create-only
 * @param {() => Promise<void>} [verify]
 */
async function renameWithTransientRetry(fsImpl, tempPath, absolute, expectedRevision, verify) {
  const retryable = new Set(['EPERM', 'EBUSY', 'EACCES']);
  const attempts = 8;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      // The external editor does not take our lock. Recheck after staging
      // and on every retry, as close as possible to the atomic replacement.
      if (verify) await verify();
      if (expectedRevision === null) {
        // A first-time config save must not replace a competing creator.
        // The staged file is fully synced before its new name is published.
        try {
          await fsImpl.link(tempPath, absolute);
        } catch (error) {
          if (error?.code === 'EEXIST') {
            throw new TodoError(ErrorCodes.CONFLICT, '待办配置已在别处新建，请重新选择。');
          }
          throw error;
        }
        await fsImpl.unlink(tempPath).catch(() => {});
        return;
      }
      if (expectedRevision !== undefined) {
        assertBaseRevision(expectedRevision, hashBytes(await fsImpl.readFile(absolute)));
      }
      await fsImpl.rename(tempPath, absolute);
      return;
    } catch (error) {
      if (expectedRevision !== undefined && error?.code === 'ENOENT') {
        throw new TodoError(ErrorCodes.CONFLICT, '写入前文件已被移动或删除，已停止替换。');
      }
      const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
      if (!retryable.has(code) || attempt === attempts - 1) throw error;
      await sleep(15 * (attempt + 1));
    }
  }
}

/**
 * Create a new todo file. Never overwrites an existing file.
 * @param {string} filePath
 * @param {{ fsImpl?: typeof fsp, text?: string }} [options]
 */
export async function initTodoFile(filePath, { fsImpl = fsp, text = createInitialNoteText() } = {}) {
  const absolute = path.resolve(filePath);
  const buffer = encodeTodoText(text);
  parseDocument(text);
  await fsImpl.mkdir(path.dirname(absolute), { recursive: true });
  try {
    await writeExclusive(absolute, buffer, 0o666, fsImpl);
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (code === 'EEXIST') {
      throw new TodoError(ErrorCodes.ALREADY_EXISTS, `待办文件已存在，不会覆盖：${absolute}`, {
        filePath: absolute,
      });
    }
    throw mapFsError(error, '初始化待办文件');
  }
  return readTodoFile(absolute, { fsImpl });
}

/** Preserve the original layout for ordinary notes with no custom root. */
function siblingDirectory(absolute) {
  const safeName = path.basename(absolute).replace(/[^A-Za-z0-9._-]/g, '_');
  const discriminator = hashBytes(absolute).slice(0, 8);
  return path.join(path.dirname(absolute), '.dsh-todo-backups', `${safeName}-${discriminator}`);
}

export function defaultBackupDir(filePath) {
  return siblingDirectory(canonicalPath(filePath));
}

// A custom backupDir is a root, never an implicit shared undo stack. The
// short key is for display only. File selection and pruning use the full key.
export function backupLocation(filePath, backupDir) {
  const file = canonicalPath(filePath);
  const digest = hashBytes(file);
  const lockDir = siblingDirectory(file);
  const root = backupDir ? canonicalPath(backupDir) : null;
  const directory = root ? path.join(root, `note-${digest}`) : lockDir;
  return { file, lockDir, root, directory, noteKey: digest.slice(0, 10) };
}

function checkedRetention(value) {
  if (!Number.isInteger(value) || value < 0 || value > 1000) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '备份保留份数应为 0 到 1000 的整数。');
  }
  return value;
}

// Never follow a redirected per-note partition into a different history.
export function checkDirectory(directory) {
  if (canonicalPath(directory) !== directory) {
    throw new TodoError(ErrorCodes.IO_ERROR, '备份分区被重定向，请检查备份目录。');
  }
}

/**
 * @param {string} key
 * @param {() => Promise<any>} task
 * @returns {Promise<any>}
 */
function enqueue(key, task) {
  const previous = queues.get(key) ?? Promise.resolve();
  const run = previous.catch(() => {}).then(task);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  return run.finally(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Windows can report a sharing violation rather than EEXIST while the
// previous lock is being removed. Only retry lock open/unlink, never a
// note mutation, a partial write or a failed data sync.
async function retryLockHandoff(operation, timeoutMs) {
  const started = Date.now();
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      const transient = ['open', 'unlink'].includes(error?.syscall) &&
        ['EPERM', 'EBUSY', 'EACCES'].includes(error.code);
      const pause = attempt * 5;
      if (!transient || attempt >= 6 || Date.now() - started + pause > timeoutMs) throw error;
      await sleep(pause);
    }
  }
}

// Expiry is only a reason to inspect a lock. Large notes or a suspended
// process can exceed the TTL. Signal 0 probes existence without signalling
// the owner. If we lack permission to tell, keep the lock.
async function reclaimAbandonedLock(file, staleMs, fsImpl) {
  const initial = await fsImpl.stat(file);
  if (Date.now() - initial.mtimeMs <= staleMs || !initial.isFile()) return false;
  const raw = await fsImpl.readFile(file, 'utf8');
  let pid;
  try { pid = JSON.parse(raw)?.pid; } catch { /* interrupted creation */ }
  if (Number.isSafeInteger(pid) && pid > 0 && pid <= 0x7fffffff) {
    try {
      process.kill(pid, 0);
      return false;
    } catch (error) {
      if (error?.code !== 'ESRCH') return false;
    }
  }
  const latest = await fsImpl.stat(file);
  if (['dev', 'ino', 'size', 'ctimeMs', 'mtimeMs'].some((k) => initial[k] !== latest[k])) return false;
  if (await fsImpl.readFile(file, 'utf8') !== raw) return false;
  await fsImpl.unlink(file);
  return true;
}

/**
 * Cross-process advisory lock based on exclusive lock-file creation.
 * @param {string} backupDir
 * @param {{ timeoutMs?: number, staleMs?: number, fsImpl?: typeof fsp, lockName?: string }} [options]
 * @returns {Promise<{ release: () => Promise<void>, assertOwned: () => Promise<void> }>}
 */
export async function acquireLock(backupDir, {
  timeoutMs = 3000, staleMs = 30_000, fsImpl = fsp, lockName = 'lock',
} = {}) {
  if (![timeoutMs, staleMs].every((n) => Number.isFinite(n) && n >= 0)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '锁超时与过期时间应为非负的毫秒数。');
  }
  const lockPath = path.join(backupDir, lockName);
  await fsImpl.mkdir(backupDir, { recursive: true, mode: 0o700 });
  const started = Date.now();
  for (;;) {
    try {
      const owner = JSON.stringify({ pid: process.pid, createdAt: Date.now(), nonce: nodeRandomBytes(8).toString('hex') });
      await retryLockHandoff(
        () => writeExclusive(lockPath, owner, 0o600, fsImpl),
        timeoutMs - (Date.now() - started),
      );
      const assertOwned = async () => {
        const current = await fsImpl.readFile(lockPath, 'utf8').catch(() => null);
        if (current !== owner) throw new TodoError(ErrorCodes.CONFLICT, '写锁已变化，本次未替换文件。');
      };
      const release = async () => {
        try {
          // A stale writer must not release the replacement owner's lock.
          await retryLockHandoff(async () => {
            // Check again inside each retry; another writer may own it now.
            if (await fsImpl.readFile(lockPath, 'utf8') === owner) await fsImpl.unlink(lockPath);
          }, timeoutMs);
        } catch (error) {
          if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) {
            throw toTodoError(error, ErrorCodes.IO_ERROR);
          }
        }
      };
      return { release, assertOwned };
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
      if (code !== 'EEXIST') throw mapFsError(error, '获取待办文件写锁');
      try {
        if (await reclaimAbandonedLock(lockPath, staleMs, fsImpl)) continue;
      } catch (statError) {
        const statCode =
          statError && typeof statError === 'object' && 'code' in statError ? statError.code : undefined;
        if (statCode === 'ENOENT' && Date.now() - started < timeoutMs) continue;
      }
      if (Date.now() - started >= timeoutMs) {
        throw new TodoError(
          ErrorCodes.LOCK_TIMEOUT,
          '另一个写入操作正在进行，请稍后重试。',
          { lockPath },
        );
      }
      await sleep(10 + Math.floor(Math.random() * 15));
    }
  }
}

/**
 * @param {string} backupDir
 * @param {typeof fsp} fsImpl
 */
async function listBackupFiles(backupDir, fsImpl = fsp) {
  let names;
  try {
    names = await fsImpl.readdir(backupDir, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return [];
    throw mapFsError(error, '读取备份目录');
  }
  const backups = [];
  for (const entry of names) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    const match = BACKUP_PATTERN.exec(name);
    if (!match || !Number.isFinite(new Date(Number(match[1])).getTime())) continue;
    backups.push({
      name,
      path: path.join(backupDir, name),
      timestampMs: Number(match[1]),
      beforeHash: match[3],
      afterHash: match[4],
    });
  }
  backups.sort((a, b) => a.timestampMs - b.timestampMs || a.name.localeCompare(b.name));
  return backups;
}

/**
 * A point-in-time report only. Do not acquire a write lock, create folders,
 * prune files or repair IDs, even if the current note is not parseable.
 */
export async function inspectTodoBackups(filePath, options = {}) {
  const { backupDir, backupRetention = 20, includeHistory = false, fsImpl = fsp } = options;
  const retention = checkedRetention(backupRetention);
  const { file, directory, root, noteKey } = backupLocation(filePath, backupDir);
  checkDirectory(directory);
  const backups = await listBackupFiles(directory, fsImpl);
  const legacyCount = root ? (await listBackupFiles(root, fsImpl)).length : 0;
  // The ordinary status request verifies just the newest entry. The CLI
  // can explicitly request a sequential audit; never return snapshot text.
  const history = [];
  for (const candidate of backups.slice(includeHistory ? 0 : -1).reverse()) {
    const entry = {
      name: candidate.name, at: new Date(candidate.timestampMs).toISOString(),
      integrity: 'ok', bytes: null,
    };
    try {
      entry.bytes = (await verifiedBackup(candidate, fsImpl)).length;
    } catch {
      entry.integrity = 'damaged';
    }
    history.push(entry);
  }
  let revision = null;
  try {
    revision = hashBytes(await fsImpl.readFile(file));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw mapFsError(error, '检查笔记版本');
  }
  let status = 'empty';
  if (revision === null) status = 'missing';
  else if (history[0]?.integrity === 'damaged') status = 'damaged';
  else if (backups.length) status = backups.at(-1).afterHash === revision ? 'ready' : 'diverged';
  return {
    noteKey, revision, storage: root ? 'custom' : 'default', retention,
    count: backups.length, legacyCount, status, latestAt: history[0]?.at ?? null,
    ...(includeHistory ? { history } : {}),
  };
}

async function verifiedBackup(candidate, fsImpl) {
  let bytes;
  try {
    bytes = await fsImpl.readFile(candidate.path);
  } catch (error) {
    throw new TodoError(ErrorCodes.IO_ERROR, '备份文件暂时无法读取。', {}, error);
  }
  if (hashBytes(bytes) !== candidate.beforeHash) {
    throw new TodoError(ErrorCodes.IO_ERROR, '备份文件校验失败，无法撤销。');
  }
  parseDocument(decodeTodoBytes(bytes));
  return bytes;
}

/**
 * @param {string} backupDir
 * @param {string} beforeHash
 * @param {string} afterHash
 * @param {Buffer} oldBytes
 * @param {typeof fsp} fsImpl
 * @param {(size:number)=>Uint8Array} randomBytes
 */
async function writeBackup(backupDir, beforeHash, afterHash, oldBytes, fsImpl, randomBytes) {
  await fsImpl.mkdir(backupDir, { recursive: true, mode: 0o700 });
  // Keep the stack ordered across separate CLI and Host processes, even
  // on a coarse clock where two writes can fall in the same millisecond.
  const latest = (await listBackupFiles(backupDir, fsImpl)).at(-1);
  const timestamp = Math.max(Date.now(), lastBackupMs + 1, (latest?.timestampMs ?? 0) + 1);
  lastBackupMs = timestamp;
  const name = `${timestamp}-${Buffer.from(randomBytes(4)).toString('hex')}-${beforeHash}-${afterHash}.md`;
  const backupPath = path.join(backupDir, name);
  try {
    await writeExclusive(backupPath, oldBytes, 0o600, fsImpl);
  } catch (error) {
    throw new TodoError(ErrorCodes.IO_ERROR, '备份未能完整写入，已停止保存。', { fsCode: error?.code }, error);
  }
  return { backupPath, name };
}

/**
 * @param {string} backupDir
 * @param {number} retention
 * @param {typeof fsp} fsImpl
 */
async function pruneBackups(backupDir, retention, fsImpl) {
  const keep = Number.isFinite(retention) ? Math.max(0, Math.floor(retention)) : 20;
  const backups = await listBackupFiles(backupDir, fsImpl);
  const excess = backups.slice(0, Math.max(0, backups.length - keep));
  for (const backup of excess) await fsImpl.unlink(backup.path).catch(() => {});
}

/**
 * @param {unknown} baseRevision
 * @param {string} actual
 */
function assertBaseRevision(baseRevision, actual) {
  if (baseRevision === undefined || baseRevision === null) return;
  if (typeof baseRevision !== 'string') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'baseRevision 必须是字符串。');
  }
  if (baseRevision !== actual) {
    throw new TodoError(
      ErrorCodes.CONFLICT,
      '待办文件已被其他程序或窗口修改，请刷新后重试。',
      { expected: baseRevision, actual },
    );
  }
}

/**
 * Attach parsed tasks/issues to a mutation result without another disk read.
 * @param {object} result
 */
function prepareResult(result) {
  const document = parseDocument(result.text);
  // Parsing must succeed BEFORE creating a backup or replacing any bytes.
  // A syntactically valid note can still move a date out of the title, or
  // dedent the whole detail. Never report success for a different task.
  if (result.task?.id && typeof result.task.title === 'string') {
    const actual = findTask(document, result.task.id);
    const expected = publicTask(result.task);
    for (const field of Object.keys(expected)) {
      if (actual[field] !== expected[field]) {
        throw new TodoError(
          ErrorCodes.VALIDATION_ERROR,
          field === 'detail'
            ? '详情的缩进或空白行在保存后会改变。请至少保留一行顶格文字，并清空只含空格的行。'
            : '任务字段无法原样写回 Markdown，请检查标题、日期与优先级。',
          { field },
        );
      }
    }
  }
  return {
    ...result,
    document,
    tasks: document.tasks.map(publicTask),
    archivedTasks: document.archivedTasks.map(publicTask),
    issues: document.issues,
    duplicateIds: document.duplicateIds,
  };
}

// Opaque operation identity; neither paths nor backup names cross HTTP.
function undoIdentity(absolute, backupName) {
  return hashBytes(JSON.stringify([absolute, backupName]));
}

/**
 * Compare-and-swap mutation:
 * - in-process queue + cross-process lock serialize writers;
 * - baseRevision (sha256) rejects stale edits;
 * - a backup of the exact previous bytes is written before the swap;
 * - atomic temp+rename replaces the file, so readers never see partial text.
 *
 * @param {string} filePath
 * @param {(snapshot: Awaited<ReturnType<typeof readTodoFile>>) => ({ text: string } & Record<string, any>) | Promise<{ text: string } & Record<string, any>>} mutator
 * @param {object} [options]
 */
export async function mutateTodoFile(filePath, mutator, options = {}) {
  const {
    baseRevision,
    backupDir,
    backupRetention = 20,
    lockTimeoutMs = 3000,
    lockStaleMs = 30_000,
    hooks,
    fsImpl = fsp,
    randomBytes = nodeRandomBytes,
  } = options;
  checkedRetention(backupRetention);
  const { file: absolute, lockDir, directory: effectiveBackupDir } = backupLocation(filePath, backupDir);
  checkDirectory(lockDir);
  checkDirectory(effectiveBackupDir);
  return enqueue(absolute, async () => {
    const { release, assertOwned } = await acquireLock(lockDir, {
      timeoutMs: lockTimeoutMs,
      staleMs: lockStaleMs,
      fsImpl,
    });
    try {
      const snapshot = await readTodoFile(absolute, { fsImpl });
      assertBaseRevision(baseRevision, snapshot.revision);
      const outcome = await mutator(snapshot);
      if (!outcome || typeof outcome.text !== 'string') {
        throw new TodoError(ErrorCodes.IO_ERROR, '内部错误：写操作没有返回文本。');
      }
      const prepared = prepareResult(outcome);
      if (prepared.text === snapshot.text) {
        return {
          ...prepared,
          changed: false,
          revision: snapshot.revision,
          mtimeMs: snapshot.mtimeMs,
          size: snapshot.size,
          backupPath: null,
        };
      }
      const newBuffer = encodeTodoText(prepared.text);
      const afterHash = hashBytes(newBuffer);
      const backup = await writeBackup(
        effectiveBackupDir,
        snapshot.revision,
        afterHash,
        snapshot.buffer,
        fsImpl,
        randomBytes,
      );
      try {
        await atomicWriteFile(absolute, newBuffer, {
          mode: snapshot.mode,
          expectedRevision: snapshot.revision,
          verify: assertOwned,
          hooks,
          fsImpl,
          randomBytes,
        });
      } catch (error) {
        await fsImpl.unlink(backup.backupPath).catch(() => {});
        throw toTodoError(error, ErrorCodes.IO_ERROR);
      }
      await pruneBackups(effectiveBackupDir, backupRetention, fsImpl).catch(() => {});
      let mtimeMs = Date.now();
      let size = newBuffer.length;
      try {
        const stat = await fsImpl.stat(absolute);
        mtimeMs = stat.mtimeMs;
        size = stat.size;
      } catch {
        /* post-write stat is informational only */
      }
      return {
        ...prepared,
        changed: true,
        revision: afterHash,
        mtimeMs,
        size,
        backupPath: backup.backupPath,
        undoId: backupRetention > 0 ? undoIdentity(absolute, backup.name) : null,
      };
    } finally {
      await release().catch(() => {});
    }
  });
}

/**
 * Undo only the top of the backup stack. Its `afterHash` must match, and
 * a caller holding an undoId must match this exact write (including ABA).
 * Backup files form a chain, so repeated undo walks backwards step by step.
 * If an external write changed the file, undo refuses rather than clobbering it.
 *
 * @param {string} filePath
 * @param {object} [options]
 */
export async function undoTodoFile(filePath, options = {}) {
  const {
    baseRevision,
    undoId,
    backupDir,
    lockTimeoutMs = 3000,
    lockStaleMs = 30_000,
    hooks,
    fsImpl = fsp,
  } = options;
  const { file: absolute, lockDir, directory: effectiveBackupDir } = backupLocation(filePath, backupDir);
  checkDirectory(lockDir);
  checkDirectory(effectiveBackupDir);
  return enqueue(absolute, async () => {
    const { release, assertOwned } = await acquireLock(lockDir, {
      timeoutMs: lockTimeoutMs,
      staleMs: lockStaleMs,
      fsImpl,
    });
    try {
      const snapshot = await readTodoFile(absolute, { fsImpl });
      assertBaseRevision(baseRevision, snapshot.revision);
      const backups = await listBackupFiles(effectiveBackupDir, fsImpl);
      if (backups.length === 0) {
        if (undoId !== undefined) {
          throw new TodoError(ErrorCodes.CONFLICT, '此笔记中没有与本次归档匹配的备份。');
        }
        throw new TodoError(ErrorCodes.UNDO_UNAVAILABLE, '没有可以撤销的操作。');
      }
      const candidate = backups.at(-1);
      if (candidate.afterHash !== snapshot.revision ||
          (undoId !== undefined && undoId !== undoIdentity(absolute, candidate.name))) {
        throw new TodoError(
          ErrorCodes.CONFLICT,
          '待办文件在上次操作后又被修改过，无法自动撤销。请重新查看文件后再操作。',
          { actual: snapshot.revision },
        );
      }
      const oldBytes = await verifiedBackup(candidate, fsImpl);
      await atomicWriteFile(absolute, oldBytes, {
        mode: snapshot.mode, expectedRevision: snapshot.revision, verify: assertOwned, hooks, fsImpl,
      });
      await fsImpl.unlink(candidate.path).catch(() => {});
      let mtimeMs = Date.now();
      let size = oldBytes.length;
      try {
        const stat = await fsImpl.stat(absolute);
        mtimeMs = stat.mtimeMs;
        size = stat.size;
      } catch {
        /* informational */
      }
      return {
        changed: true,
        revision: candidate.beforeHash,
        undoneFrom: snapshot.revision,
        restoredFrom: candidate.name,
        mtimeMs,
        size,
      };
    } finally {
      await release().catch(() => {});
    }
  });
}

/**
 * @param {string} filePath
 * @param {object} options
 */
function splitCommonOptions(options = {}) {
  const { now = new Date(), randomBytes, ...rest } = options;
  return { now, randomBytes, rest };
}

/** List active + archived tasks plus revision and diagnostics. */
export async function listTodosFile(filePath, options = {}) {
  return readTodoFile(filePath, options);
}

/**
 * @param {string} filePath
 * @param {object} input
 * @param {object} [options]
 */
export async function addTodoFile(filePath, input, options = {}) {
  const { now, randomBytes, rest } = splitCommonOptions(options);
  return mutateTodoFile(
    filePath,
    (snapshot) => addTaskToText(snapshot.text, input, { now, randomBytes }),
    { ...rest, randomBytes },
  );
}

/**
 * @param {string} filePath
 * @param {string} id
 * @param {object} patch
 * @param {object} [options]
 */
export async function updateTodoFile(filePath, id, patch, options = {}) {
  const { now, rest } = splitCommonOptions(options);
  return mutateTodoFile(
    filePath,
    (snapshot) => updateTaskInText(snapshot.text, id, patch, { now }),
    rest,
  );
}

/**
 * @param {string} filePath
 * @param {string} id
 * @param {{ completed?: boolean } & object} [options]
 */
export async function toggleTodoFile(filePath, id, options = {}) {
  const { completed, now = new Date(), ...rest } = options;
  return mutateTodoFile(
    filePath,
    (snapshot) => toggleTaskInText(snapshot.text, id, { completed, now }),
    rest,
  );
}

/**
 * @param {string} filePath
 * @param {string} id
 * @param {object} [options]
 */
export async function archiveTodoFile(filePath, id, options = {}) {
  const { now = new Date(), ...rest } = options;
  return mutateTodoFile(
    filePath,
    (snapshot) => archiveTaskInText(snapshot.text, id, { now }),
    rest,
  );
}

/**
 * @param {string} filePath
 * @param {object} [options]
 */
export async function ensureTodoIdsFile(filePath, options = {}) {
  const { now = new Date(), randomBytes, ...rest } = options;
  return mutateTodoFile(
    filePath,
    (snapshot) => ensureIdsInText(snapshot.text, { now, randomBytes }),
    { ...rest, randomBytes },
  );
}

/**
 * Poll-based watcher. It emits only after the initial baseline, ignores
 * same-content timestamp touches, and reports invalid/removed files without
 * throwing to the caller.
 *
 * @param {string} filePath
 * @param {object} [options]
 * @returns {{ close: () => void, refresh: () => Promise<void>, ready: Promise<void> }}
 */
export function watchTodoFile(
  filePath,
  { intervalMs = 750, onChange = () => {}, onError = () => {}, unref = true } = {},
) {
  if (!Number.isFinite(intervalMs) || intervalMs < 10) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, 'intervalMs 必须不小于 10 毫秒。');
  }
  const absolute = path.resolve(filePath);
  let stopped = false;
  let polling = false;
  let initialized = false;
  let last = { exists: false, revision: null, errorSignature: null };
  let resolveReady;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });
  const emit = (callback, payload) => {
    // close() cannot cancel an already-running fs read; never deliver its
    // result to callers after they have closed the watcher.
    if (stopped) return;
    try {
      callback(payload);
    } catch {
      /* watcher callbacks must never break the polling loop */
    }
  };
  async function tick() {
    if (stopped || polling) return;
    polling = true;
    try {
      let stat;
      try {
        stat = await fsp.stat(absolute);
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
        if (code === 'ENOENT') {
          const wasThere = last.exists;
          last = { exists: false, revision: null, errorSignature: null };
          if (initialized && wasThere) emit(onChange, { type: 'removed' });
          initialized = true;
          return;
        }
        throw error;
      }
      let snapshot;
      try {
        snapshot = await readTodoFile(absolute);
      } catch (error) {
        const todoError = toTodoError(error);
        const signature = `${stat.mtimeMs}:${stat.size}:${todoError.code}`;
        if (signature !== last.errorSignature) {
          last = { exists: true, revision: null, errorSignature: signature };
          if (initialized) emit(onError, todoError);
          initialized = true;
        }
        return;
      }
      if (!initialized) {
        initialized = true;
        last = {
          exists: true,
          revision: snapshot.revision,
          errorSignature: null,
          mtimeMs: snapshot.mtimeMs,
          size: snapshot.size,
        };
        return;
      }
      if (!last.exists) {
        last = {
          exists: true,
          revision: snapshot.revision,
          errorSignature: null,
          mtimeMs: snapshot.mtimeMs,
          size: snapshot.size,
        };
        emit(onChange, {
          type: 'created',
          revision: snapshot.revision,
          mtimeMs: snapshot.mtimeMs,
          size: snapshot.size,
        });
        return;
      }
      if (snapshot.revision !== last.revision) {
        last = {
          exists: true,
          revision: snapshot.revision,
          errorSignature: null,
          mtimeMs: snapshot.mtimeMs,
          size: snapshot.size,
        };
        emit(onChange, {
          type: 'changed',
          revision: snapshot.revision,
          mtimeMs: snapshot.mtimeMs,
          size: snapshot.size,
        });
      }
    } catch (error) {
      if (initialized) emit(onError, toTodoError(error));
    } finally {
      polling = false;
    }
  }
  const timer = setInterval(() => {
    void tick();
  }, intervalMs);
  if (unref) timer.unref();
  void tick().finally(() => resolveReady());
  return {
    close() {
      stopped = true;
      clearInterval(timer);
    },
    refresh: tick,
    ready,
  };
}
