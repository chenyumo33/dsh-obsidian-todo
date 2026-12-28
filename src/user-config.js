import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ErrorCodes, TodoError, toTodoError } from './core/errors.js';
import { atomicWriteFile } from './core/store.js';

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

/** Read the optional per-user JSON config. Missing file means "no overrides". */
export function readUserConfig(env = process.env) {
  const file = resolveUserConfigPath(env);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return {};
    throw toTodoError(error);
  }
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, `用户配置文件不是合法 JSON：${file}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, `用户配置文件必须是 JSON 对象：${file}`);
  }
  return parsed;
}

/** Atomically write the per-user JSON config (UTF-8, no BOM). */
export async function writeUserConfig(config, env = process.env) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '用户配置必须是对象。');
  }
  const file = resolveUserConfigPath(env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await atomicWriteFile(file, `${JSON.stringify(config, null, 2)}\n`);
  return file;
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
