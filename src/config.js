import path from 'node:path';
import os from 'node:os';
import { ErrorCodes, TodoError } from './core/errors.js';

/**
 * Expand a leading `~` and resolve a user-supplied path against `cwd`.
 * @param {string} value
 * @param {string} cwd
 * @returns {string}
 */
export function resolveUserPath(value, cwd) {
  let expanded = value;
  if (value === '~') expanded = os.homedir();
  else if (value.startsWith('~/') || value.startsWith('~\\')) expanded = path.join(os.homedir(), value.slice(2));
  return path.resolve(cwd, expanded);
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/**
 * Resolve DSH plugin configuration to one note file. Precedence for the file:
 *   config.notePath > env.DSH_OBSIDIAN_TODO_FILE > vaultPath + DSH待办.md
 * Relative notePath resolves against vaultPath when present, otherwise cwd.
 * No personal path is baked into the package; without configuration the host
 * stays loaded but read/write endpoints answer NOT_CONFIGURED.
 *
 * @param {object} [config]
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [cwd]
 */
export function resolveTodoConfig(config = {}, env = process.env, cwd = process.cwd()) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TodoError(ErrorCodes.VALIDATION_ERROR, '插件配置必须是一个对象。');
  }
  const vaultRaw = nonEmptyString(config.vaultPath);
  const vaultPath = vaultRaw ? resolveUserPath(vaultRaw, cwd) : null;
  const configuredNote = nonEmptyString(config.notePath);
  const envNote = nonEmptyString(env.DSH_OBSIDIAN_TODO_FILE);
  const defaultNoteName = nonEmptyString(config.defaultNoteName) ?? 'DSH待办.md';

  let filePath = null;
  if (configuredNote) {
    filePath = path.isAbsolute(configuredNote) || configuredNote.startsWith('~')
      ? resolveUserPath(configuredNote, cwd)
      : path.resolve(vaultPath ?? cwd, configuredNote);
  } else if (envNote) {
    filePath = path.isAbsolute(envNote) || envNote.startsWith('~')
      ? resolveUserPath(envNote, cwd)
      : path.resolve(vaultPath ?? cwd, envNote);
  } else if (vaultPath) {
    filePath = path.resolve(vaultPath, defaultNoteName);
  }

  const backupDirRaw = nonEmptyString(config.backupDir);
  const rawRetention = config.backupRetention;
  const backupRetention =
    Number.isInteger(rawRetention) && rawRetention >= 0 && rawRetention <= 1000 ? rawRetention : 20;
  const rawBody = config.maxBodyBytes;
  const maxBodyBytes = Number.isInteger(rawBody) && rawBody >= 1024 ? rawBody : 262_144;

  return {
    configured: filePath !== null,
    filePath,
    vaultPath,
    backupDir: backupDirRaw ? resolveUserPath(backupDirRaw, cwd) : null,
    backupRetention,
    maxBodyBytes,
  };
}
