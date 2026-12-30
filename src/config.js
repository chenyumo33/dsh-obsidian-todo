import path from 'node:path';
import os from 'node:os';
import { ErrorCodes, TodoError } from './core/errors.js';
import { canonicalPath, insideDirectory } from './core/paths.js';

export const DEFAULT_NOTE = 'DSH待办.md';

export function isHomePath(value) {
  return value === '~' || value.startsWith('~/') || value.startsWith('~\\');
}

/** Bare ~ and ~/ expand to the home directory; ~会议.md is a literal name. */
export function resolveUserPath(value, cwd) {
  if (isHomePath(value)) return path.resolve(path.join(os.homedir(), value.slice(2)));
  return path.resolve(cwd, value);
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function invalid(message) {
  throw new TodoError(ErrorCodes.VALIDATION_ERROR, message);
}

/** Check both lexical containment and the real, existing parent directories. */
export function vaultNote(vault, relative) {
  const target = path.resolve(vault, relative);
  if (path.isAbsolute(relative) || !insideDirectory(vault, target) ||
      !insideDirectory(canonicalPath(vault), canonicalPath(target))) {
    invalid('相对笔记路径必须指向 Obsidian 库内的笔记。');
  }
  return target;
}

function validateNoteName(target) {
  if (path.extname(target).toLowerCase() !== '.md') {
    invalid('目标路径不是文件或不是 Markdown 笔记，请选择 .md 文件。');
  }
  if (target.split(path.sep).some((part) => /^(\.dsh-todo-backups|note-[a-f0-9]{64})$/i.test(part)) ||
      /^\d{13,}-[a-f0-9]{8}(-[a-f0-9]{64}){2}\.md$/i.test(path.basename(target))) {
    invalid('不能将备份快照作为待办原件绑定，请改选原笔记。');
  }
}

/** Resolve a user binding, an environment fallback or a vault default, in that order. */
export function resolveTodoConfig(config = {}, env = process.env, cwd = process.cwd()) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    invalid('插件配置必须是一个对象。');
  }
  const vaultRaw = nonEmptyString(config.vaultPath);
  const vaultPath = vaultRaw ? resolveUserPath(vaultRaw, cwd) : null;
  const note = nonEmptyString(config.notePath) ?? nonEmptyString(env.DSH_OBSIDIAN_TODO_FILE);
  let filePath = null;
  if (note) {
    filePath = vaultPath && !path.isAbsolute(note) && !isHomePath(note)
      ? vaultNote(vaultPath, note) : resolveUserPath(note, cwd);
  } else if (vaultPath) {
    const name = nonEmptyString(config.defaultNoteName) ?? DEFAULT_NOTE;
    if (isHomePath(name)) invalid('默认笔记必须是库内相对路径。');
    filePath = vaultNote(vaultPath, name);
  }
  if (filePath) {
    validateNoteName(filePath);
    validateNoteName(canonicalPath(filePath));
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
