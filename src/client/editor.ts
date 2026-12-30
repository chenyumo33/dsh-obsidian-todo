import type { Draft, Snapshot, TaskPatch, Todo, WriteBase } from './types';

export type Field = keyof Draft;
export const fieldLabels: Record<Field, string> = {
  title: '标题', detail: '详情', scheduled: '计划日期', due: '截止日期', priority: '优先级',
};
const fields = Object.keys(fieldLabels) as Field[];

export interface EditSession {
  id: string;
  base: WriteBase;
  original: Draft;
  draft: Draft;
  conflicts: Field[];
  blocked?: string;
}

export function writeBase(snapshot: Snapshot): WriteBase {
  return { baseRevision: snapshot.revision, bindingId: snapshot.bindingId };
}

export function matchesBase(snapshot: Snapshot, base: WriteBase): boolean {
  return snapshot.bindingId === base.bindingId && snapshot.revision === base.baseRevision;
}

export function openSession(snapshot: Snapshot, task: Todo & { id: string }): EditSession {
  const original: Draft = {
    title: task.title,
    detail: task.detail ?? '',
    scheduled: task.scheduled ?? '',
    due: task.due ?? '',
    priority: task.priority ?? '',
  };
  return { id: task.id, base: writeBase(snapshot), original, draft: { ...original }, conflicts: [] };
}

export function hasDraft(session: EditSession | null): boolean {
  return Boolean(session && (session.blocked || session.conflicts.length ||
    fields.some((field) => session.original[field] !== session.draft[field])));
}

// Never send a full form as a patch. In particular, an explicit empty field
// clears its value, while an untouched field is absent from the request.
export function changedFields({ original, draft }: EditSession): TaskPatch {
  const patch: TaskPatch = {};
  if (draft.title.trim() !== original.title) patch.title = draft.title.trim();
  if (draft.detail !== original.detail) patch.detail = draft.detail;
  if (draft.scheduled !== original.scheduled) patch.scheduled = draft.scheduled || null;
  if (draft.due !== original.due) patch.due = draft.due || null;
  if (draft.priority !== original.priority) patch.priority = draft.priority || null;
  return patch;
}

// Keep the old row on screen for copying if its identity or visibility
// changed. Only a matching task may adopt a new write baseline.
export function mergeSession(local: EditSession, latest: Snapshot, task?: Todo): EditSession {
  const sameNote = latest.bindingId === local.base.bindingId;
  if (!sameNote || !task?.id || task.id !== local.id || task.archived || latest.duplicateIds.includes(local.id)) {
    const reason = sameNote ? '原任务已移出当前视图或 ID 有变化' : '已切换笔记';
    return { ...local, blocked: `${reason}，已停止保存。请先复制草稿，再点「取消」重新读取。` };
  }
  const next = openSession(latest, { ...task, id: task.id });
  for (const field of fields) {
    const mine = local.draft[field];
    const original = local.original[field];
    const remote = next.original[field];
    if (mine === original || mine === remote) continue;
    next.draft = { ...next.draft, [field]: mine };
    if (remote !== original) next.conflicts.push(field);
  }
  return next;
}

export function resolveField(session: EditSession, field: Field, useRemote: boolean): EditSession {
  return {
    ...session,
    draft: useRemote ? { ...session.draft, [field]: session.original[field] } : session.draft,
    conflicts: session.conflicts.filter((name) => name !== field),
  };
}
