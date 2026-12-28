import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ApiFailure, api, emptyDraft, toApiFailure } from './api';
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
import type { Draft, Priority, Snapshot, Todo } from './types';

const TAB_ID = 'dsh-obsidian-todo/panel';
const TAB_KIND = 'obsidianTodo';
const POLL_INTERVAL_MS = 4000;

interface Notice {
  kind: 'info' | 'ok' | 'error';
  text: string;
  undo?: boolean;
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
        <p>这个面板只读写你自己的 Obsidian Markdown 笔记。点下面的按钮，在弹窗里选 Obsidian 库目录和待办笔记（没有笔记可以新建库里的 DSH待办.md），选完立即生效，不用改配置文件，也不用重启 DSH。</p>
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

function TodoPanel(): ReactNode {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const snapshotRef = useRef<Snapshot | null>(null);
  const [fatal, setFatal] = useState<ApiFailure | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [view, setView] = useState<ViewMode>('open');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDue, setQuickDue] = useState('');
  const [quickPriority, setQuickPriority] = useState<Exclude<Priority, null> | ''>('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const expandedIdRef = useRef<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);

  const applySnapshot = useCallback((next: Snapshot) => {
    snapshotRef.current = next;
    setSnapshot(next);
    setLastSynced(new Date());
    setSyncError(null);
  }, []);

  const closeEditor = useCallback(() => {
    expandedIdRef.current = null;
    setExpandedId(null);
    setDraft(null);
    setConfirmDeleteId(null);
  }, []);

  const refresh = useCallback(async (options: { force?: boolean } = {}) => {
    if (busyRef.current || syncingRef.current) return;
    if (expandedIdRef.current !== null && !options.force) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const data = await api.list();
      applySnapshot(data);
      setFatal(null);
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === 'NOT_CONFIGURED' || failure.code === 'NOT_FOUND') {
        snapshotRef.current = null;
        setSnapshot(null);
        setFatal(failure);
        closeEditor();
      } else {
        setSyncError(failure.message);
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [applySnapshot, closeEditor]);

  const pickAndBind = useCallback(async () => {
    if (pickingRef.current) return;
    pickingRef.current = true;
    setPicking(true);
    setNotice(null);
    try {
      const result = await api.setup();
      if (result.cancelled) {
        setNotice({ kind: 'info', text: '已取消，配置没有改动。' });
        return;
      }
      closeEditor();
      const data = await api.list();
      applySnapshot(data);
      setFatal(null);
      setSyncError(null);
      setNotice({ kind: 'ok', text: result.noteName ? `已绑定新的待办笔记：${result.noteName}` : '已绑定新的待办笔记。' });
    } catch (error) {
      const failure = toApiFailure(error);
      setNotice({ kind: 'error', text: `选择笔记失败：${failure.message}` });
    } finally {
      pickingRef.current = false;
      setPicking(false);
    }
  }, [applySnapshot, closeEditor]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    syncingRef.current = true;
    setSyncing(true);
    api.list(controller.signal)
      .then((data) => {
        if (!active) return;
        applySnapshot(data);
        setFatal(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        const failure = toApiFailure(error);
        if (failure.code === 'NOT_CONFIGURED' || failure.code === 'NOT_FOUND') setFatal(failure);
        else setSyncError(failure.message);
      })
      .finally(() => {
        if (!active) return;
        syncingRef.current = false;
        setSyncing(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [applySnapshot]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (expandedIdRef.current !== null || busyRef.current) return;
      void refresh();
    }, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && expandedIdRef.current === null && !busyRef.current) {
        void refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [refresh]);

  const beginBusy = (key: string): boolean => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(key);
    return true;
  };
  const endBusy = () => {
    busyRef.current = false;
    setBusy(null);
  };

  const reloadLatest = async (): Promise<boolean> => {
    try {
      const latest = await api.list();
      applySnapshot(latest);
      return true;
    } catch {
      return false;
    }
  };

  const openEditor = (task: Todo) => {
    if (taskIssue(task, snapshotRef.current?.duplicateIds ?? [])) {
      setNotice({ kind: 'error', text: '这条任务的 block id 缺失或重复，请先点上方「修复 ID」后再编辑。' });
      return;
    }
    if (!task.id) return;
    expandedIdRef.current = task.id;
    setExpandedId(task.id);
    setDraft(emptyDraft(task));
    setConfirmDeleteId(null);
  };

  const toggleExpanded = (task: Todo) => {
    if (expandedIdRef.current === task.id && task.id) closeEditor();
    else openEditor(task);
  };

  const updateDraft = (patch: Partial<Draft>) => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  };

  const handleRefresh = () => {
    if (busyRef.current || syncingRef.current) return;
    closeEditor();
    setNotice(null);
    void refresh({ force: true });
  };

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!beginBusy('add')) return;
    const title = quickTitle.trim();
    if (!title) {
      endBusy();
      setNotice({ kind: 'error', text: '先写点什么再添加。' });
      return;
    }
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    const due = quickDue || null;
    const priority = quickPriority === '' ? null : quickPriority;
    try {
      const data = await api.create({ title, due, priority, baseRevision });
      applySnapshot(data);
      setQuickTitle('');
      setQuickDue('');
      setQuickPriority('');
      setNotice({ kind: 'ok', text: `已添加「${title}」，并写入 Obsidian 笔记。` });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === 'CONFLICT') {
        await reloadLatest();
        setNotice({ kind: 'error', text: '文件已在别处更新，已重新载入最新版本；标题已保留，请再点一次添加。' });
      } else {
        setNotice({ kind: 'error', text: failure.message });
      }
    } finally {
      endBusy();
    }
  };

  const handleToggle = async (task: Todo, completed: boolean) => {
    if (!task.id || !beginBusy(`toggle:${task.id}`)) return;
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    try {
      const data = await api.toggle(task.id, completed, baseRevision);
      applySnapshot(data);
      setNotice({ kind: 'ok', text: completed ? '已完成，做得不错。' : '已恢复为未完成。' });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === 'CONFLICT') {
        await reloadLatest();
        setNotice({ kind: 'error', text: '文件已在别处更新，已重新载入；请确认最新状态后再勾选。' });
      } else {
        setNotice({ kind: 'error', text: failure.message });
      }
    } finally {
      endBusy();
    }
  };

  const handleSave = async () => {
    const id = expandedIdRef.current;
    const currentDraft = draft;
    if (!id || !currentDraft || !beginBusy('save')) return;
    const title = currentDraft.title.trim();
    if (!title) {
      endBusy();
      setNotice({ kind: 'error', text: '标题不能为空。' });
      return;
    }
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    const patch = {
      title,
      detail: currentDraft.detail,
      scheduled: currentDraft.scheduled || null,
      due: currentDraft.due || null,
      priority: currentDraft.priority === '' ? null : currentDraft.priority,
    };
    try {
      const data = await api.update(id, patch, baseRevision);
      applySnapshot(data);
      closeEditor();
      setNotice({ kind: 'ok', text: data.changed === false ? '内容没有变化。' : '已保存到 Obsidian 笔记。' });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === 'CONFLICT') {
        const loaded = await reloadLatest();
        setNotice({
          kind: 'error',
          text: loaded
            ? '文件已在别处更新，已载入最新版本；草稿还在，确认后再次保存即可。'
            : '文件已在别处更新，但重新载入失败；请点刷新后再试。',
        });
      } else {
        setNotice({ kind: 'error', text: failure.message });
      }
    } finally {
      endBusy();
    }
  };

  const requestDelete = (task: Todo) => {
    if (taskIssue(task, snapshotRef.current?.duplicateIds ?? [])) {
      setNotice({ kind: 'error', text: '这条任务的 block id 缺失或重复，无法定位，请先修复 ID。' });
      return;
    }
    if (!task.id) return;
    if (expandedIdRef.current !== task.id) openEditor(task);
    setConfirmDeleteId(task.id);
  };

  const handleDelete = async () => {
    const id = confirmDeleteId;
    if (!id || !beginBusy('delete')) return;
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    try {
      const data = await api.remove(id, baseRevision);
      applySnapshot(data);
      closeEditor();
      setNotice({ kind: 'info', text: '已移入笔记文末的归档区。', undo: true });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === 'CONFLICT') {
        await reloadLatest();
        setConfirmDeleteId(null);
        setNotice({ kind: 'error', text: '文件已在别处更新，已重新载入；请确认后重新移除。' });
      } else {
        setNotice({ kind: 'error', text: failure.message });
      }
    } finally {
      endBusy();
    }
  };

  const handleUndo = async () => {
    if (!beginBusy('undo')) return;
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    try {
      const data = await api.undo(baseRevision);
      applySnapshot(data);
      setNotice({ kind: 'ok', text: '已撤销移除，任务回到待办列表。' });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === 'CONFLICT') {
        await reloadLatest();
        setNotice({ kind: 'error', text: '文件在移除后又被修改，已载入最新内容，无法自动撤销。' });
      } else {
        setNotice({ kind: 'error', text: failure.message });
      }
    } finally {
      endBusy();
    }
  };

  const handleSync = async () => {
    if (!beginBusy('sync')) return;
    const baseRevision = snapshotRef.current?.revision;
    if (!baseRevision) {
      endBusy();
      return;
    }
    try {
      const data = await api.sync(baseRevision);
      applySnapshot(data);
      const count = data.assignments?.length ?? 0;
      setNotice({ kind: 'ok', text: count > 0 ? `已修复 ${count} 个 block id，现在可以正常编辑。` : 'ID 检查完成，没有需要修复的项目。' });
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.code === 'CONFLICT') {
        await reloadLatest();
        setNotice({ kind: 'error', text: '文件已在别处更新，已重新载入；请确认后再次修复 ID。' });
      } else {
        setNotice({ kind: 'error', text: failure.message });
      }
    } finally {
      endBusy();
    }
  };

  const today = localDateString();
  const counts = snapshotCounts(snapshot, today);
  const duplicateIds = snapshot?.duplicateIds ?? [];
  const list = snapshot ? visibleTasks(snapshot.tasks, view, today) : [];
  const issueCount = snapshot?.issues.length ?? 0;
  const todayItems = snapshot ? visibleTasks(snapshot.tasks, 'today', today) : [];
  const overdueToday = todayItems.filter((task) => classifyForDay(task, today).status === 'overdue').length;
  const syncLabel = syncing
    ? '同步中…'
    : syncError
      ? '同步失败'
      : lastSynced
        ? `已同步 ${clockLabel(lastSynced)}`
        : fatal
          ? ''
          : '等待同步…';
  const syncClass = syncing ? 'is-syncing' : syncError ? 'is-error' : '';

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
                disabled={busy !== null || syncing}
                title="立即刷新（会关闭正在编辑的内容）"
                aria-label="立即刷新"
              >
                <span aria-hidden="true">↻</span>
              </button>
            </div>
          )}
        </div>
        <div className="dot-sub">
          <span>来自 Obsidian · <strong>{snapshot?.noteName ?? '未连接'}</strong></span>
          <span>数据只保存在你的 Markdown 笔记</span>
          {!fatal && (
            <button
              type="button"
              className="dot-link-btn"
              onClick={() => void pickAndBind()}
              disabled={picking || busy !== null}
              title="用系统对话框选择另一篇 Obsidian 待办笔记"
            >
              {picking ? '请在弹出的窗口里选择…' : '更换笔记…'}
            </button>
          )}
        </div>

        {snapshot && syncError && (
          <div className="dot-banner is-error" role="status">
            <span>同步失败：{syncError} 当前显示的是上次成功读取的内容。</span>
            <button type="button" className="dot-btn" onClick={() => void refresh()} disabled={busy !== null || syncing}>重试</button>
          </div>
        )}

        {notice && (
          <div className={`dot-notice is-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'} aria-live="polite">
            <span className="dot-notice-text">{notice.text}</span>
            <span className="dot-notice-actions">
              {notice.undo && (
                <button type="button" className="dot-link-btn" onClick={() => void handleUndo()} disabled={busy !== null || syncing}>
                  {busy === 'undo' ? '撤销中…' : '撤销'}
                </button>
              )}
              <button type="button" className="dot-icon-btn" onClick={() => setNotice(null)} aria-label="关闭提示" title="关闭提示">×</button>
            </span>
          </div>
        )}

        {snapshot && issueCount > 0 && (
          <div className="dot-banner" role="status">
            <span>有 {issueCount} 个 ID 问题：缺少或重复 block id 的任务暂时无法编辑，其他任务不受影响。</span>
            <button type="button" className="dot-btn" onClick={() => void handleSync()} disabled={busy !== null || syncing}>
              {busy === 'sync' ? '修复中…' : '修复 ID'}
            </button>
          </div>
        )}

        {fatal ? (
          <SetupCard failure={fatal} onRetry={() => void refresh({ force: true })} onPick={() => void pickAndBind()} picking={picking} />
        ) : !snapshot ? (
          <div aria-label="正在读取待办">
            <div className="dot-skeleton" />
            <div className="dot-skeleton" />
            <div className="dot-skeleton" />
            <div className="dot-loading-note">{syncError ? syncError : '正在读取 Obsidian 笔记…'}</div>
            {syncError && (
              <div className="dot-setup-actions">
                <button type="button" className="dot-btn" onClick={() => void refresh({ force: true })}>重试</button>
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
                  onChange={(event) => setQuickTitle(event.target.value)}
                  placeholder="添加一条待办，回车保存…"
                  aria-label="新待办标题"
                  maxLength={500}
                  disabled={busy !== null}
                />
                <button type="submit" className="dot-btn dot-btn-primary" disabled={busy !== null || quickTitle.trim() === ''}>
                  {busy === 'add' ? '添加中…' : '添加'}
                </button>
              </div>
              <div className="dot-quick-meta">
                <label className="dot-inline-field">
                  <span>截止</span>
                  <input type="date" value={quickDue} onChange={(event) => setQuickDue(event.target.value)} aria-label="新待办的截止日期" disabled={busy !== null} />
                </label>
                <label className="dot-inline-field">
                  <span>优先级</span>
                  <select value={quickPriority} onChange={(event) => setQuickPriority(event.target.value as Exclude<Priority, null> | '')} aria-label="新待办的优先级" disabled={busy !== null}>
                    {PRIORITY_OPTIONS.map((option) => (
                      <option key={option.value ?? 'none'} value={option.value ?? ''}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <span className="dot-quick-hint">详情可稍后展开填写</span>
              </div>
            </form>

            <div className="dot-tabs" role="tablist" aria-label="待办视图">
              <button type="button" role="tab" aria-selected={view === 'open'} className="dot-tab" onClick={() => { setView('open'); closeEditor(); }}>
                全部<span className="dot-tab-count">{counts.open}</span>
              </button>
              <button type="button" role="tab" aria-selected={view === 'today'} className="dot-tab" onClick={() => { setView('today'); closeEditor(); }}>
                今日<span className="dot-tab-count">{counts.today}</span>
              </button>
              <button type="button" role="tab" aria-selected={view === 'done'} className="dot-tab" onClick={() => { setView('done'); closeEditor(); }}>
                已完成<span className="dot-tab-count">{counts.done}</span>
              </button>
            </div>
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
                  const isExpanded = Boolean(task.id) && expandedId === task.id;
                  const info = classifyForDay(task, today);
                  const overdue = !task.completed && info.status === 'overdue';
                  const dueToday = !task.completed && isDueForDay(task, today);
                  const firstDetailLine = task.detail ? task.detail.split('\n').find((line) => line.trim() !== '') ?? '' : '';
                  const editorId = task.id ? `dot-editor-${task.id}` : undefined;
                  return (
                    <div key={task.id ?? `no-id-${index}`} className={`dot-item ${isExpanded ? 'is-expanded' : ''} ${task.completed ? 'is-done' : ''}`} role="listitem">
                      <div className="dot-row">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={task.completed}
                          aria-label={task.completed ? `恢复为未完成：${task.title || '无标题'}` : `标记完成：${task.title || '无标题'}`}
                          className="dot-check"
                          disabled={busy !== null || issue}
                          title={issue ? '请先修复 block id' : task.completed ? '恢复为未完成' : '标记完成'}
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
                          title={isExpanded ? '收起详情' : '展开详情与编辑'}
                        >
                          <span className="dot-title">{task.title || '（无标题）'}</span>
                          {!isExpanded && firstDetailLine && <span className="dot-preview">{firstDetailLine}</span>}
                          <span className="dot-badges">
                            {issue && <span className="dot-badge is-warn">需修复 ID</span>}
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
                            disabled={busy !== null || issue}
                            title={issue ? '请先修复 block id' : '移除（归档）'}
                            aria-label={`移除待办：${task.title || '无标题'}`}
                          >
                            ×
                          </button>
                        )}
                      </div>
                      {isExpanded && task.id === expandedId && draft && (
                        <div className="dot-editor" id={editorId}>
                          <label className="dot-field">
                            <span className="dot-field-label">标题</span>
                            <input
                              className="dot-input"
                              value={draft.title}
                              onChange={(event) => updateDraft({ title: event.target.value })}
                              maxLength={500}
                              disabled={busy !== null}
                            />
                          </label>
                          <label className="dot-field">
                            <span className="dot-field-label">详情（缩进保存在任务行下方，可写多行步骤）</span>
                            <textarea
                              className="dot-textarea"
                              rows={4}
                              value={draft.detail}
                              onChange={(event) => updateDraft({ detail: event.target.value })}
                              placeholder="补充步骤、链接、上下文…"
                              disabled={busy !== null}
                            />
                          </label>
                          <div className="dot-grid">
                            <label className="dot-field">
                              <span className="dot-field-label">计划 ⏳</span>
                              <input type="date" className="dot-input" value={draft.scheduled} onChange={(event) => updateDraft({ scheduled: event.target.value })} disabled={busy !== null} />
                            </label>
                            <label className="dot-field">
                              <span className="dot-field-label">截止 📅</span>
                              <input type="date" className="dot-input" value={draft.due} onChange={(event) => updateDraft({ due: event.target.value })} disabled={busy !== null} />
                            </label>
                            <label className="dot-field">
                              <span className="dot-field-label">优先级</span>
                              <select className="dot-select" value={draft.priority} onChange={(event) => updateDraft({ priority: event.target.value as Exclude<Priority, null> | '' })} disabled={busy !== null}>
                                {PRIORITY_OPTIONS.map((option) => (
                                  <option key={option.value ?? 'none'} value={option.value ?? ''}>{option.label}</option>
                                ))}
                              </select>
                            </label>
                          </div>
                          <div className="dot-field-label">block id · {task.id}</div>
                          <div className="dot-editor-actions">
                            <button type="button" className="dot-btn dot-btn-primary" onClick={() => void handleSave()} disabled={busy !== null || draft.title.trim() === ''}>
                              {busy === 'save' ? '保存中…' : '保存'}
                            </button>
                            <button type="button" className="dot-btn dot-btn-ghost" onClick={closeEditor} disabled={busy !== null}>取消</button>
                            <span className="dot-spacer" />
                            <button type="button" className="dot-btn dot-btn-danger" onClick={() => requestDelete(task)} disabled={busy !== null}>移除…</button>
                          </div>
                          {confirmDeleteId === task.id && (
                            <div className="dot-confirm" role="alertdialog" aria-label="确认移除待办">
                              <span>把「{task.title || '这条待办'}」移入笔记文末的归档区？归档后可以立即点“撤销”恢复。</span>
                              <div className="dot-confirm-actions">
                                <button type="button" className="dot-btn dot-btn-danger-solid" onClick={() => void handleDelete()} disabled={busy !== null}>
                                  {busy === 'delete' ? '正在移除…' : '确认移除'}
                                </button>
                                <button type="button" className="dot-btn" onClick={() => setConfirmDeleteId(null)} disabled={busy !== null}>取消</button>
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
