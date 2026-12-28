import { createTodoApi, ROUTE_PREFIX } from './api.js';
import { resolveTodoConfig } from '../config.js';
import { readUserConfig, mergeExplicitConfig } from '../user-config.js';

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
  let userConfig = {};
  try {
    userConfig = readUserConfig();
  } catch (error) {
    console.error('[dsh-obsidian-todo] 用户配置读取失败，将忽略它：', error instanceof Error ? error.message : String(error));
  }
  const resolved = resolveTodoConfig(mergeExplicitConfig(userConfig, config), process.env);
  const handler = createTodoApi({
    filePath: resolved.filePath,
    backupDir: resolved.backupDir,
    backupRetention: resolved.backupRetention,
    maxBodyBytes: resolved.maxBodyBytes,
    basePath: ROUTE_PREFIX,
    autoAssignIds: true,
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
