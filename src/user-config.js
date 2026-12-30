import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ErrorCodes, TodoError } from './core/errors.js';
import { acquireLock, atomicWriteFile, hashBytes } from './core/store.js';

/**
 * Per-user (not per-package, not committed) configuration file. Keeping the
 * selected Obsidian note here means re-pack/reinstall/update can replace the
 * bundle without losing the user's path.
 */
export function resolveUserConfigPath(env = process.env) {
  const raw = typeof env?.DSH_OBSIDIAN_TODO_CONFIG === 'string' ? env.DSH_OBSIDIAN_TODO_CONFIG.trim() : '';
  if (!raw) return path.join(os.homedir(), '.dsh', 'obsidian-todo.json');
  if (raw === '~') return os.homedir();
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return path.join(os.homedir(), raw.slice(2));
  return path.resolve(raw);
}

/** Capture the original bytes before the user spends time in a picker. */
export function readConfigState(env = process.env) {
  const file = resolveUserConfigPath(env);
  let bytes;
  try {
    bytes = fs.readFileSync(file);
  } catch (error) {
    if (error?.code === 'ENOENT') return { file, config: {}, revision: null };
    throw new TodoError(ErrorCodes.IO_ERROR, '无法读取待办用户配置。', {}, error);
  }
  let config;
  try {
    config = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '用户配置文件不是合法的 UTF-8 JSON。');
  }
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '用户配置文件必须是 JSON 对象。');
  }
  return { file, config, revision: hashBytes(bytes) };
}

export function readUserConfig(env = process.env) {
  return readConfigState(env).config;
}

/**
 * Serialize the short commit, not the lifetime of the native picker. If the
 * initial snapshot is stale, refuse before creating a note or replacing JSON.
 */
export async function writeUserConfig(config, env = process.env, { expectedRevision, prepare } = {}) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '用户配置必须是对象。');
  }
  const file = resolveUserConfigPath(env);
  const raw = `${JSON.stringify(config, null, 2)}\n`;
  const { release, assertOwned } = await acquireLock(path.dirname(file), { lockName: `.${path.basename(file)}.lock` });
  try {
    if (expectedRevision !== undefined && readConfigState(env).revision !== expectedRevision) {
      throw new TodoError(ErrorCodes.CONFLICT, '选择期间配置已在别处更改，原配置未覆盖。请重新选择。', {
        reason: 'configuration',
      });
    }
    // Stage the new JSON before creating a requested note. If even writing
    // the config temp fails, --init must not have touched the new target.
    await atomicWriteFile(file, raw, {
      expectedRevision,
      mode: 0o600,
      hooks: { beforeRename: prepare },
      verify: assertOwned,
    });
    return file;
  } finally {
    await release().catch(() => {});
  }
}

/**
 * Non-empty values from the bundle patch override the per-user file. This lets
 * DSH administrators pin a path explicitly while normal users keep empty
 * placeholders in the package and configure ~/.dsh/obsidian-todo.json.
 */
export function mergeExplicitConfig(userConfig = {}, bundleConfig = {}) {
  const out = { ...(userConfig && typeof userConfig === 'object' && !Array.isArray(userConfig) ? userConfig : {}) };
  if (bundleConfig && typeof bundleConfig === 'object' && !Array.isArray(bundleConfig)) {
    for (const [key, value] of Object.entries(bundleConfig)) {
      if (value === undefined || value === null) continue;
      if (typeof value === 'string' && value.trim() === '') continue;
      out[key] = value;
    }
  }
  return out;
}
