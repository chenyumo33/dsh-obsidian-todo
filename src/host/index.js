import fs from 'node:fs';
import path from 'node:path';
import { createTodoApi, ROUTE_PREFIX } from './api.js';
import { resolveTodoConfig } from '../config.js';
import { readUserConfig, mergeExplicitConfig, writeUserConfig } from '../user-config.js';
import { initTodoFile, readTodoFile } from '../core/store.js';
import { ErrorCodes, TodoError, isTodoError } from '../core/errors.js';
import { runSetupGuiPicker } from '../cli/gui-picker.js';

/** Cordis plugin name. */
export const name = 'dsh-obsidian-todo';
/** DSH 0.3.0-rc.5 host services used by this plugin. */
export const inject = ['webServer'];

function statOrNull(target) {
  try {
    return fs.statSync(target);
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * Validate one graphical selection (from setup-gui.ps1), create the default
 * note if requested, and persist the user-level config. Mirrors the CLI rules.
 */
async function applyPickerSelection(picked, prev) {
  const next = { ...prev };
  let target;
  if (typeof picked.file === 'string' && picked.file.trim() !== '') {
    target = path.resolve(picked.file);
    next.notePath = target;
    delete next.vaultPath;
  } else {
    const vaultRaw = typeof picked.vault === 'string' ? picked.vault.trim() : '';
    if (!vaultRaw) throw new TodoError(ErrorCodes.VALIDATION_ERROR, '没有选中 Obsidian 库目录。');
    const vaultAbs = path.resolve(vaultRaw);
    const vaultStat = statOrNull(vaultAbs);
    if (!vaultStat || !vaultStat.isDirectory()) {
      throw new TodoError(ErrorCodes.VALIDATION_ERROR, '选中的 Obsidian 库目录不存在或不是目录。');
    }
    next.vaultPath = vaultAbs;
    if (picked.create === true) {
      next.notePath = typeof next.defaultNoteName === 'string' && next.defaultNoteName.trim() !== ''
        ? next.defaultNoteName.trim()
        : 'DSH待办.md';
    } else {
      const note = typeof picked.note === 'string' ? picked.note.trim() : '';
      if (!note) throw new TodoError(ErrorCodes.VALIDATION_ERROR, '没有选中待办笔记。');
      if (path.isAbsolute(note)) {
        next.notePath = path.resolve(note);
      } else {
        const resolved = path.resolve(vaultAbs, note);
        const rel = path.relative(vaultAbs, resolved);
        if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
          throw new TodoError(ErrorCodes.VALIDATION_ERROR, '选中的笔记不在 Obsidian 库内。');
        }
        next.notePath = rel.split(path.sep).join('/');
      }
    }
    target = path.resolve(vaultAbs, next.notePath);
  }

  const targetStat = statOrNull(target);
  if (targetStat) {
    if (!targetStat.isFile()) throw new TodoError(ErrorCodes.VALIDATION_ERROR, '选中的路径不是文件。');
    await readTodoFile(target);
  } else {
    if (picked.create !== true) throw new TodoError(ErrorCodes.NOT_FOUND, '选中的待办笔记不存在。');
    await initTodoFile(target);
  }
  await writeUserConfig(next);
  const effective = resolveTodoConfig(next, process.env);
  return { filePath: effective.filePath, backupDir: effective.backupDir };
}

/**
 * Cordis host entry. Registers one same-origin prefix route on DSH's own
 * WebServer. `auth: 'required'` keeps the route behind the browser session
 * admission implemented by WebServer + Connection; no token/cookie handling is
 * duplicated here.
 *
 * @param {any} ctx Cordis context
 * @param {object} [config] bundle patch config (vaultPath / notePath / ...)
 */
export function apply(ctx, config = {}) {
  let userConfig = {};
  try {
    userConfig = readUserConfig();
  } catch (error) {
    console.error('[dsh-obsidian-todo] 用户配置读取失败，将忽略它：', error instanceof Error ? error.message : String(error));
  }
  const resolved = resolveTodoConfig(mergeExplicitConfig(userConfig, config), process.env);
  const explicitBundle = mergeExplicitConfig({}, config);

  const setup = async () => {
    if (typeof explicitBundle.notePath === 'string' || typeof explicitBundle.vaultPath === 'string') {
      throw new TodoError(
        ErrorCodes.VALIDATION_ERROR,
        '当前 profile 的 bundle 配置里固定了笔记路径（vaultPath/notePath），在面板里改绑不会生效；请清空 profile 里的覆盖，或在终端用 dsh-todo-setup 改绑。',
      );
    }
    const prev = readUserConfig();
    let picked;
    try {
      picked = await runSetupGuiPicker(typeof prev.vaultPath === 'string' ? prev.vaultPath : undefined);
    } catch (error) {
      console.error('[dsh-obsidian-todo] 图形选择失败：', error);
      throw new TodoError(ErrorCodes.IO_ERROR, `图形选择窗口启动失败：${error instanceof Error ? error.message : String(error)}`);
    }
    if (picked.cancelled) return { cancelled: true };
    try {
      const applied = await applyPickerSelection(picked, prev);
      return { cancelled: false, ...applied };
    } catch (error) {
      if (isTodoError(error)) throw error;
      console.error('[dsh-obsidian-todo] 应用图形选择失败：', error);
      throw new TodoError(ErrorCodes.IO_ERROR, '保存待办绑定失败，请查看 DSH 日志。');
    }
  };

  const handler = createTodoApi({
    filePath: resolved.filePath,
    backupDir: resolved.backupDir,
    backupRetention: resolved.backupRetention,
    maxBodyBytes: resolved.maxBodyBytes,
    basePath: ROUTE_PREFIX,
    autoAssignIds: true,
    setup,
  });
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        auth: 'required',
        handler,
      }),
    'dsh-obsidian-todo: api route',
  );
  if (ctx.logger && typeof ctx.logger.info === 'function') {
    ctx.logger.info(
      `[dsh-obsidian-todo] api ready at ${ROUTE_PREFIX} (${resolved.configured ? 'note configured' : 'note NOT configured'})`,
    );
  }
}

export default { name, inject, apply };
