import fsp from 'node:fs/promises';
import path from 'node:path';
import { ErrorCodes, TodoError, isTodoError, toTodoError } from './core/errors.js';
import { todayLocal } from './core/dates.js';
import { decodeTodoBytes, hashBytes, readTodoFile, atomicWriteFile, defaultBackupDir } from './core/store.js';
import { PROJECTION_START, PROJECTION_END, renderWikilinkProjection, upsertProjectionBlock } from './projections.js';

function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/**
 * Insert a projection block directly below a Markdown heading when the diary
 * has no projection markers yet. Existing markers always go through
 * upsertProjectionBlock (replace-in-place).
 */
export function insertProjectionUnderHeading(diaryText, block, heading = '## 今日待办') {
  const cleanBlock = String(block).replace(/\n+$/u, '');
  const re = new RegExp(`^${escapeRegExp(heading)}[ \\t]*$`, 'mu');
  const m = re.exec(diaryText);
  if (!m) return null;
  const nl = diaryText.indexOf('\n', m.index + m[0].length);
  if (nl < 0) return `${diaryText}\n\n${cleanBlock}\n`;
  return `${diaryText.slice(0, nl + 1)}\n${cleanBlock}\n${diaryText.slice(nl + 1)}`;
}

async function readDiaryText(file) {
  let buf;
  try { buf = await fsp.readFile(file); }
  catch (e) {
    if (e?.code === 'ENOENT') throw new TodoError(ErrorCodes.NOT_FOUND, `日记不存在：${file}`);
    throw toTodoError(e);
  }
  return { buf, text: decodeTodoBytes(buf) };
}

/**
 * Render the master todo list as a diary wikilink projection and optionally
 * write it. Dry-run by default. Only the projection marker region is replaced;
 * everything else in the diary is preserved byte-for-byte. Before each real
 * write a timestamped snapshot is saved under .dsh-todo-backups.
 */
export async function syncDiaryProjection({ todoFile, diaryFile, noteName, date = todayLocal(), heading = '## 今日待办', write = false, fsImpl = fsp }) {
  if (!todoFile || !diaryFile) throw new TodoError(ErrorCodes.VALIDATION_ERROR, '必须指定 todoFile 与 diaryFile。');
  const todoAbs = path.resolve(todoFile);
  const diaryAbs = path.resolve(diaryFile);
  if (todoAbs.toLowerCase() === diaryAbs.toLowerCase()) throw new TodoError(ErrorCodes.VALIDATION_ERROR, '待办文件与日记文件不能是同一个路径。');
  const target = noteName || path.basename(todoAbs).replace(/\.md$/i, '');
  const snapshot = await readTodoFile(todoAbs, { fsImpl });
  const block = renderWikilinkProjection({ noteName: target, date, source: snapshot.tasks });
  const original = await readDiaryText(diaryAbs);
  let next;
  let result;
  let mode;
  const hasStart = original.text.split(/\r?\n/u).some((line) => line.trim() === PROJECTION_START);
  const hasEnd = original.text.split(/\r?\n/u).some((line) => line.trim() === PROJECTION_END);
  if (!hasStart && !hasEnd && heading) {
    next = insertProjectionUnderHeading(original.text, block, heading);
    if (next === null) {
      result = upsertProjectionBlock(original.text, block);
      next = result.text;
      mode = result.mode;
    } else {
      // Re-run through the same validator so malformed marker content still throws.
      result = upsertProjectionBlock(next, block);
      next = result.text;
      mode = next !== original.text ? 'inserted-under-heading' : 'unchanged';
    }
  } else {
    result = upsertProjectionBlock(original.text, block);
    next = result.text;
    mode = result.mode;
  }
  const changed = next !== original.text;
  const output = { ok: true, dryRun: !write, todo: todoAbs, diary: diaryAbs, noteName: target, date, changed, mode, block, backup: null, bytesBefore: original.buf.length, bytesAfter: Buffer.byteLength(next, 'utf8'), revisionBefore: hashBytes(original.buf) };
  if (!write || !changed) return output;
  // Compare-and-swap guard: refuse if any other writer changed the diary since read.
  const again = await readDiaryText(diaryAbs);
  if (hashBytes(again.buf) !== hashBytes(original.buf)) throw new TodoError(ErrorCodes.CONFLICT, '日记在同步期间被其他程序修改，已拒绝覆盖；请重试。');
  const backupRoot = defaultBackupDir(diaryAbs);
  await fsImpl.mkdir(backupRoot, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(backupRoot, `${stamp}-${hashBytes(original.buf).slice(0, 8)}.md`);
  await fsImpl.writeFile(backup, original.buf, { flag: 'wx' });
  await atomicWriteFile(diaryAbs, next, { fsImpl });
  const verify = await readDiaryText(diaryAbs);
  if (verify.text !== next) throw new TodoError(ErrorCodes.IO_ERROR, '日记写后读回校验不一致。');
  return { ...output, backup, mode: mode === 'unchanged' ? 'unchanged' : (mode === 'inserted-under-heading' ? 'inserted-under-heading' : mode), dryRun: false, revisionAfter: hashBytes(verify.buf) };
}
