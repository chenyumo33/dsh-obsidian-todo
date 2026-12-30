import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ErrorCodes, TodoError, isTodoError } from '../core/errors.js';
import { publicTask } from '../core/markdown.js';
import { canonicalPath } from '../core/paths.js';
import {
  addTodoFile,
  archiveTodoFile,
  backupLocation,
  inspectTodoBackups,
  ensureTodoIdsFile,
  readTodoFile,
  toggleTodoFile,
  undoTodoFile,
  updateTodoFile,
} from '../core/store.js';
import { PACKAGE_NAME, VERSION } from '../version.js';

/** Prefix registered on the DSH host WebServer. Relative URLs in the client. */
export const ROUTE_PREFIX = '/dsh-obsidian-todo';

class RequestProblem extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   */
  constructor(status, code, message) {
    super(message);
    this.name = 'RequestProblem';
    this.status = status;
    this.code = code;
  }
}

const ERROR_STATUS = Object.freeze({
  [ErrorCodes.VALIDATION_ERROR]: 400,
  [ErrorCodes.NOT_FOUND]: 404,
  [ErrorCodes.ALREADY_EXISTS]: 409,
  [ErrorCodes.DUPLICATE_ID]: 409,
  [ErrorCodes.CONFLICT]: 409,
  [ErrorCodes.UNDO_UNAVAILABLE]: 409,
  [ErrorCodes.MALFORMED_DOCUMENT]: 422,
  [ErrorCodes.UNSUPPORTED_ENCODING]: 422,
  [ErrorCodes.UNSUPPORTED_LINE_ENDING]: 422,
  [ErrorCodes.LOCK_TIMEOUT]: 423,
  [ErrorCodes.NOT_CONFIGURED]: 503,
  [ErrorCodes.IO_ERROR]: 500,
});

/**
 * Remove local absolute paths from error details before they cross HTTP.
 * @param {Record<string, unknown> | undefined} details
 */
function safeDetails(details) {
  if (!details || typeof details !== 'object') return {};
  const blocked = new Set(['filePath', 'lockPath', 'backupPath', 'path', 'backup', 'backupDir', 'directory', 'backupDirectory']);
  return Object.fromEntries(Object.entries(details).filter(([key]) => !blocked.has(key)));
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {object} body
 * @param {Record<string, string>} [extraHeaders]
 */
function sendJson(res, status, body, extraHeaders = {}) {
  if (res.writableEnded) return;
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  });
  res.end(payload);
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {number} limit
 * @returns {Promise<Record<string, any>>}
 */
async function readJsonBody(req, limit) {
  const mediaType = String(req.headers['content-type'] ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (mediaType !== 'application/json') {
    throw new RequestProblem(415, 'UNSUPPORTED_MEDIA_TYPE', '请求必须使用 Content-Type: application/json。');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw new RequestProblem(413, 'PAYLOAD_TOO_LARGE', '请求体过大。');
    }
    chunks.push(chunk);
  }
  if (size === 0) {
    throw new RequestProblem(400, ErrorCodes.VALIDATION_ERROR, '请求体不能为空。');
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestProblem(400, ErrorCodes.VALIDATION_ERROR, '请求体不是合法的 JSON。');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new RequestProblem(400, ErrorCodes.VALIDATION_ERROR, '请求体必须是 JSON 对象。');
  }
  return parsed;
}

/**
 * @param {Record<string, any>} body
 * @returns {string}
 */
function requireBaseRevision(body) {
  if (typeof body.baseRevision !== 'string' || body.baseRevision.length === 0) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '写操作必须携带字符串 baseRevision（来自最近一次 list 的 revision）。');
  }
  return body.baseRevision;
}

/**
 * @param {object[]} tasks
 */
function countsOf(tasks) {
  const open = tasks.filter((task) => !task.completed).length;
  return { total: tasks.length, open, completed: tasks.length - open };
}

/**
 * @param {string} filePath
 */
function noteNameOf(filePath) {
  return path.basename(filePath).replace(/\.md$/i, '') || '待办';
}

/**
 * @param {object} snapshot
 * @param {{file: string, id: string, noteKey: string}} target
 */
function snapshotPayload(snapshot, target) {
  return {
    revision: snapshot.revision,
    mtimeMs: snapshot.mtimeMs,
    size: snapshot.size,
    noteName: noteNameOf(target.file),
    bindingId: target.id,
    noteKey: target.noteKey,
    tasks: snapshot.tasks,
    archivedCount: snapshot.archivedTasks.length,
    issues: snapshot.issues,
    duplicateIds: snapshot.duplicateIds,
    counts: countsOf(snapshot.tasks),
  };
}

/**
 * @param {object} result
 * @param {{file: string, id: string, noteKey: string}} target
 * @param {Record<string, unknown>} [extra]
 */
function mutationPayload(result, target, extra = {}) {
  const tasks = result.tasks ?? [];
  const archivedCount = result.archivedTasks?.length ?? 0;
  return {
    ok: true,
    changed: Boolean(result.changed),
    task: result.task ? publicTask(result.task) : null,
    revision: result.revision,
    mtimeMs: result.mtimeMs,
    size: result.size,
    noteName: noteNameOf(target.file),
    bindingId: target.id,
    noteKey: target.noteKey,
    tasks,
    archivedCount,
    issues: result.issues ?? [],
    duplicateIds: result.duplicateIds ?? [],
    counts: countsOf(tasks),
    ...extra,
  };
}

// Filesystem and native picker errors can contain absolute user paths in
// their message, even after details have been filtered.
function responseMessage(error) {
  return error.code === ErrorCodes.IO_ERROR
    ? '待办操作失败，请检查笔记、备份目录和本地配置。'
    : error.message;
}

/**
 * Create the DSH host HTTP handler. Routing, JSON validation and error mapping
 * live here; file access only ever targets the configured SSOT note.
 *
 * Authentication is intentionally NOT reimplemented here: the DSH WebServer
 * route registers with `auth: 'required'` (its default), and on DSH 0.3 the
 * WebServer admits requests through `webserver/authorize` (Connection's
 * Host/Origin fence plus the active authentication provider). The old
 * `connection.requestRejection` API was removed in 0.2.2-rc.2 and is not used.
 *
 * @param {object} options
 * @param {string | null} options.filePath configured note path, or null when unconfigured
 * @param {string | null} [options.backupDir] optional root, partitioned by source note
 * @param {number} [options.backupRetention]
 * @param {number} [options.maxBodyBytes]
 * @param {string} [options.basePath]
 * @param {boolean} [options.autoAssignIds] When true, GET /list repairs missing/duplicate task ids before returning.
 * @param {() => Promise<{ cancelled?: boolean, filePath?: string | null, backupDir?: string | null, backupRetention?: number, maxBodyBytes?: number }>} [options.setup]
 *   When provided, POST /setup opens the native picker, binds the chosen note and rebinds this API instance in place.
 * @param {() => Date} [options.now]
 * @param {(size: number) => Uint8Array} [options.randomBytes]
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function createTodoApi({
  filePath = null,
  backupDir = null,
  backupRetention = 20,
  maxBodyBytes = 262_144,
  basePath = ROUTE_PREFIX,
  autoAssignIds = false,
  now = () => new Date(),
  randomBytes,
  setup,
} = {}) {
  const prefix = basePath.replace(/\/+$/, '');
  // Identical Markdown bytes are not proof of note identity. Keep the file,
  // backup directory and opaque generation together across every await.
  const bind = (file, dir, retention, bodyLimit) => {
    const location = file ? backupLocation(file) : null;
    return {
      file: location?.file ?? null,
      noteKey: location?.noteKey ?? null,
      backupDir: dir ? path.resolve(dir) : undefined,
      backupRetention: retention,
      maxBodyBytes: bodyLimit,
      id: randomUUID(),
    };
  };
  const rebindable = typeof setup === 'function';
  let binding = bind(filePath, backupDir, backupRetention, maxBodyBytes);
  let selecting = false;
  let writers = 0;

  function checkBinding(target, expected, selectingNew = false) {
    // Detect a parent folder replaced by a junction after initial binding.
    // A fresh explicit picker operation must still be allowed to recover.
    const redirected = !selectingNew && target.file && canonicalPath(target.file) !== target.file;
    if (target !== binding || target.id !== expected || redirected) {
      throw new TodoError(ErrorCodes.CONFLICT, '笔记绑定已变更，请重新读取后再操作。', { reason: 'binding' });
    }
    if (selecting) {
      throw new TodoError(ErrorCodes.CONFLICT, '正在选择笔记，请稍后重试。', { reason: 'selecting' });
    }
  }

  async function writing(target, baseRevision, operation) {
    checkBinding(target, target.id);
    writers++;
    try {
      return await operation({
        backupDir: target.backupDir, backupRetention: target.backupRetention, now: now(), randomBytes, baseRevision,
      });
    } finally {
      writers--;
    }
  }

  async function selectNote(target, req) {
    if (!rebindable) {
      throw new TodoError(ErrorCodes.NOT_CONFIGURED, '当前部署不支持在面板里选择笔记，请在终端运行 dsh-todo-setup。');
    }
    const body = await readJsonBody(req, target.maxBodyBytes);
    checkBinding(target, body.bindingId ?? target.id, true);
    if (writers > 0) {
      throw new TodoError(ErrorCodes.CONFLICT, '正在保存待办，请保存结束后重试。', { reason: 'writing' });
    }
    selecting = true;
    try {
      const picked = await setup();
      const cancelled = !picked || Boolean(picked.cancelled);
      if (!cancelled) {
        if (typeof picked.filePath !== 'string' || !picked.filePath.trim()) {
          throw new TodoError(ErrorCodes.VALIDATION_ERROR, '没有选中可用的待办笔记。');
        }
        binding = bind(
          picked.filePath,
          picked.backupDir === undefined ? target.backupDir : picked.backupDir,
          picked.backupRetention ?? target.backupRetention,
          picked.maxBodyBytes ?? target.maxBodyBytes,
        );
      }
      return {
        ok: true, cancelled, configured: Boolean(binding.file), bindingId: binding.id,
        noteKey: binding.noteKey,
        noteName: binding.file ? noteNameOf(binding.file) : null,
      };
    } finally {
      selecting = false;
    }
  }

  async function changeTask(action, target, body) {
    const baseRevision = requireBaseRevision(body);
    // Fixed-file integrations may still send just baseRevision. A Host that
    // can rebind must fail closed on old clients, even after a Host restart.
    const guarded = rebindable || Object.hasOwn(body, 'bindingId');
    checkBinding(target, guarded ? body.bindingId : target.id);
    return writing(target, baseRevision, async (options) => {
      const file = target.file;
      if (action === '/create') {
        const { baseRevision: _base, bindingId: _binding, ...input } = body;
        return mutationPayload(await addTodoFile(file, input, options), target);
      }
      if (action === '/update') {
        return mutationPayload(await updateTodoFile(file, body.id, body.patch, options), target);
      }
      if (action === '/toggle') {
        if (Object.hasOwn(body, 'completed')) options.completed = body.completed;
        return mutationPayload(await toggleTodoFile(file, body.id, options), target);
      }
      if (action === '/delete') {
        const result = await archiveTodoFile(file, body.id, options);
        return mutationPayload(result, target, { undoId: result.undoId });
      }
      if (action === '/sync') {
        const result = await ensureTodoIdsFile(file, options);
        return mutationPayload(result, target, { assignments: result.assignments ?? [] });
      }
      if (action === '/undo') {
        if (guarded && (typeof body.undoId !== 'string' || !body.undoId)) {
          throw new TodoError(ErrorCodes.CONFLICT, '缺少原归档的撤销标识，已停止撤销。');
        }
        const undone = await undoTodoFile(file, { ...options, undoId: body.undoId });
        const snapshot = await readTodoFile(file);
        return {
          ok: true, changed: undone.changed, task: null, undoneFrom: undone.undoneFrom,
          ...snapshotPayload(snapshot, target),
        };
      }
      throw new RequestProblem(404, ErrorCodes.NOT_FOUND, '未知的待办接口。');
    });
  }

  async function listForBinding(target) {
    checkBinding(target, target.id);
    try {
      let snapshot = await readTodoFile(target.file);
      if (autoAssignIds && snapshot.issues.some((issue) => !issue.protected)) {
        try {
          await writing(target, snapshot.revision, (opts) => ensureTodoIdsFile(target.file, opts));
        } catch (error) {
          // An external edit wins; return its fresh state and retry next poll.
          if (!isTodoError(error) || error.code !== ErrorCodes.CONFLICT || error.details?.reason) throw error;
        }
        snapshot = await readTodoFile(target.file);
      }
      checkBinding(target, target.id);
      return { ok: true, ...snapshotPayload(snapshot, target) };
    } catch (error) {
      checkBinding(target, target.id);
      if (!isTodoError(error)) throw error;
      // A different window may already have selected a new note. Give the
      // client enough information to retire old rows even on a failed read.
      throw new TodoError(error.code, responseMessage(error), {
        ...safeDetails(error.details),
        bindingId: target.id,
        noteName: noteNameOf(target.file),
        noteKey: target.noteKey,
      }, error);
    }
  }

  async function dispatch(action, method, req) {
    const target = binding;
    const effectiveFile = target.file;
    const unconfigured = () => {
      throw new TodoError(
        ErrorCodes.NOT_CONFIGURED,
        '待办笔记尚未配置。请在 DSH 插件配置里设置 vaultPath 或 notePath（也可设置环境变量 DSH_OBSIDIAN_TODO_FILE），然后重新加载插件。',
      );
    };

    if (action === '/health') {
      if (method !== 'GET') return { status: 405, body: null, allow: 'GET' };
      const base = { ok: true, name: PACKAGE_NAME, version: VERSION, bindingId: target.id, noteKey: target.noteKey };
      if (!effectiveFile) return { status: 200, body: { ...base, configured: false } };
      try {
        const snapshot = await readTodoFile(effectiveFile);
        return {
          status: 200,
          body: {
            ...base,
            configured: true,
            exists: true,
            healthy: true,
            revision: snapshot.revision,
            mtimeMs: snapshot.mtimeMs,
            size: snapshot.size,
            noteName: noteNameOf(effectiveFile),
          },
        };
      } catch (error) {
        if (isTodoError(error) && error.code === ErrorCodes.NOT_FOUND) {
          return {
            status: 200,
            body: {
              ...base,
              configured: true,
              exists: false,
              healthy: false,
              noteName: noteNameOf(effectiveFile),
            },
          };
        }
        const todo = isTodoError(error) ? error : new TodoError(ErrorCodes.IO_ERROR, '健康检查失败。');
        return {
          status: 200,
          body: {
            ...base,
            configured: true,
            exists: true,
            healthy: false,
            noteName: noteNameOf(effectiveFile),
            error: { code: todo.code, message: responseMessage(todo) },
          },
        };
      }
    }

    if (action === '/setup') {
      if (method !== 'POST') return { status: 405, body: null, allow: 'POST' };
      return { status: 200, body: await selectNote(target, req) };
    }

    if (action === '/backups') {
      if (method !== 'GET') return { status: 405, body: null, allow: 'GET' };
      if (!effectiveFile) unconfigured();
      checkBinding(target, target.id);
      // Unlike /list this endpoint does not trigger automatic ID assignment.
      const meta = await inspectTodoBackups(effectiveFile, target);
      checkBinding(target, target.id);
      const { revision, storage, retention, count, legacyCount, latestAt, status } = meta;
      return {
        status: 200,
        body: {
          ok: true, bindingId: target.id, noteKey: target.noteKey, revision,
          backups: { storage, retention, count, legacyCount, latestAt, status },
        },
      };
    }

    if (action === '/list') {
      if (method !== 'GET') return { status: 405, body: null, allow: 'GET' };
      if (!effectiveFile) unconfigured();
      return { status: 200, body: await listForBinding(target) };
    }

    const postActions = new Set(['/create', '/update', '/toggle', '/delete', '/undo', '/sync']);
    if (postActions.has(action)) {
      if (method !== 'POST') return { status: 405, body: null, allow: 'POST' };
      if (!effectiveFile) unconfigured();
      const body = await readJsonBody(req, target.maxBodyBytes);
      return { status: 200, body: await changeTask(action, target, body) };
    }

    return { status: 404, body: { ok: false, error: { code: ErrorCodes.NOT_FOUND, message: '未知的待办接口。' } } };
  }

  return async function todoApiHandler(req, res) {
    const method = (req.method ?? 'GET').toUpperCase();
    try {
      const url = new URL(req.url ?? '/', 'http://dsh.local');
      const pathname = url.pathname;
      let action = null;
      if (pathname === prefix) action = '/';
      else if (pathname.startsWith(`${prefix}/`)) action = pathname.slice(prefix.length);
      if (action === null) {
        sendJson(res, 404, { ok: false, error: { code: ErrorCodes.NOT_FOUND, message: '未知的待办接口。' } });
        return;
      }
      if (!['/health', '/list', '/backups', '/setup', '/create', '/update', '/toggle', '/delete', '/undo', '/sync'].includes(action)) {
        sendJson(res, 404, { ok: false, error: { code: ErrorCodes.NOT_FOUND, message: '未知的待办接口。' } });
        return;
      }
      const outcome = await dispatch(action, method, req);
      if (outcome.status === 405) {
        sendJson(
          res,
          405,
          { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: `该接口只支持 ${outcome.allow}。` } },
          { allow: outcome.allow },
        );
        return;
      }
      sendJson(res, outcome.status, outcome.body);
    } catch (error) {
      if (error instanceof RequestProblem) {
        sendJson(res, error.status, { ok: false, error: { code: error.code, message: error.message } });
        return;
      }
      if (isTodoError(error)) {
        const status = ERROR_STATUS[error.code] ?? 500;
        sendJson(res, status, {
          ok: false,
          error: { code: error.code, message: responseMessage(error), details: safeDetails(error.details) },
        });
        return;
      }
      // Unexpected failures are logged locally without request bodies or paths
      // in the HTTP response.
      console.error('[dsh-obsidian-todo] unexpected error:', error);
      sendJson(res, 500, {
        ok: false,
        error: { code: ErrorCodes.IO_ERROR, message: '服务器内部错误，请查看 DSH 日志。' },
      });
    }
  };
}
