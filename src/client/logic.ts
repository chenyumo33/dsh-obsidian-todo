import type { Priority, Snapshot, Todo } from './types';

export const PRIORITY_EMOJI: Record<Exclude<Priority, null>, string> = {
  highest: '🔺',
  high: '⏫',
  medium: '🔼',
  low: '🔽',
};

export const PRIORITY_LABEL: Record<Exclude<Priority, null>, string> = {
  highest: '最高',
  high: '高',
  medium: '中',
  low: '低',
};

export const PRIORITY_OPTIONS: Array<{ value: Priority; label: string }> = [
  { value: null, label: '无优先级' },
  { value: 'highest', label: '🔺 最高' },
  { value: 'high', label: '⏫ 高' },
  { value: 'medium', label: '🔼 中' },
  { value: 'low', label: '🔽 低' },
];

const PRIORITY_RANK: Record<string, number> = { highest: 0, high: 1, medium: 2, low: 3 };

export type ViewMode = 'open' | 'today' | 'done';

export function localDateString(date: Date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateUtcMs(value: string): number {
  const [year, month, day] = value.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((dateUtcMs(to) - dateUtcMs(from)) / 86_400_000);
}

export function shortDate(value: string | null, today: string): string {
  if (!value) return '';
  if (value.slice(0, 4) === today.slice(0, 4)) return value.slice(5);
  return value;
}

export interface DayInfo {
  status: 'overdue' | 'today';
  overdueDays: number;
  sortDate: string | null;
}

export function classifyForDay(task: Todo, today: string): DayInfo {
  const sortDate = task.due ?? task.scheduled ?? null;
  const overdue = Boolean(
    (task.due && task.due < today) || (!task.due && task.scheduled && task.scheduled < today),
  );
  return {
    status: overdue ? 'overdue' : 'today',
    overdueDays: overdue && sortDate ? daysBetween(sortDate, today) : 0,
    sortDate,
  };
}

export function isDueForDay(task: Todo, today: string): boolean {
  if (task.completed) return false;
  return Boolean((task.scheduled && task.scheduled <= today) || (task.due && task.due <= today));
}

function compareDayTasks(a: Todo, b: Todo, today: string): number {
  const ca = classifyForDay(a, today);
  const cb = classifyForDay(b, today);
  const ra = ca.status === 'overdue' ? 0 : 1;
  const rb = cb.status === 'overdue' ? 0 : 1;
  if (ra !== rb) return ra - rb;
  if (ca.sortDate !== cb.sortDate) {
    if (ca.sortDate === null) return 1;
    if (cb.sortDate === null) return -1;
    return ca.sortDate < cb.sortDate ? -1 : 1;
  }
  const pa = PRIORITY_RANK[a.priority ?? ''] ?? 99;
  const pb = PRIORITY_RANK[b.priority ?? ''] ?? 99;
  if (pa !== pb) return pa - pb;
  return String(a.id ?? '').localeCompare(String(b.id ?? ''));
}

function compareOpenTasks(a: Todo, b: Todo, today: string): number {
  const bucket = (task: Todo): number => {
    const info = classifyForDay(task, today);
    if (info.status === 'overdue') return 0;
    if (isDueForDay(task, today)) return 1;
    return 2;
  };
  const ba = bucket(a);
  const bb = bucket(b);
  if (ba !== bb) return ba - bb;
  if (ba === 0) return compareDayTasks(a, b, today);
  const sa = a.due ?? a.scheduled ?? null;
  const sb = b.due ?? b.scheduled ?? null;
  if (sa !== sb) {
    if (sa === null) return 1;
    if (sb === null) return -1;
    return sa < sb ? -1 : 1;
  }
  const pa = PRIORITY_RANK[a.priority ?? ''] ?? 99;
  const pb = PRIORITY_RANK[b.priority ?? ''] ?? 99;
  if (pa !== pb) return pa - pb;
  return String(a.id ?? '').localeCompare(String(b.id ?? ''));
}

export function visibleTasks(tasks: Todo[], view: ViewMode, today: string): Todo[] {
  if (view === 'today') {
    return tasks.filter((task) => isDueForDay(task, today)).sort((a, b) => compareDayTasks(a, b, today));
  }
  if (view === 'done') {
    return tasks
      .filter((task) => task.completed)
      .sort((a, b) => {
        const da = a.done ?? '';
        const db = b.done ?? '';
        if (da !== db) return da < db ? 1 : -1;
        return String(a.id ?? '').localeCompare(String(b.id ?? ''));
      });
  }
  return tasks.filter((task) => !task.completed).sort((a, b) => compareOpenTasks(a, b, today));
}

export function taskIssue(task: Todo, duplicateIds: string[]): boolean {
  return !task.id || duplicateIds.includes(task.id);
}

/**
 * Client-side today count used for the filter chip. Mirrors the core rule:
 * open and (scheduled <= today or due <= today).
 */
export function todayCount(tasks: Todo[], today: string): number {
  return tasks.filter((task) => isDueForDay(task, today)).length;
}

export function snapshotCounts(snapshot: Snapshot | null, today: string): { open: number; today: number; done: number } {
  if (!snapshot) return { open: 0, today: 0, done: 0 };
  return {
    open: snapshot.tasks.filter((task) => !task.completed).length,
    today: todayCount(snapshot.tasks, today),
    done: snapshot.tasks.filter((task) => task.completed).length,
  };
}
