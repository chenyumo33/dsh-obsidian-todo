import { randomBytes } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ErrorCodes, TodoError, toTodoError } from './core/errors.js';
import { todayLocal } from './core/dates.js';
import { assertTodoText, splitLinesWithOffsets } from './core/markdown.js';
import { canonicalPath } from './core/paths.js';
import { literalLines } from './core/regions.js';
import {
  acquireLock, atomicWriteFile, checkDirectory, decodeTodoBytes, defaultBackupDir,
  hashBytes, readTodoFile, writeExclusive,
} from './core/store.js';
import { renderWikilinkProjection, upsertProjectionBlock } from './projections.js';

/** Insert below a unique, literal heading outside examples. No match returns null. */
export function insertProjectionUnderHeading(diaryText, block, heading = '## 今日待办') {
  assertTodoText(diaryText);
  assertTodoText(block);
  if (typeof heading !== 'string' || !heading.trim() || /[\r\n\0]/.test(heading)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '请指定单行标题。');
  }
  const { lines } = splitLinesWithOffsets(diaryText);
  const hidden = literalLines(lines);
  const matches = lines.filter((line, i) => !hidden.has(i) && line.text.trimEnd() === heading.trimEnd());
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    throw new TodoError(ErrorCodes.MALFORMED_DOCUMENT, '日记包含多个同名标题。请先选用唯一标题，再写入投影。');
  }
  const cleanBlock = block.replace(/\n+$/u, '');
  const end = matches[0].end;
  if (end === diaryText.length) return `${diaryText}\n\n${cleanBlock}\n`;
  return `${diaryText.slice(0, end + 1)}\n${cleanBlock}\n${diaryText.slice(end + 1)}`;
}

function planProjection(text, block, heading) {
  // A real existing pair always wins, even if the user moved the heading.
  const result = upsertProjectionBlock(text, block);
  if (result.mode !== 'appended' || !heading) return result;
  const inserted = insertProjectionUnderHeading(text, block, heading);
  return inserted === null ? result : { text: inserted, mode: 'inserted-under-heading', changed: true };
}

function sameFileError() {
  return new TodoError(ErrorCodes.VALIDATION_ERROR, '待办和日记必须是两个独立文件。');
}

async function readInputs(todo, diary, fsImpl) {
  try {
    const [a, b] = await Promise.all([todo, diary].map((file) => fsImpl.stat(file, { bigint: true })));
    if (a.ino && a.dev === b.dev && a.ino === b.ino) throw sameFileError();
    if (!a.isFile() || !b.isFile()) throw new TodoError(ErrorCodes.VALIDATION_ERROR, '待办与日记都应是普通文件。');
    const snapshot = await readTodoFile(todo, { fsImpl });
    const bytes = await fsImpl.readFile(diary);
    return { snapshot, bytes, mode: Number(b.mode) & 0o777, text: decodeTodoBytes(bytes) };
  } catch (error) {
    if (error?.code === 'ENOENT') throw new TodoError(ErrorCodes.NOT_FOUND, '待办或日记文件不存在。');
    throw toTodoError(error);
  }
}

/**
 * Read-only unless write is explicitly true. Only the managed region is
 * replaced. Cooperate with other writers using the diary's canonical lock;
 * recheck both source revisions after staging and on every rename attempt.
 */
export async function syncDiaryProjection({
  todoFile, diaryFile, noteName, date = todayLocal(), heading = '## 今日待办',
  write = false, fsImpl = fsp, lockTimeoutMs, lockStaleMs,
} = {}) {
  if (![todoFile, diaryFile].every((s) => typeof s === 'string' && s.trim()) || typeof write !== 'boolean') {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '请提供待办和日记路径，write 须为布尔值。');
  }
  const todo = canonicalPath(todoFile);
  const diary = canonicalPath(diaryFile);
  if (todo === diary) throw sameFileError();
  const original = await readInputs(todo, diary, fsImpl);
  const target = noteName ?? path.basename(todoFile).replace(/\.md$/i, '');
  const block = renderWikilinkProjection({ noteName: target, date, source: original.snapshot.document });
  const { text, mode, changed } = planProjection(original.text, block, heading);
  const revisionBefore = hashBytes(original.bytes);
  const output = {
    ok: true, dryRun: !write, todo, diary, noteName: target, date, changed, mode, block, backup: null,
    bytesBefore: original.bytes.length, bytesAfter: Buffer.byteLength(text, 'utf8'), revisionBefore,
  };
  if (!write || !changed) return output;

  const root = defaultBackupDir(diary);
  checkDirectory(root);
  const lock = await acquireLock(root, { fsImpl, timeoutMs: lockTimeoutMs, staleMs: lockStaleMs });
  const verify = async () => {
    checkDirectory(root);
    if (canonicalPath(todoFile) !== todo || canonicalPath(diaryFile) !== diary ||
        hashBytes(await fsImpl.readFile(todo)) !== original.snapshot.revision) {
      throw new TodoError(ErrorCodes.CONFLICT, '待办或文件路径在同步时已变更，请重新预览。');
    }
    await lock.assertOwned();
  };
  let backup;
  let committed = false;
  try {
    await verify();
    if (hashBytes(await fsImpl.readFile(diary)) !== revisionBefore) {
      throw new TodoError(ErrorCodes.CONFLICT, '日记在同步时已变更，请重新预览。');
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const name = `${stamp}-${revisionBefore.slice(0, 8)}-${randomBytes(6).toString('hex')}.md`;
    const file = path.join(root, name);
    await writeExclusive(file, original.bytes, 0o600, fsImpl);
    backup = file;
    if (hashBytes(await fsImpl.readFile(backup)) !== revisionBefore) {
      throw new TodoError(ErrorCodes.IO_ERROR, '日记备份校验失败，已停止写入。');
    }
    await atomicWriteFile(diary, text, { fsImpl, mode: original.mode, expectedRevision: revisionBefore, verify });
    committed = true;
    const revisionAfter = hashBytes(await fsImpl.readFile(diary));
    if (revisionAfter !== hashBytes(text)) {
      throw new TodoError(ErrorCodes.IO_ERROR, '日记写后读回校验不一致，原始备份已保留。', { backup });
    }
    return { ...output, backup, revisionAfter };
  } catch (error) {
    // Never unlink a pre-existing backup on EEXIST or the recovery copy
    // after a successful rename followed by an unsuccessful readback.
    if (backup && !committed && canonicalPath(root) === root) await fsImpl.unlink(backup).catch(() => {});
    if (!committed && error?.code === 'ENOENT') {
      throw new TodoError(ErrorCodes.CONFLICT, '同步期间文件已移动或删除，请重新检查。');
    }
    throw toTodoError(error);
  } finally {
    await lock.release();
  }
}
