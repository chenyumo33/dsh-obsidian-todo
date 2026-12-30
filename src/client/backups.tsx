import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api, toApiFailure } from './api';
import type { BackupStatus, Snapshot } from './types';

type Preview =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'loaded'; info: BackupStatus; outdated: boolean };

const labels: Record<BackupStatus['status'], string> = {
  empty: '本笔记还没有备份。',
  ready: '最新备份与当前笔记匹配，已通过校验。',
  diverged: '备份后笔记已有变化，请勿直接回退。',
  damaged: '最新备份校验失败，已停止使用该备份。',
  missing: '源笔记暂时找不到，备份仍保留，未自动创建文件。',
};

/** A status request is independent of polling: never repair IDs or close a draft. */
export function useBackupPreview() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const generation = useRef(0);
  const clearPreview = useCallback(() => {
    generation.current++;
    setPreview(null);
  }, []);
  useEffect(() => () => { generation.current++; }, []);

  const openPreview = async (snapshot: Snapshot) => {
    const ticket = ++generation.current;
    setPreview({ state: 'loading' });
    try {
      const result = await api.backups();
      if (ticket !== generation.current) return;
      if (result.bindingId !== snapshot.bindingId || result.noteKey !== snapshot.noteKey) {
        setPreview({ state: 'error', message: '当前笔记已切换，请先刷新待办列表。' });
        return;
      }
      setPreview({ state: 'loaded', info: result.backups, outdated: result.revision !== snapshot.revision });
    } catch (error) {
      if (ticket === generation.current) {
        setPreview({ state: 'error', message: `读取备份状态失败：${toApiFailure(error).message}` });
      }
    }
  };
  return { preview, clearPreview, openPreview };
}

export function BackupPreview({ preview, onReload }: { preview: Preview; onReload: () => void }): ReactNode {
  const info = preview.state === 'loaded' ? preview.info : null;
  return (
    <div id="dot-backup-preview" className="dot-backup-panel" aria-live="polite" aria-busy={preview.state === 'loading'}>
      <div className="dot-backup-heading">
        <b>本笔记的备份</b>
        {preview.state !== 'loading' && (
          <button type="button" className="dot-link-btn" onClick={onReload}>重新检查</button>
        )}
      </div>
      {preview.state === 'loading' && <span>正在检查本地备份…</span>}
      {preview.state === 'error' && <span role="alert">{preview.message}</span>}
      {info && (
        <>
          <div>
            {info.storage === 'custom' ? '自定义目录' : '笔记旁的默认目录'} ·
            {info.retention > 0 ? ` 已存 ${info.count} / ${info.retention} 份` : ` 下次写入后不保留备份（现存 ${info.count} 份）`}
          </div>
          {info.latestAt && <div>最近备份：{new Date(info.latestAt).toLocaleString('zh-CN', { hour12: false })}</div>}
          <div className={`dot-backup-status is-${info.status}`}>{labels[info.status]}</div>
          {preview.state === 'loaded' && preview.outdated && <div>磁盘版本有更新，待办列表尚未刷新。</div>}
          {info.count > info.retention && <div>超出当前保留上限；更改策略不会立即删除已有备份。</div>}
          {info.legacyCount > 0 && (
            <div className="dot-backup-legacy">根目录另有 {info.legacyCount} 份旧版备份，来源未确认，不参与撤销和清理。</div>
          )}
        </>
      )}
    </div>
  );
}
