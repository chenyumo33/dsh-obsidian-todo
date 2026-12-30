import type { BackupResult, CreateInput, Snapshot, TaskPatch, WriteBase } from './types';

export const API_BASE = '/dsh-obsidian-todo';

export class ApiFailure extends Error {
  code: string;
  status: number;
  details: Record<string, unknown>;

  constructor(code: string, message: string, status = 0, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiFailure';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function toApiFailure(error: unknown): ApiFailure {
  if (error instanceof ApiFailure) return error;
  return new ApiFailure('NETWORK_ERROR', 'DSH 待办服务暂时不可用，请检查服务后重试。');
}

// Guard fields used during rendering. A successful HTTP response, even one
// with a bindingId, is not a usable snapshot if the payload is incomplete.
function usablePayload(action: string, data: any): boolean {
  if (action === '/setup') {
    return typeof data.cancelled === 'boolean' && typeof data.configured === 'boolean' &&
      (data.cancelled || (data.configured && typeof data.noteName === 'string' && typeof data.noteKey === 'string'));
  }
  if (typeof data.noteKey !== 'string' || !data.noteKey) return false;
  if (action === '/backups') {
    const b = data.backups;
    return Boolean(b && ['default', 'custom'].includes(b.storage) &&
      ['empty', 'ready', 'diverged', 'damaged', 'missing'].includes(b.status) &&
      [b.count, b.retention, b.legacyCount].every((v) => Number.isInteger(v) && v >= 0) &&
      (b.latestAt === null || typeof b.latestAt === 'string'));
  }
  return typeof data.revision === 'string' && !!data.revision && typeof data.noteName === 'string' &&
    Array.isArray(data.issues) && data.issues.every((i: unknown) => i && typeof i === 'object') &&
    Array.isArray(data.duplicateIds) && data.duplicateIds.every((v: unknown) => typeof v === 'string') &&
    Array.isArray(data.tasks) && data.tasks.every((t: Snapshot['tasks'][number]) =>
      t && typeof t.title === 'string' && typeof t.detail === 'string' && typeof t.completed === 'boolean' &&
      [t.id, t.due, t.scheduled, t.done, t.priority].every((v) => v === null || typeof v === 'string'));
}

async function request<T>(action: string, options: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const { method = 'GET', body, signal } = options;
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${action}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    const hint = method === 'POST' ? '操作结果待确认，请先刷新核对，再决定是否重试。' : '请确认 DSH 正在运行，然后重试。';
    throw new ApiFailure('NETWORK_ERROR', `暂时连不上待办服务。${hint}`);
  }
  let payload: any;
  try {
    payload = await response.json();
  } catch {
    throw new ApiFailure('BAD_RESPONSE', `服务返回了无法解析的响应（HTTP ${response.status}）。`, response.status);
  }
  if (!response.ok || payload?.ok !== true) {
    const info = payload?.error ?? {};
    throw new ApiFailure(
      typeof info.code === 'string' ? info.code : 'HTTP_ERROR',
      typeof info.message === 'string' ? info.message : `请求失败（HTTP ${response.status}）。`,
      response.status,
      info.details && typeof info.details === 'object' ? info.details : {},
    );
  }
  if (typeof payload.bindingId !== 'string' || !payload.bindingId) {
    throw new ApiFailure('INCOMPATIBLE_HOST', '待办服务未提供笔记绑定标识，请确认面板和 Host 已同时更新并重新加载。');
  }
  if (!usablePayload(action, payload)) {
    const hint = method === 'POST' ? '操作结果待确认，请先刷新核对。' : '请重试或检查面板与 Host 的版本。';
    throw new ApiFailure('BAD_RESPONSE', `待办服务返回的数据不完整。${hint}`, response.status);
  }
  return payload as T;
}

export interface SetupResult {
  ok: true;
  cancelled: boolean;
  configured: boolean;
  noteName: string | null;
  noteKey: string | null;
  bindingId: string;
}

export const api = {
  list(signal?: AbortSignal): Promise<Snapshot> {
    return request<Snapshot>('/list', { signal });
  },
  backups(): Promise<BackupResult> {
    return request<BackupResult>('/backups');
  },
  setup(bindingId?: string): Promise<SetupResult> {
    return request<SetupResult>('/setup', { method: 'POST', body: { bindingId } });
  },
  create(input: CreateInput & WriteBase): Promise<Snapshot> {
    return request<Snapshot>('/create', { method: 'POST', body: input });
  },
  update(id: string, patch: TaskPatch, base: WriteBase): Promise<Snapshot> {
    return request<Snapshot>('/update', { method: 'POST', body: { id, patch, ...base } });
  },
  toggle(id: string, completed: boolean, base: WriteBase): Promise<Snapshot> {
    return request<Snapshot>('/toggle', { method: 'POST', body: { id, completed, ...base } });
  },
  remove(id: string, base: WriteBase): Promise<Snapshot> {
    return request<Snapshot>('/delete', { method: 'POST', body: { id, ...base } });
  },
  undo({ undoId, bindingId, baseRevision }: WriteBase & { undoId: string }): Promise<Snapshot> {
    return request<Snapshot>('/undo', { method: 'POST', body: { bindingId, baseRevision, undoId } });
  },
  sync(base: WriteBase): Promise<Snapshot> {
    return request<Snapshot>('/sync', { method: 'POST', body: base });
  },
};
