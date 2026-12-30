import { bindFromPicker } from '../binding.js';
import { createTodoApi, ROUTE_PREFIX } from './api.js';
import { resolveTodoConfig } from '../config.js';
import { readUserConfig, mergeExplicitConfig } from '../user-config.js';
import { ErrorCodes, TodoError, isTodoError } from '../core/errors.js';
import { runSetupGuiPicker } from '../cli/gui-picker.js';

/** Cordis plugin name. */
export const name = 'dsh-obsidian-todo';
/** DSH 0.3.0-rc.5 host services used by this plugin. */
export const inject = ['webServer'];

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
  let resolved;
  try {
    resolved = resolveTodoConfig(mergeExplicitConfig(readUserConfig(), config), process.env);
  } catch {
    // Invalid settings must not silently redirect a list/repair to an env file.
    console.error('[dsh-obsidian-todo] 绑定配置无效，未启用笔记。请检查配置后重新选择。');
    resolved = resolveTodoConfig({}, {});
  }
  const explicitBundle = mergeExplicitConfig({}, config);

  const setup = async () => {
    if (typeof explicitBundle.notePath === 'string' || typeof explicitBundle.vaultPath === 'string') {
      throw new TodoError(
        ErrorCodes.VALIDATION_ERROR,
        '当前 profile 的 bundle 配置里固定了笔记路径（vaultPath/notePath），在面板里改绑不会生效；请先清空 profile 里的路径覆盖。',
      );
    }
    try {
      const result = await bindFromPicker(runSetupGuiPicker, { profile: explicitBundle });
      if (result.cancelled) return { cancelled: true };
      const { filePath, backupDir, backupRetention, maxBodyBytes } = result.effective;
      return { cancelled: false, filePath, backupDir, backupRetention, maxBodyBytes };
    } catch (error) {
      if (isTodoError(error)) throw error;
      throw new TodoError(ErrorCodes.IO_ERROR, '系统选窗或保存配置失败。请检查本地配置。', {}, error);
    }
  };

  const handler = createTodoApi({
    filePath: resolved.filePath,
    backupDir: resolved.backupDir,
    backupRetention: resolved.backupRetention,
    maxBodyBytes: resolved.maxBodyBytes,
    basePath: ROUTE_PREFIX,
    // Explicit profile policy applies to every binding, including hot switches.
    autoAssignIds: explicitBundle.autoAssignIds === undefined || explicitBundle.autoAssignIds === true,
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
