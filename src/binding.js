import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_NOTE, isHomePath, resolveTodoConfig, resolveUserPath, vaultNote } from './config.js';
import { canonicalPath, insideDirectory } from './core/paths.js';
import { ErrorCodes, TodoError, isTodoError } from './core/errors.js';
import { backupLocation, initTodoFile, readTodoFile } from './core/store.js';
import { mergeExplicitConfig, readConfigState, resolveUserConfigPath, writeUserConfig } from './user-config.js';

function invalid(message) {
  throw new TodoError(ErrorCodes.VALIDATION_ERROR, message);
}

function required(value, flag) {
  if (typeof value !== 'string' || !value.trim()) invalid(`${flag} 不能为空。`);
  return value.trim();
}

function statOrNull(file) {
  return fs.statSync(file, { throwIfNoEntry: false }) ?? null;
}

export function backupOptions({ backupDir, backupRetention }, cwd = process.cwd()) {
  const result = {};
  if (backupDir !== undefined) {
    const dir = resolveUserPath(required(backupDir, '--backup-dir'), cwd);
    const stat = statOrNull(dir);
    if (stat && !stat.isDirectory()) invalid('备份根目录必须是目录，不能是文件。');
    result.backupDir = canonicalPath(dir);
  }
  if (backupRetention !== undefined) {
    if (!/^\d+$/.test(String(backupRetention)) || Number(backupRetention) > 1000) {
      invalid('--backup-retention 必须是 0 到 1000 的整数。');
    }
    result.backupRetention = Number(backupRetention);
  }
  return result;
}

function relativeName(vault, absolute) {
  const rel = path.relative(vault, absolute).split(path.sep).join('/');
  // A literal "~" subdirectory (also reachable as ./~/) is not $HOME.
  return isHomePath(rel) ? './' + rel : rel;
}

function nextConfig(input, previous, cwd) {
  const { vault, file, note, defaultNote, resetBackups } = input;
  if (file !== undefined && vault !== undefined) invalid('--vault 与 --file 只能二选一。');
  if (file !== undefined && note !== undefined) invalid('--file 和 --note 不能同时使用。');
  if (defaultNote !== undefined && vault === undefined) invalid('--default-note 必须与 --vault 搭配使用。');
  const next = { ...previous };
  const policy = backupOptions(input, cwd);
  if (resetBackups) {
    if (Object.keys(policy).length) invalid('--default-backups 不能与自定义备份参数同时使用。');
    delete next.backupDir;
    delete next.backupRetention;
  }
  Object.assign(next, policy);
  if (typeof next.backupDir === 'string' && next.backupDir.trim()) {
    // Capture a previously relative setting at explicit setup, so another
    // process's working directory cannot silently move the undo stack.
    next.backupDir = canonicalPath(resolveUserPath(next.backupDir.trim(), cwd));
  }
  if (vault !== undefined) {
    const resolved = resolveUserPath(required(vault, '--vault'), cwd);
    if (!statOrNull(resolved)?.isDirectory()) invalid('Obsidian 库目录不存在或不是目录。');
    next.vaultPath = resolved;
  }
  if (defaultNote !== undefined) {
    next.defaultNoteName = required(defaultNote, '--default-note');
    resolveTodoConfig({ vaultPath: next.vaultPath, defaultNoteName: next.defaultNoteName }, {}, cwd);
  }
  if (file !== undefined) {
    next.notePath = resolveUserPath(required(file, '--file'), cwd);
    delete next.vaultPath;
  } else if (note !== undefined) {
    const name = required(note, '--note');
    if (path.isAbsolute(name) || (isHomePath(name) && !input.picker)) {
      next.notePath = resolveUserPath(name, cwd);
    } else {
      if (!next.vaultPath) invalid('使用相对 --note 时必须同时提供 --vault，或先绑定库根。');
      next.vaultPath = resolveUserPath(next.vaultPath, cwd);
      const absolute = vaultNote(next.vaultPath, name);
      next.notePath = relativeName(next.vaultPath, absolute);
    }
  } else if (vault !== undefined) {
    // Resolve the default as a vault-local path before saving it explicitly.
    delete next.notePath;
    const resolved = resolveTodoConfig(next, {}, cwd);
    next.notePath = relativeName(next.vaultPath, resolved.filePath);
  }
  return next;
}

async function prepareNote(file, init) {
  const stat = statOrNull(file);
  if (stat && !stat.isFile()) invalid('目标路径不是文件。');
  if (!stat) {
    if (!init) throw new TodoError(ErrorCodes.NOT_FOUND, '目标笔记不存在，请先创建或使用 --init。');
    try {
      await initTodoFile(file);
      return true;
    } catch (error) {
      // An external creator won the race. Validate its actual contents too.
      if (error?.code !== ErrorCodes.ALREADY_EXISTS) throw error;
    }
  }
  try {
    await readTodoFile(file);
  } catch (error) {
    throw new TodoError(
      isTodoError(error) ? error.code : ErrorCodes.IO_ERROR,
      '目标笔记无法读取或格式不受支持，请检查 UTF-8、LF 换行和归档标记。', {}, error,
    );
  }
  return false;
}

/** The same validated plan is used by the CLI, CLI picker and live Host. */
export async function bindNote(input, {
  env = process.env, cwd = process.cwd(), profile = {}, state = readConfigState(env),
} = {}) {
  if (state.file !== resolveUserConfigPath(env)) {
    throw new TodoError(ErrorCodes.CONFLICT, '配置位置已变更，请重新选择笔记。');
  }
  const config = nextConfig(input, state.config, cwd);
  const saved = resolveTodoConfig(config, {}, cwd);
  if (!saved.filePath) invalid('请先指定要绑定的待办笔记。');
  const effective = resolveTodoConfig(mergeExplicitConfig(config, profile), env, cwd);
  if (effective.filePath !== saved.filePath || canonicalPath(state.file) === canonicalPath(saved.filePath)) {
    invalid('绑定目标与实际读写目标不一致，请检查配置。');
  }
  const { file, root, directory, noteKey } = backupLocation(effective.filePath, effective.backupDir);
  if (root) {
    if (root === file || insideDirectory(file, root)) invalid('备份目录与笔记路径冲突。');
    backupOptions({ backupDir: root }, cwd);
  }
  const partition = statOrNull(directory);
  if (partition && (!partition.isDirectory() || canonicalPath(directory) !== directory)) {
    invalid('备份分区不可用，请选择其他备份根目录。');
  }
  let initialized = false;
  const userConfigFile = await writeUserConfig(config, env, {
    expectedRevision: state.revision,
    prepare: async () => {
      const checked = resolveTodoConfig(config, {}, cwd);
      if (canonicalPath(checked.filePath) !== file) invalid('选择期间笔记位置已改变，请重新选择。');
      initialized = await prepareNote(file, input.init === true);
    },
  });
  return {
    userConfigFile, config, initialized, existed: !initialized, noteFile: effective.filePath,
    noteKey, backupDirectory: directory, backupRetention: effective.backupRetention, effective,
  };
}

export async function bindFromPicker(picker, options = {}) {
  const state = readConfigState(options.env);
  const picked = await picker(state.config.vaultPath);
  if (picked?.cancelled) return { cancelled: true };
  if (!picked) invalid('没有选中笔记。');
  // The native confirmation explicitly names DSH待办.md. Never silently
  // substitute an earlier CLI --default-note for the user's confirmation.
  const input = picked.file
    ? { file: picked.file }
    : {
      vault: required(picked.vault, '库目录'),
      note: picked.create ? DEFAULT_NOTE : required(picked.note, '笔记'),
      init: picked.create,
    };
  const result = await bindNote({ ...input, picker: true }, { ...options, state });
  return { ...result, cancelled: false };
}
