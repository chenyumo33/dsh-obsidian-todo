import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import { ApiFailure, api, toApiFailure } from './api';
import {
  PRIORITY_EMOJI,
  PRIORITY_LABEL,
  PRIORITY_OPTIONS,
  classifyForDay,
  isDueForDay,
  localDateString,
  shortDate,
  snapshotCounts,
  taskIssue,
  visibleTasks,
} from './logic';
import type { ViewMode } from './logic';
import { CLIENT_CSS, STYLE_ID } from './styles';
import type { Draft, Priority, Snapshot, Todo, WriteBase } from './types';
import {
  changedFields, fieldLabels, hasDraft, matchesBase, mergeSession, openSession, resolveField, writeBase,
} from './editor';
import type { EditSession, Field } from './editor';
import { BackupPreview, useBackupPreview } from './backups';

const TAB_ID = 'dsh-obsidian-todo/panel';
const TAB_KIND = 'obsidianTodo';
const POLL_INTERVAL_MS = 4000;
const VIEWS: ViewMode[] = ['open', 'today', 'done'];
const VIEW_LABELS = { open: '全部', today: '今日', done: '已完成' };

interface Notice {
  kind: 'info' | 'ok' | 'error';
  text: string;
  undo?: WriteBase & { undoId: string; id: string };
}

interface ClientSlot {
  inject(name: string, callback: () => () => void): () => void;
  register(options: Record<string, unknown>, component: (props: any) => ReactNode): () => void;
}

interface ClientContext {
  effect(fn: () => (() => void) | void, label?: string): void;
  slots: ClientSlot;
  sidebarRightTabs: { register(definition: Record<string, unknown>): () => void };
  sidebarRight: { openTab(kind: string): void };
}

function ensureStyles(): void {
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    style.setAttribute('data-plugin', 'dsh-obsidian-todo');
    document.head.appendChild(style);
  }
  style.textContent = CLIENT_CSS;
}

function clockLabel(date: Date): string {
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function priorityBadge(priority: Priority): ReactNode {
  if (!priority) return null;
  return (
    <span className={`dot-badge is-priority-${priority}`} title={`优先级：${PRIORITY_LABEL[priority]}`}>
      {PRIORITY_EMOJI[priority]} {PRIORITY_LABEL[priority]}
    </span>
  );
}

function SetupCard({
  failure,
  onRetry,
  onPick,
  picking,
}: {
  failure: ApiFailure;
  onRetry: () => void;
  onPick: () => void;
  picking: boolean;
}): ReactNode {
  const pickButton = (
    <button type="button" className="dot-btn dot-btn-primary" onClick={onPick} disabled={picking}>
      {picking ? '请在弹出的窗口里选择…' : '选择 Obsidian 笔记…'}
    </button>
  );
  if (failure.code === 'NOT_CONFIGURED') {
    return (
      <div className="dot-setup">
        <div className="dot-setup-icon" aria-hidden="true">⌂</div>
        <h3>先把待办笔记接上</h3>
        <p>先选 Obsidian 库，再选一篇待办笔记。也可以在库里新建 DSH待办.md。选好后立即生效。</p>
        <p>默认打开面板会自动补齐缺失或重复的任务 ID，并保留自定义块 ID。请先确认选中的是待办专用笔记。</p>
        <div className="dot-setup-actions">
          {pickButton}
          <button type="button" className="dot-btn" onClick={onRetry} disabled={picking}>重试</button>
        </div>
      </div>
    );
  }
  if (failure.code === 'NOT_FOUND') {
    return (
      <div className="dot-setup">
        <div className="dot-setup-icon" aria-hidden="true">✎</div>
        <h3>待办笔记还不存在</h3>
        <p>配置已经读到，但那个路径下还没有这篇笔记。用下面的按钮重新选一篇，或新建库里的 DSH待办.md；选完立即生效。</p>
        <div className="dot-setup-actions">
          {pickButton}
          <button type="button" className="dot-btn" onClick={onRetry} disabled={picking}>重试</button>
        </div>
      </div>
    );
  }
  return (
    <div className="dot-setup">
      <div className="dot-setup-icon" aria-hidden="true">!</div>
      <h3>暂时读不到待办</h3>
      <p>{failure.message || 'DSH 待办服务没有响应。'}</p>
      <div className="dot-setup-actions">
        {pickButton}
        <button type="button" className="dot-btn" onClick={onRetry} disabled={picking}>重试</button>
      </div>
    </div>
  );
}

const EMPTY_QUICK = {
  title: '', due: '', priority: '' as Draft['priority'], bindingId: undefined as string | undefined,
};

function EditConflicts({ session, onResolve }: {
  session: EditSession;
  onResolve: (field: Field, useRemote: boolean) => void;
}): ReactNode {
  if (session.blocked) return <div role="alert" className="dot-banner is-error">{session.blocked}</div>;
  if (!session.conflicts.length) return null;
  return (
    <div className="dot-conflicts">
      {session.conflicts.map((field) => {
        const display = (value: string) => field === 'priority'
          ? PRIORITY_OPTIONS.find((item) => item.value === value)?.label ?? '无优先级'
          : value || '（空）';
        const label = fieldLabels[field];
        return (
          <div key={field} className="dot-conflict" role="group" aria-label={`${label}冲突`}>
            <strong>{label} · 两边都有改动</strong>
            <div>笔记：{display(session.original[field])}</div>
            <div>草稿：{display(session.draft[field])}</div>
            <div className="dot-confirm-actions">
              <button type="button" className="dot-btn" onClick={() => onResolve(field, true)}>采用笔记值</button>
              <button type="button" className="dot-btn" onClick={() => onResolve(field, false)}>保留我的修改</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TodoPanel(): ReactNode {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const snapshotRef = useRef<Snapshot | null>(null);
  const [pendingNote, setPendingNote] = useState<{ name: string; key: string | null } | null>(null);
  const { preview, openPreview, clearPreview } = useBackupPreview();
  const [fatal, setFatal] = useState<ApiFailure | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [view, setView] = useState<ViewMode>('open');
  const [quick, setQuick] = useState(EMPTY_QUICK);
  const { title: quickTitle, due: quickDue, priority: quickPriority } = quick;
  const quickPending = Boolean(quickTitle || quickDue || quickPriority);
  const quickDetached = quickPending && quick.bindingId !== snapshot?.bindingId;
  const [editor, setEditor] = useState<EditSession | null>(null);
  const editorRef = useRef<EditSession | null>(null);
  const expandedId = editor?.id;
  const draft = editor?.draft;
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);
  const readGeneration = useRef(0);
  const locked = picking || busy !== null;

  const changeQuick = (patch: Partial<Pick<Draft, 'title' | 'due' | 'priority'>>) => {
    setQuick((prev) => ({
      ...prev, ...patch,
      bindingId: (prev.title || prev.due || prev.priority) ? prev.bindingId : snapshot?.bindingId,
    }));
  };

  const showEditor = (next: EditSession | null) => {
    editorRef.current = next;
    setEditor(next);
    setConfirmDeleteId(null);
  };

  const canLeaveEditor = () => {
    if (busyRef.current || pickingRef.current) return false;
    if (!hasDraft(editorRef.current)) return true;
    setNotice({
      kind: 'info',
      text: editorRef.current?.blocked
        ? '当前只保留旧草稿，请先复制内容再点「取消」。'
        : '还有未保存的修改，请先保存或点「取消」放弃草稿。',
    });
    return false;
  };

  const clearSnapshot = useCallback(() => {
    clearPreview();
    setPendingNote(null);
    snapshotRef.current = null;
    setSnapshot(null);
    setLastSynced(null);
    setNotice(null);
    setSyncError(null);
    setFatal(null);
  }, [clearPreview]);

  const applySnapshot = useCallback((next: Snapshot) => {
    const switched = snapshotRef.current && snapshotRef.current.bindingId !== next.bindingId;
    if (switched || next.revision !== snapshotRef.current?.revision) clearPreview();
    setPendingNote(null);
    snapshotRef.current = next;
    setSnapshot(next);
    setFatal(null);
    setLastSynced(new Date());
    setSyncError(null);
    setNotice((prev) => {
      if (switched) return { kind: 'info', text: `当前笔记已切换为：${next.noteName}` };
      if (prev?.undo && !matchesBase(next, prev.undo)) {
        return { kind: 'info', text: '笔记已变化，原归档的快捷撤销已失效。' };
      }
      return prev;
    });
  }, [clearPreview]);

  // Every async read belongs to the interaction that started it. A delayed
  // response must not advance an open edit, replace a write, or undo a rebind.
  const invalidateRead = () => {
    readGeneration.current++;
    syncingRef.current = false;
    setSyncing(false);
  };

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (editorRef.current || busyRef.current || pickingRef.current || syncingRef.current) return;
    const generation = ++readGeneration.current;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const data = await api.list(signal);
      if (generation === readGeneration.current) applySnapshot(data);
    } catch (error) {
      if (generation !== readGeneration.current || signal?.aborted) return;
      const failure = toApiFailure(error);
      const { bindingId, noteName, noteKey, reason } = failure.details;
      const changed = typeof bindingId === 'string' && bindingId !== snapshotRef.current?.bindingId;
      if (failure.code === 'NOT_CONFIGURED') {
        clearSnapshot();
        setFatal(failure);
      } else if (changed || failure.code === 'NOT_FOUND' || reason === 'binding') {
        clearSnapshot();
        if (typeof noteName === 'string' && typeof noteKey === 'string') {
          setPendingNote({ name: noteName, key: noteKey });
        }
        if (failure.code === 'NOT_FOUND') setFatal(failure);
        else setSyncError(failure.message);
      } else {
        setSyncError(failure.message);
      }
    } finally {
      if (generation === readGeneration.current) {
        syncingRef.current = false;
        setSyncing(false);
      }
    }
  }, [applySnapshot, clearSnapshot]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = window.setInterval(onVisible, POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      readGeneration.current++;
      syncingRef.current = false;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [refresh]);

  const pickAndBind = async () => {
    if (!canLeaveEditor()) return;
    if (quickPending) {
      setNotice({ kind: 'info', text: '请先添加或清空快速新增的草稿，再更换笔记。' });
      return;
    }
    invalidateRead();
    pickingRef.current = true;
    setPicking(true);
    let switched = false;
    try {
      const result = await api.setup(snapshotRef.current?.bindingId);
      if (result.cancelled) {
        setNotice((prev) => ({ kind: 'info', text: '已取消，配置没有改动。', undo: prev?.undo }));
        return;
      }
      // The Host has already switched. Until a new list succeeds no old
      // row or stale undo may be actionable, even if the next request fails.
      switched = true;
      showEditor(null);
      clearSnapshot();
      if (result.noteName) setPendingNote({ name: result.noteName, key: result.noteKey });
      const data = await api.list();
      applySnapshot(data);
      setNotice(data.bindingId === result.bindingId
        ? { kind: 'ok', text: `已绑定新的待办笔记：${data.noteName}` }
        : { kind: 'info', text: `笔记已再次切换，当前显示：${data.noteName}` });
    } catch (error) {
      const failure = toApiFailure(error);
      if (switched) {
        setSyncError(`已更换笔记，但读取列表失败。请重试：${failure.message}`);
      } else if (failure.details.reason === 'binding' ||
                 ['NETWORK_ERROR', 'BAD_RESPONSE', 'INCOMPATIBLE_HOST'].includes(failure.code)) {
        // Losing the reply does not mean the Host rolled back the switch.
        showEditor(null);
        clearSnapshot();
        setSyncError('待办绑定结果待确认，已停用旧列表。请重试读取。');
      } else {
        setNotice({ kind: 'error', text: `选择笔记失败：${failure.message}` });
      }
    } finally {
      pickingRef.current = false;
      setPicking(false);
    }
  };

  const cancelEdit = () => {
    const wasBlocked = editorRef.current?.blocked;
    showEditor(null);
    setNotice((prev) => prev?.undo ? prev : null);
    if (wasBlocked) void refresh();
  };

  const openEditor = (task: Todo) => {
    if (!snapshot || !canLeaveEditor()) return;
    if (!task.id || taskIssue(task, snapshot.duplicateIds)) {
      setNotice({ kind: 'error', text: '这条任务暂时只读。请查看顶部 ID 提示，先在原笔记中核对块引用。' });
      return;
    }
    invalidateRead();
    showEditor(openSession(snapshot, { ...task, id: task.id }));
  };

  const toggleExpanded = (task: Todo) => {
    if (task.id && editorRef.current?.id === task.id) {
      if (canLeaveEditor()) showEditor(null);
    } else {
      openEditor(task);
    }
  };

  const updateDraft = (patch: Partial<Draft>) => {
    const current = editorRef.current;
    if (!current || current.blocked || busyRef.current) return;
    showEditor({ ...current, draft: { ...current.draft, ...patch } });
  };

  const chooseView = (mode: ViewMode): boolean => {
    if (view === mode) return true;
    if (!canLeaveEditor()) return false;
    showEditor(null);
    setView(mode);
    return true;
  };

  const navigateView = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const size = VIEWS.length;
    let next: number;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = size - 1; break;
      case 'ArrowLeft': next = (index + size - 1) % size; break;
      case 'ArrowRight': next = (index + 1) % size; break;
      default: return;
    }
    event.preventDefault();
    if (chooseView(VIEWS[next])) {
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    }
  };

  const handleRefresh = () => {
    if (syncingRef.current || !canLeaveEditor()) return;
    showEditor(null);
    void refresh();
  };

  const beginBusy = (key: string): boolean => {
    if (busyRef.current || pickingRef.current) return false;
    if (key !== 'save') {
      if (!canLeaveEditor()) return false;
      showEditor(null);
    }
    invalidateRead();
    clearPreview();
    busyRef.current = true;
    setBusy(key);
    return true;
  };

  const endBusy = () => {
    busyRef.current = false;
    setBusy(null);
  };

  const mutationFailed = async (error: unknown, hint: string) => {
    const failure = toApiFailure(error);
    if (failure.code !== 'CONFLICT' || failure.details.reason === 'selecting') {
      setNotice({ kind: 'error', text: failure.message });
      return;
    }
    try {
      const latest = await api.list();
      const changedNote = latest.bindingId !== snapshotRef.current?.bindingId;
      applySnapshot(latest);
      setNotice({ kind: 'error', text: changedNote ? '笔记已切换，旧操作未执行。请核对当前笔记。' : hint });
    } catch {
      setNotice({ kind: 'error', text: '笔记已有变化，重新载入失败。请刷新后核对。' });
    }
  };

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!snapshot || quickDetached || !quickTitle.trim() || !beginBusy('add')) return;
    const title = quickTitle.trim();
    try {
      const data = await api.create({
        title, due: quickDue || null, priority: quickPriority || null, ...writeBase(snapshot),
      });
      applySnapshot(data);
      setQuick(EMPTY_QUICK);
      setNotice({ kind: 'ok', text: `已添加「${title}」，并写入 Obsidian 笔记。` });
    } catch (error) {
      await mutationFailed(error, '文件已在别处更新，标题已保留。核对后再点添加。');
    } finally {
      endBusy();
    }
  };

  const handleToggle = async (task: Todo, completed: boolean) => {
    if (!snapshot || !task.id || !beginBusy(`toggle:${task.id}`)) return;
    try {
      applySnapshot(await api.toggle(task.id, completed, writeBase(snapshot)));
      setNotice({ kind: 'ok', text: completed ? '已完成，做得不错。' : '已恢复为未完成。' });
    } catch (error) {
      await mutationFailed(error, '文件已在别处更新，请确认最新状态后再勾选。');
    } finally {
      endBusy();
    }
  };

  const reconcileEdit = async (session: EditSession) => {
    let latest: Snapshot;
    try {
      latest = await api.list();
    } catch {
      setNotice({ kind: 'error', text: '重新读取失败，草稿和原版本已保留。可稍后再试。' });
      return;
    }
    const task = visibleTasks(latest.tasks, view, localDateString()).find((item) => item.id === session.id);
    const merged = mergeSession(session, latest, task);
    showEditor(merged);
    if (merged.blocked) {
      setNotice(null);
      return;
    }
    applySnapshot(latest);
    setNotice({
      kind: 'info',
      text: merged.conflicts.length
        ? '同一字段在两边都被修改，请逐项选择后再保存。'
        : '已合并笔记中的其他改动，草稿还在。请核对后保存。',
    });
  };

  const handleSave = async () => {
    const session = editorRef.current;
    if (!session || session.blocked || session.conflicts.length || !session.draft.title.trim()) return;
    if (!beginBusy('save')) return;
    try {
      const patch = changedFields(session);
      if (Object.keys(patch).length === 0) {
        showEditor(null);
        setNotice({ kind: 'info', text: '没有需要写入的改动。' });
        return;
      }
      const data = await api.update(session.id, patch, session.base);
      applySnapshot(data);
      showEditor(null);
      setNotice({ kind: 'ok', text: data.changed === false ? '内容没有变化。' : '已保存到 Obsidian 笔记。' });
    } catch (error) {
      const failure = toApiFailure(error);
      if ((failure.code === 'CONFLICT' && failure.details.reason !== 'selecting') || failure.code === 'NOT_FOUND') {
        await reconcileEdit(session);
      } else {
        setNotice({ kind: 'error', text: failure.message });
      }
    } finally {
      endBusy();
    }
  };

  const requestDelete = (task: Todo) => {
    if (!snapshot || !task.id || taskIssue(task, snapshot.duplicateIds) || !canLeaveEditor()) return;
    if (editorRef.current?.id !== task.id) openEditor(task);
    setConfirmDeleteId(task.id);
  };

  const handleDelete = async () => {
    const session = editorRef.current;
    if (!session || session.id !== confirmDeleteId || !beginBusy('delete')) return;
    try {
      const data = await api.remove(session.id, session.base);
      applySnapshot(data);
      setNotice({
        kind: 'info',
        text: data.undoId ? '已移入笔记文末的归档区。' : '已归档，本次写入未保留可撤销的备份。',
        undo: data.undoId ? { ...writeBase(data), undoId: data.undoId, id: session.id } : undefined,
      });
    } catch (error) {
      await mutationFailed(error, '文件已在别处更新，请确认后重新移除。');
    } finally {
      endBusy();
    }
  };

  const handleUndo = async () => {
    const receipt = notice?.undo;
    const current = snapshotRef.current;
    if (!current || !receipt || !matchesBase(current, receipt) || !beginBusy('undo')) return;
    try {
      const data = await api.undo(receipt);
      applySnapshot(data);
      const restored = data.undoneFrom === receipt.baseRevision && data.bindingId === receipt.bindingId &&
        data.tasks.some((task) => task.id === receipt.id);
      setNotice(restored
        ? { kind: 'ok', text: '已撤销移除，任务回到待办列表。' }
        : { kind: 'info', text: '笔记状态已变化，请核对最新列表。' });
    } catch (error) {
      await mutationFailed(error, '笔记在移除后又有更新，原归档的快捷撤销已失效。');
    } finally {
      endBusy();
    }
  };

  const handleSync = async () => {
    if (!snapshot || !beginBusy('sync')) return;
    try {
      const data = await api.sync(writeBase(snapshot));
      applySnapshot(data);
      const count = data.assignments?.length ?? 0;
      setNotice({ kind: 'ok', text: count > 0 ? `已修复 ${count} 个任务 ID。已有自定义块 ID 的行保持原样。` : 'ID 检查完成，没有可自动修复的项目。' });
    } catch (error) {
      await mutationFailed(error, '文件已在别处更新，请确认后再次修复 ID。');
    } finally {
      endBusy();
    }
  };

  const today = localDateString();
  const counts = snapshotCounts(snapshot, today);
  const duplicateIds = snapshot?.duplicateIds ?? [];
  const list = snapshot ? visibleTasks(snapshot.tasks, view, today) : [];
  const issueCount = snapshot?.issues.length ?? 0;
  const protectedCount = snapshot?.issues.filter((issue) => issue.protected).length ?? 0;
  const repairCount = issueCount - protectedCount;
  const todayItems = snapshot ? visibleTasks(snapshot.tasks, 'today', today) : [];
  const overdueToday = todayItems.filter((task) => classifyForDay(task, today).status === 'overdue').length;
  const noteKey = snapshot?.noteKey ?? pendingNote?.key;
  const paused = Boolean(editor?.blocked);
  const syncLabel = paused ? '草稿只读' : syncing ? '同步中…' : syncError ? '同步失败'
    : lastSynced ? `已同步 ${clockLabel(lastSynced)}` : fatal ? '' : '等待同步…';
  const syncClass = syncing ? 'is-syncing' : syncError || paused ? 'is-error' : '';

  return (
    <div className="dot-root">
      <div className="dot-panel">
        <div className="dot-head">
          <div className="dot-head-title">
            <span className="dot-logo" aria-hidden="true">✓</span>
            <h2>我的待办</h2>
            {snapshot && <span className="dot-count" aria-label={`${counts.open} 条未完成`}>{counts.open}</span>}
          </div>
          {!fatal && (
            <div className="dot-sync" aria-live="polite">
              <span className={`dot-sync-dot ${syncClass}`} aria-hidden="true" />
              <span>{syncLabel}</span>
              <button
                type="button"
                className={`dot-icon-btn ${syncing ? 'is-spinning' : ''}`}
                onClick={handleRefresh}
                disabled={locked || syncing}
                title="立即刷新"
                aria-label="立即刷新"
              >
                <span aria-hidden="true">↻</span>
              </button>
            </div>
          )}
        </div>
        <div className="dot-sub">
          <span className="dot-source">来自 Obsidian · <strong>{snapshot?.noteName ?? pendingNote?.name ?? '未连接'}</strong></span>
          {noteKey && (
            <span className="dot-source-key" title="由笔记路径生成的简短标识，用于区分同名笔记">{noteKey}</span>
          )}
          {pendingNote && <span className="dot-bound-pending">已绑定 · 待读取</span>}
          {snapshot && !paused && (
            <button
              className="dot-link-btn"
              type="button"
              aria-expanded={Boolean(preview)}
              aria-controls={preview ? 'dot-backup-preview' : undefined}
              onClick={() => preview ? clearPreview() : void openPreview(snapshot)}
              disabled={locked}
            >
              备份状态
            </button>
          )}
          {!fatal && (
            <button
              type="button"
              className="dot-link-btn"
              onClick={() => void pickAndBind()}
              disabled={locked}
              title="用系统对话框选择另一篇 Obsidian 待办笔记"
            >
              {picking ? '请在弹出的窗口里选择…' : '更换笔记…'}
            </button>
          )}
        </div>

        {snapshot && preview && !paused && (
          <BackupPreview preview={preview} onReload={() => void openPreview(snapshot)} />
        )}

        {snapshot && syncError && (
          <div className="dot-banner is-error" role="status">
            <span>同步失败：{syncError} 当前显示的是上次成功读取的内容。</span>
            <button type="button" className="dot-btn" onClick={() => void refresh()} disabled={locked || syncing}>重试</button>
          </div>
        )}

        {notice && (
          <div className={`dot-notice is-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'} aria-live="polite">
            <span className="dot-notice-text">{notice.text}</span>
            <span className="dot-notice-actions">
              {notice.undo && (
                <button type="button" className="dot-link-btn" onClick={() => void handleUndo()} disabled={locked || syncing}>
                  {busy === 'undo' ? '撤销中…' : '撤销'}
                </button>
              )}
              <button type="button" className="dot-icon-btn" onClick={() => setNotice(null)} aria-label="关闭提示" title="关闭提示">×</button>
            </span>
          </div>
        )}

        {snapshot && issueCount > 0 && (
          <div className="dot-banner" role="status">
            <span>
              {protectedCount > 0 && `${protectedCount} 行已有自定义或格式异常的块 ID，已保留为只读。请在原笔记中核对引用。`}
              {repairCount > 0 && `${repairCount} 处 ID 缺失或重复，修复后即可编辑。`}
            </span>
            {repairCount > 0 && (
              <button type="button" className="dot-btn" onClick={() => void handleSync()} disabled={locked || syncing}>
                {busy === 'sync' ? '修复中…' : '修复 ID'}
              </button>
            )}
          </div>
        )}

        {fatal ? (
          <SetupCard failure={fatal} onRetry={() => void refresh()} onPick={() => void pickAndBind()} picking={picking} />
        ) : !snapshot ? (
          <div role={syncError ? 'alert' : 'status'} aria-busy={syncing}>
            {!syncError && <><div className="dot-skeleton" /><div className="dot-skeleton" /><div className="dot-skeleton" /></>}
            <div className="dot-loading-note">{syncError || '正在读取 Obsidian 笔记…'}</div>
            {syncError && (
              <div className="dot-setup-actions">
                <button type="button" className="dot-btn" onClick={() => void refresh()}>重试</button>
              </div>
            )}
          </div>
        ) : (
          <>
            <form className="dot-quick" onSubmit={(event) => void handleAdd(event)}>
              <div className="dot-quick-row">
                <input
                  className="dot-input dot-quick-title"
                  value={quickTitle}
                  onChange={(event) => changeQuick({ title: event.target.value })}
                  placeholder="添加一条待办，回车保存…"
                  aria-label="新待办标题"
                  maxLength={500}
                  disabled={locked}
                />
                <button type="submit" className="dot-btn dot-btn-primary" disabled={locked || quickDetached || quickTitle.trim() === ''}>
                  {busy === 'add' ? '添加中…' : '添加'}
                </button>
              </div>
              <div className="dot-quick-meta">
                <label className="dot-inline-field">
                  <span>截止</span>
                  <input type="date" value={quickDue} onChange={(event) => changeQuick({ due: event.target.value })} aria-label="新待办的截止日期" disabled={locked} />
                </label>
                <label className="dot-inline-field">
                  <span>优先级</span>
                  <select value={quickPriority} onChange={(event) => changeQuick({ priority: event.target.value as Draft['priority'] })} aria-label="新待办的优先级" disabled={locked}>
                    {PRIORITY_OPTIONS.map((option) => (
                      <option key={option.value ?? 'none'} value={option.value ?? ''}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <span className="dot-quick-hint">详情可稍后展开填写</span>
              </div>
              {quickDetached && (
                <div className="dot-banner is-error" role="alert">
                  <span>这份新增草稿属于之前的笔记，已暂停添加。请先复制内容。</span>
                  <button type="button" className="dot-btn" onClick={() => setQuick(EMPTY_QUICK)}>清空草稿</button>
                </div>
              )}
            </form>

            <div className="dot-tabs" role="tablist" aria-label="待办视图">
              {VIEWS.map((mode, index) => (
                <button
                  key={mode}
                  type="button"
                  className="dot-tab"
                  id={`dot-tab-${mode}`}
                  title={mode === 'open' ? '全部未完成任务' : VIEW_LABELS[mode]}
                  role="tab"
                  aria-controls="dot-current-view"
                  aria-selected={view === mode}
                  tabIndex={view === mode ? 0 : -1}
                  onClick={() => chooseView(mode)}
                  onKeyDown={(event) => navigateView(event, index)}
                >
                  {VIEW_LABELS[mode]}<span className="dot-tab-count">{counts[mode]}</span>
                </button>
              ))}
            </div>
            <div id="dot-current-view" role="tabpanel" aria-labelledby={`dot-tab-${view}`} tabIndex={0}>
              <div className="dot-view-note">
                {view === 'open' && '未完成的任务；逾期的排在前面。点击标题展开详情与编辑。'}
                {view === 'today' && `今天 ${today} · 计划或截止在今天及以前 · 逾期 ${overdueToday} 条`}
                {view === 'done' && '已完成的任务按完成日期排列；勾选框可以恢复为未完成。'}
              </div>

              {list.length === 0 ? (
                <div className="dot-empty">
                  <div className="dot-empty-icon" aria-hidden="true">{view === 'done' ? '✓' : view === 'today' ? '☕' : '＋'}</div>
                  <div className="dot-empty-title">
                    {view === 'done' ? '还没有完成的任务' : view === 'today' ? '今天没有到期的待办' : '待办清单是空的'}
                  </div>
                  <div className="dot-empty-text">
                    {view === 'done' ? '完成一条后，它会带着完成日期出现在这里。' : view === 'today' ? '喘口气，或者在上面的输入框加一条今天的任务。' : '在上面写下第一件想完成的事，回车就会同步到 Obsidian。'}
                  </div>
                </div>
              ) : (
                <div className="dot-list" role="list">
                  {list.map((task, index) => {
                    const issue = taskIssue(task, duplicateIds);
                    const kept = !task.id && protectedCount > 0 && /(?:^|[ \t])\^[A-Za-z0-9-]+$/.test(task.title);
                    const issueHint = kept ? '已有自定义块 ID，请在原笔记中核对' : '请先修复 block id';
                    const isExpanded = !issue && Boolean(task.id) && expandedId === task.id;
                    const info = classifyForDay(task, today);
                    const overdue = !task.completed && info.status === 'overdue';
                    const dueToday = !task.completed && isDueForDay(task, today);
                    const firstDetailLine = task.detail ? task.detail.split('\n').find((line) => line.trim() !== '') ?? '' : '';
                    const editorId = task.id ? `dot-editor-${task.id}` : undefined;
                    return (
                      <div key={issue ? `issue-${index}` : task.id} className={`dot-item ${isExpanded ? 'is-expanded' : ''} ${task.completed ? 'is-done' : ''}`} role="listitem">
                        <div className="dot-row">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={task.completed}
                            aria-label={task.completed ? `恢复为未完成：${task.title || '无标题'}` : `标记完成：${task.title || '无标题'}`}
                            className="dot-check"
                            disabled={locked || issue}
                            title={issue ? issueHint : task.completed ? '恢复为未完成' : '标记完成'}
                            onClick={() => void handleToggle(task, !task.completed)}
                          >
                            {task.completed ? '✓' : ''}
                          </button>
                          <button
                            type="button"
                            className="dot-row-main"
                            onClick={() => toggleExpanded(task)}
                            aria-expanded={isExpanded}
                            aria-controls={isExpanded ? editorId : undefined}
                            title={issue ? issueHint : isExpanded ? '收起详情' : '展开详情与编辑'}
                          >
                            <span className="dot-title">{task.title || '（无标题）'}</span>
                            {!isExpanded && firstDetailLine && <span className="dot-preview">{firstDetailLine}</span>}
                            <span className="dot-badges">
                              {issue && <span className="dot-badge is-warn">{kept ? '已有块 ID · 只读' : '需修复 ID'}</span>}
                              {overdue && <span className="dot-badge is-overdue">逾期 {info.overdueDays} 天</span>}
                              {task.due && (
                                <span className={`dot-badge ${overdue ? 'is-overdue' : dueToday && !task.completed ? 'is-today' : ''}`} title={`截止日期 ${task.due}`}>
                                  📅 {shortDate(task.due, today)}
                                </span>
                              )}
                              {task.scheduled && (
                                <span className={`dot-badge ${!task.completed && !task.due && task.scheduled < today ? 'is-overdue' : dueToday && task.scheduled === today ? 'is-today' : ''}`} title={`计划日期 ${task.scheduled}`}>
                                  ⏳ {shortDate(task.scheduled, today)}
                                </span>
                              )}
                              {task.completed && (
                                <span className="dot-badge is-done">✅ {task.done ? shortDate(task.done, today) : '已完成'}</span>
                              )}
                              {priorityBadge(task.priority)}
                              {task.cancelled && <span className="dot-badge is-warn">❌ {shortDate(task.cancelled, today)}</span>}
                              {!isExpanded && <span className="dot-chevron" aria-hidden="true">▸</span>}
                            </span>
                          </button>
                          {!task.completed && (
                            <button
                              type="button"
                              className="dot-row-delete"
                              onClick={() => requestDelete(task)}
                              disabled={locked || issue}
                              title={issue ? issueHint : '移除（归档）'}
                              aria-label={`移除待办：${task.title || '无标题'}`}
                            >
                              ×
                            </button>
                          )}
                        </div>
                        {isExpanded && editor && draft && (
                          <div className="dot-editor" id={editorId}>
                            <label className="dot-field">
                              <span className="dot-field-label">标题</span>
                              <input
                                className="dot-input"
                                value={draft.title}
                                readOnly={Boolean(editor.blocked)}
                                onChange={(event) => updateDraft({ title: event.target.value })}
                                maxLength={500}
                                disabled={locked}
                              />
                            </label>
                            <label className="dot-field">
                              <span className="dot-field-label">详情（缩进保存在任务行下方，可写多行步骤）</span>
                              <textarea
                                className="dot-textarea"
                                rows={4}
                                value={draft.detail}
                                readOnly={Boolean(editor.blocked)}
                                onChange={(event) => updateDraft({ detail: event.target.value })}
                                placeholder="补充步骤、链接、上下文…"
                                disabled={locked}
                              />
                            </label>
                            <div className="dot-grid">
                              <label className="dot-field">
                                <span className="dot-field-label">计划 ⏳</span>
                                <input type="date" className="dot-input" value={draft.scheduled} onChange={(event) => updateDraft({ scheduled: event.target.value })} disabled={locked || Boolean(editor.blocked)} />
                              </label>
                              <label className="dot-field">
                                <span className="dot-field-label">截止 📅</span>
                                <input type="date" className="dot-input" value={draft.due} onChange={(event) => updateDraft({ due: event.target.value })} disabled={locked || Boolean(editor.blocked)} />
                              </label>
                              <label className="dot-field">
                                <span className="dot-field-label">优先级</span>
                                <select className="dot-select" value={draft.priority} onChange={(event) => updateDraft({ priority: event.target.value as Exclude<Priority, null> | '' })} disabled={locked || Boolean(editor.blocked)}>
                                  {PRIORITY_OPTIONS.map((option) => (
                                    <option key={option.value ?? 'none'} value={option.value ?? ''}>{option.label}</option>
                                  ))}
                                </select>
                              </label>
                            </div>
                            <div className="dot-field-label">block id · {task.id}</div>
                            <EditConflicts
                              session={editor}
                              onResolve={(field, useRemote) => {
                                const resolved = resolveField(editor, field, useRemote);
                                showEditor(resolved);
                                if (!resolved.conflicts.length) {
                                  setNotice({ kind: 'info', text: '冲突已处理，请核对内容后保存。' });
                                }
                              }}
                            />
                            <div className="dot-editor-actions">
                              <button type="button" className="dot-btn dot-btn-primary" onClick={() => void handleSave()} disabled={locked || Boolean(editor.blocked) || editor.conflicts.length > 0 || draft.title.trim() === ''}>
                                {busy === 'save' ? '保存中…' : '保存'}
                              </button>
                              <button type="button" className="dot-btn dot-btn-ghost" onClick={cancelEdit} disabled={locked}>取消</button>
                              <span className="dot-spacer" />
                              <button type="button" className="dot-btn dot-btn-danger" onClick={() => requestDelete(task)} disabled={locked || hasDraft(editor)}>移除…</button>
                            </div>
                            {confirmDeleteId === task.id && (
                              <div className="dot-confirm" role="alertdialog" aria-label="确认移除待办">
                                <span>把「{task.title || '这条待办'}」移入归档区？保留备份且笔记未再变化时可立即撤销。</span>
                                <div className="dot-confirm-actions">
                                  <button type="button" className="dot-btn dot-btn-danger-solid" onClick={() => void handleDelete()} disabled={locked}>
                                    {busy === 'delete' ? '正在移除…' : '确认移除'}
                                  </button>
                                  <button type="button" className="dot-btn" onClick={() => setConfirmDeleteId(null)} disabled={locked}>取消</button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export const inject = ['slots', 'sidebarRightTabs', 'sidebarRight'];

export function apply(ctx: ClientContext): void {
  ctx.effect(() => {
    ensureStyles();
    return () => {
      const style = document.getElementById(STYLE_ID);
      if (style) style.remove();
    };
  }, 'dsh-obsidian-todo: styles');

  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id: TAB_ID,
        kind: TAB_KIND,
        priority: 'extension',
        title: () => '待办',
        guide: [
          {
            id: 'todos',
            title: () => '我的待办',
            description: () => '来自 Obsidian 的个人待办',
          },
        ],
      }),
    'dsh-obsidian-todo: tab type',
  );

  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.right.pane.tab', () =>
        ctx.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID }, TodoPanel),
      ),
    'dsh-obsidian-todo: right sidebar panel',
  );

  const Footer = ({ wide }: { wide?: boolean }): ReactNode => (
    <button type="button" className="dot-footer-action" title="打开个人待办" aria-label="打开个人待办" onClick={() => ctx.sidebarRight.openTab(TAB_KIND)}>
      <span className="dot-footer-icon" aria-hidden="true">✓</span>
      {wide !== false && <span>待办</span>}
    </button>
  );

  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.footer.action', () =>
        ctx.slots.register(
          { name: 'sidebar.footer.action', id: 'dsh-obsidian-todo', order: 80, label: '待办' },
          Footer,
        ),
      ),
    'dsh-obsidian-todo: sidebar entry',
  );
}

export default { inject, apply };
