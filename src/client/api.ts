import type { CreateInput, Priority, Snapshot, TaskPatch, Todo } from './types';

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
  const message = error instanceof Error ? error.message : String(error);
  return new ApiFailure('NETWORK_ERROR', message || '网络请求失败');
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
    const message = error instanceof Error ? error.message : String(error);
    throw new ApiFailure('NETWORK_ERROR', `无法连接 DSH 待办服务：${message}`);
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
  return payload as T;
}

export interface SetupResult {
  ok: true;
  cancelled: boolean;
  configured: boolean;
  noteName: string | null;
}

export const api = {
  list(signal?: AbortSignal): Promise<Snapshot> {
    return request<Snapshot>('/list', { signal });
  },
  setup(): Promise<SetupResult> {
    return request<SetupResult>('/setup', { method: 'POST', body: {} });
  },
  create(input: CreateInput & { baseRevision: string }): Promise<Snapshot> {
    return request<Snapshot>('/create', { method: 'POST', body: input });
  },
  update(id: string, patch: TaskPatch, baseRevision: string): Promise<Snapshot> {
    return request<Snapshot>('/update', { method: 'POST', body: { id, patch, baseRevision } });
  },
  toggle(id: string, completed: boolean, baseRevision: string): Promise<Snapshot> {
    return request<Snapshot>('/toggle', { method: 'POST', body: { id, completed, baseRevision } });
  },
  remove(id: string, baseRevision: string): Promise<Snapshot> {
    return request<Snapshot>('/delete', { method: 'POST', body: { id, baseRevision } });
  },
  undo(baseRevision: string): Promise<Snapshot> {
    return request<Snapshot>('/undo', { method: 'POST', body: { baseRevision } });
  },
  sync(baseRevision: string): Promise<Snapshot> {
    return request<Snapshot>('/sync', { method: 'POST', body: { baseRevision } });
  },
};

export function emptyDraft(task: Todo): {
  title: string;
  detail: string;
  scheduled: string;
  due: string;
  priority: Exclude<Priority, null> | '';
} {
  return {
    title: task.title,
    detail: task.detail ?? '',
    scheduled: task.scheduled ?? '',
    due: task.due ?? '',
    priority: task.priority ?? '',
  };
}
