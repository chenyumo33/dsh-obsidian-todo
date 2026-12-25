export type Priority = 'highest' | 'high' | 'medium' | 'low' | null;

export interface Todo {
  id: string | null;
  title: string;
  detail: string;
  completed: boolean;
  priority: Priority;
  created: string | null;
  start: string | null;
  scheduled: string | null;
  due: string | null;
  done: string | null;
  cancelled: string | null;
  archived?: boolean;
}

export interface TodoIssue {
  code: string;
  line?: number;
  lines?: number[];
  id?: string;
  message: string;
}

export interface Snapshot {
  ok: true;
  revision: string;
  mtimeMs: number;
  size: number;
  noteName: string;
  tasks: Todo[];
  archivedCount: number;
  issues: TodoIssue[];
  duplicateIds: string[];
  counts: { total: number; open: number; completed: number };
  changed?: boolean;
  task?: Todo | null;
  assignments?: Array<{ line: number; oldId: string | null; newId: string; archived: boolean }>;
  undoneFrom?: string;
}

export interface Draft {
  title: string;
  detail: string;
  scheduled: string;
  due: string;
  priority: Exclude<Priority, null> | '';
}

export interface CreateInput {
  title: string;
  detail?: string;
  scheduled?: string | null;
  due?: string | null;
  priority?: Priority;
}

export interface TaskPatch {
  title?: string;
  detail?: string;
  scheduled?: string | null;
  due?: string | null;
  priority?: Priority;
  completed?: boolean;
}
