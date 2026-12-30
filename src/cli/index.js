#!/usr/bin/env node
import * as fsp from 'node:fs/promises';
import path from 'node:path';
import { backupOptions } from '../binding.js';
import { resolveTodoConfig } from '../config.js';
import { readUserConfig } from '../user-config.js';
import { ErrorCodes, TodoError, isTodoError, toTodoError } from '../core/errors.js';
import { addDays, todayLocal } from '../core/dates.js';
import {
  addTodoFile,
  archiveTodoFile,
  backupLocation,
  inspectTodoBackups,
  atomicWriteFile,
  ensureTodoIdsFile,
  initTodoFile,
  listTodosFile,
  toggleTodoFile,
  undoTodoFile,
  updateTodoFile,
  watchTodoFile,
} from '../core/store.js';
import { ensureIdsInText, getTaskInText } from '../core/document.js';
import { getTodayView } from '../core/today.js';
import { renderWikilinkProjection } from '../projections.js';
import { PACKAGE_NAME, VERSION } from '../version.js';

const PRIORITY_LABEL = Object.freeze({ highest: '最高', high: '高', medium: '中', low: '低' });

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
    this.code = 'USAGE_ERROR';
  }
}

const HELP = `dsh-todo ${VERSION} — Obsidian Markdown 个人待办命令行

用法：
  dsh-todo <命令> (--file <待办.md> | --bound) [选项] [--json]
  （也可用环境变量 DSH_OBSIDIAN_TODO_FILE 指定文件）

命令：
  init                 新建独立的待办笔记（不会覆盖已有文件）
  list                 列出活动待办；--today 看今日视图；--all 含归档
  show <id>            查看一条待办的标题、详情、日期和优先级
  add <标题...>        添加待办（--detail/--detail-file、--scheduled、--due、--priority）
  edit <id>            修改字段（--title、--detail、--due none、--priority high 等）
  done <id>            标记完成，并写入完成日期 ✅
  undo <id>            把已完成的任务恢复为未完成（清除 ✅）
  undo [--last]        撤销上一次文件写操作（含移除归档），依赖备份链
  remove <id>          软删除：移入文末归档区；可用 undo 恢复
  backups [--history]  只读核对当前分区及最近备份；--history 按时间倒序逐份校验
  sync                 修复缺失/重复 ID，保留已有自定义 ID；--check 只检查，--dry-run 预览
  project              输出今日待办的 wikilink 日记投影（不写日记）
  watch                轮询监视文件变化；--interval <ms> 调整间隔
  demo                 在空目录生成可直接试用的示例库（默认 ./dsh-todo-demo）

全局选项：
  -f, --file <path>    待办 Markdown 文件（任意路径）
  --bound              显式使用 setup 保存的用户绑定与备份策略（不读取 DSH profile）
  --backup-dir <path>  指定自定义备份根目录，按笔记分区
  --backup-retention N 指定 0–1000 的保留份数，0 表示成功写入后不保留
  --json               机器可读 JSON 输出（错误也会是 JSON）
  --help, -h           显示本帮助
  --version, -v        显示版本

示例：
  dsh-todo backups --bound --history --json
  dsh-todo init --file notes/我的待办.md
  dsh-todo add "写周报" --file notes/我的待办.md --detail "整理本周进展" --due 2026-01-03 --priority high
  dsh-todo list --today --file notes/我的待办.md
  dsh-todo done td-20260101-abc123 --file notes/我的待办.md
  dsh-todo project --file notes/我的待办.md --note 我的待办
`;

/**
 * @param {string[]} argv
 */
function parseGlobal(argv) {
  const global = { json: false, file: null, interval: null, help: false, version: false };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const nextValue = (name) => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new UsageError(`${name} 需要一个值。`);
      i += 1;
      return argv[i];
    };
    if (token === '--json') global.json = true;
    else if (token === '--help' || token === '-h') global.help = true;
    else if (token === '--version' || token === '-v') global.version = true;
    else if (token === '--file' || token === '-f') global.file = nextValue(token);
    else if (token.startsWith('--file=')) global.file = token.slice('--file='.length);
    else if (token === '--bound') global.bound = true;
    else if (token === '--backup-dir') global.backupDir = nextValue(token);
    else if (token.startsWith('--backup-dir=')) global.backupDir = token.slice('--backup-dir='.length);
    else if (token === '--backup-retention') global.backupRetention = nextValue(token);
    else if (token.startsWith('--backup-retention=')) global.backupRetention = token.slice('--backup-retention='.length);
    else if (token === '--interval') global.interval = nextValue(token);
    else if (token.startsWith('--interval=')) global.interval = token.slice('--interval='.length);
    else rest.push(token);
  }
  return { global, rest };
}

/**
 * @param {string[]} tokens
 * @param {{ values?: string[], flags?: string[] }} spec
 */
function parseCommand(tokens, { values = [], flags = [] } = {}) {
  const valueSet = new Set(values);
  const flagSet = new Set(flags);
  const options = {};
  const positionals = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const eq = token.indexOf('=');
    const name = eq === -1 ? token.slice(2) : token.slice(2, eq);
    if (flagSet.has(name)) {
      if (eq !== -1) throw new UsageError(`--${name} 是开关，不接受值。`);
      options[name] = true;
      continue;
    }
    if (!valueSet.has(name)) throw new UsageError(`未知选项：--${name}`);
    if (eq !== -1) {
      options[name] = token.slice(eq + 1);
    } else {
      if (i + 1 >= tokens.length) throw new UsageError(`--${name} 需要一个值。`);
      i += 1;
      options[name] = tokens[i];
    }
  }
  return { options, positionals };
}

/**
 * @param {string[]} args
 * @param {number} min
 * @param {number} max
 * @param {string} usage
 */
function expectPositionals(args, min, max, usage) {
  if (args.length < min || args.length > max) throw new UsageError(usage);
}

/**
 * @param {string | undefined} value
 * @returns {string | null}
 */
function nullable(value) {
  if (value === undefined) return undefined;
  if (value === '' || value === 'none' || value === 'null') return null;
  return value;
}

/**
 * @param {string} text
 * @returns {string}
 */
function normalizeInputFileText(text) {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/**
 * @param {string | undefined} file
 * @returns {string}
 */
function resolveFile(file) {
  const selected = file || process.env.DSH_OBSIDIAN_TODO_FILE;
  if (!selected) {
    throw new UsageError('缺少待办文件：请传 --file <path>，或设置环境变量 DSH_OBSIDIAN_TODO_FILE。');
  }
  return path.resolve(selected);
}

/**
 * @param {string} value
 * @param {number} width
 */
function padCell(value, width) {
  return String(value).padEnd(width, ' ');
}

/**
 * @param {object[]} tasks
 * @param {{ showArchived?: boolean }} [options]
 */
function renderTable(tasks, { showArchived = false } = {}) {
  if (tasks.length === 0) return '（没有待办）';
  const headers = ['状态', '优先级', '计划', '截止', 'ID', '标题'];
  const rows = tasks.map((task) => [
    `${task.completed ? '[x]' : '[ ]'}${task.archived ? '*' : ''}`,
    task.priority ? PRIORITY_LABEL[task.priority] ?? task.priority : '-',
    task.scheduled ?? '-',
    task.due ?? '-',
    task.id ?? '(无ID)',
    task.title || '（无标题）',
  ]);
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map((row) => String(row[index]).length)));
  const lines = [headers.map((cell, i) => padCell(cell, widths[i])).join('  ')];
  for (const row of rows) lines.push(row.map((cell, i) => padCell(cell, widths[i])).join('  '));
  if (showArchived && tasks.some((task) => task.archived)) lines.push('', '注：状态后的 * 表示任务位于归档区。');
  return lines.join('\n');
}

function readDetailOption(options) {
  if (options.detail !== undefined && options['detail-file'] !== undefined) {
    throw new UsageError('--detail 与 --detail-file 不能同时使用。');
  }
  if (options['detail-file'] !== undefined) {
    return fsp.readFile(path.resolve(options['detail-file']), 'utf8').then(normalizeInputFileText);
  }
  return options.detail;
}

function formatJson(body) {
  return `${JSON.stringify(body, null, 2)}\n`;
}

/**
 * @param {string[]} argv
 * @param {{ stdout?: (line: string) => void, stderr?: (line: string) => void }} [io]
 * @returns {Promise<number>}
 */
export async function main(argv, io = {}) {
  const stdout = io.stdout ?? ((text) => process.stdout.write(text));
  const stderr = io.stderr ?? ((text) => process.stderr.write(text));
  let global = { json: false, file: null, interval: null, help: false, version: false };
  let rest = [];
  let wantsJson = false;
  try {
    const parsed = parseGlobal(argv);
    global = parsed.global;
    rest = parsed.rest;
    wantsJson = global.json;
    if (global.version) {
      stdout(`${VERSION}\n`);
      return 0;
    }
    if (global.help || rest.length === 0) {
      stdout(HELP);
      return 0;
    }
    const command = rest[0];
    const tokens = rest.slice(1);
    const jsonOut = (body) => stdout(formatJson(body));
    const textOut = (text) => stdout(text.endsWith('\n') ? text : `${text}\n`);
    if (global.bound && global.file !== null) throw new UsageError('--bound 和 --file 只能二选一。');
    if (global.file !== null && !global.file.trim()) throw new UsageError('--file 不能为空。');
    const optionsForStore = backupOptions(global);
    const needFile = () => {
      // Standalone commands never silently pick up an installed binding.
      if (!global.bound) return resolveFile(global.file);
      const saved = resolveTodoConfig(readUserConfig(), {});
      if (!saved.filePath) throw new UsageError('没有已保存的用户绑定，请先运行 dsh-todo-setup。');
      optionsForStore.backupDir ??= saved.backupDir ?? undefined;
      optionsForStore.backupRetention ??= saved.backupRetention;
      return saved.filePath;
    };

    if (command === 'backups') {
      const { options, positionals } = parseCommand(tokens, { flags: ['history'] });
      expectPositionals(positionals, 0, 0, 'backups 不接受位置参数。');
      const target = needFile();
      const { noteKey, revision, ...backups } = await inspectTodoBackups(target, {
        ...optionsForStore, includeHistory: options.history === true,
      });
      const { directory: backupDirectory } = backupLocation(target, optionsForStore.backupDir);
      if (global.json) {
        jsonOut({ ok: true, file: target, noteKey, revision, backupDirectory, backups });
      } else {
        const labels = {
          empty: '暂无备份', ready: '最新备份与笔记匹配', diverged: '笔记已变化，不可直接撤销', damaged: '最新备份校验失败',
          missing: '源笔记已移走或缺失，未自动重建',
        };
        textOut(`笔记：${target} · ${noteKey}`);
        textOut(`备份分区：${backupDirectory}`);
        textOut(`保留 ${backups.count} / ${backups.retention} 份 · ${labels[backups.status]}`);
        for (const item of backups.history ?? []) {
          const verdict = item.integrity === 'ok' ? `${item.bytes} B · 校验通过` : '校验失败';
          textOut(`${item.at} · ${verdict} · ${item.name}`);
        }
        if (backups.latestAt) textOut(`最近备份：${backups.latestAt}`);
        if (backups.legacyCount) textOut(`旧版未分区备份 ${backups.legacyCount} 份，未认领、未清理。`);
      }
      return 0;
    }

    if (command === 'init') {
      const { positionals } = parseCommand(tokens);
      expectPositionals(positionals, 0, 0, 'init 不接受位置参数。');
      const target = needFile();
      const snapshot = await initTodoFile(target);
      if (global.json) jsonOut({ ok: true, file: target, revision: snapshot.revision, taskCount: snapshot.tasks.length });
      else textOut(`已初始化待办笔记：${target}\n可以运行 dsh-todo add "第一件事" --file "${target}" 添加待办。`);
      return 0;
    }

    if (command === 'list') {
      const { options, positionals } = parseCommand(tokens, {
        values: ['date'],
        flags: ['all', 'today'],
      });
      expectPositionals(positionals, 0, 0, 'list 不接受位置参数。');
      if (options.today && options.all) throw new UsageError('list 的 --today 与 --all 不能同时使用。');
      if (options.date && !options.today) throw new UsageError('--date 只能与 --today 一起使用。');
      const target = needFile();
      const snapshot = await listTodosFile(target);
      if (options.today) {
        const date = options.date ?? todayLocal();
        const view = getTodayView(snapshot.tasks, date);
        if (global.json) {
          jsonOut({
            ok: true,
            file: target,
            revision: snapshot.revision,
            date,
            tasks: view.items,
            counts: view.counts,
            issues: snapshot.issues,
          });
        } else {
          textOut(`今日视图 · ${date} · 共 ${view.counts.total} 条（逾期 ${view.counts.overdue}，今日 ${view.counts.today}）`);
          textOut(renderTable(view.items));
        }
        return 0;
      }
      const allTasks = options.all ? [...snapshot.tasks, ...snapshot.archivedTasks] : snapshot.tasks;
      if (global.json) {
        jsonOut({
          ok: true,
          file: target,
          revision: snapshot.revision,
          mtimeMs: snapshot.mtimeMs,
          size: snapshot.size,
          tasks: snapshot.tasks,
          archivedTasks: snapshot.archivedTasks,
          archivedCount: snapshot.archivedTasks.length,
          issues: snapshot.issues,
          duplicateIds: snapshot.duplicateIds,
          all: Boolean(options.all),
        });
      } else {
        textOut(`待办 · ${snapshot.filePath} · 活动 ${snapshot.tasks.length} 条，归档 ${snapshot.archivedTasks.length} 条 · revision ${snapshot.revision.slice(0, 12)}`);
        textOut(renderTable(allTasks, { showArchived: true }));
        if (snapshot.issues.length > 0) {
          textOut(`提示：有 ${snapshot.issues.length} 个 ID 问题，运行 dsh-todo sync --dry-run --file "${target}" 预览并核对保留项。`);
        }
      }
      return 0;
    }

    if (command === 'show') {
      const { positionals } = parseCommand(tokens);
      expectPositionals(positionals, 1, 1, '用法：dsh-todo show <id> --file <path>');
      const target = needFile();
      const snapshot = await listTodosFile(target);
      const task = getTaskInText(snapshot.text, positionals[0]);
      if (global.json) {
        jsonOut({ ok: true, file: target, revision: snapshot.revision, task: { ...task, line: task.line + 1 } });
      } else {
        const lines = [
          `标题：${task.title || '（无标题）'}`,
          `状态：${task.completed ? '已完成' : '未完成'}${task.archived ? '（归档）' : ''}`,
          `ID：${task.id}`,
          `优先级：${task.priority ? `${PRIORITY_LABEL[task.priority]} ${task.priority}` : '无'}`,
          `计划（⏳）：${task.scheduled ?? '无'}`,
          `截止（📅）：${task.due ?? '无'}`,
          `开始（🛫）：${task.start ?? '无'}`,
          `创建（➕）：${task.created ?? '无'}`,
          `完成（✅）：${task.done ?? '无'}`,
          `取消（❌）：${task.cancelled ?? '无'}`,
          '详情：',
          task.detail ? task.detail.split('\n').map((line) => `  ${line}`).join('\n') : '  （无）',
        ];
        textOut(lines.join('\n'));
      }
      return 0;
    }

    if (command === 'add') {
      const { options, positionals } = parseCommand(tokens, {
        values: ['title', 'detail', 'detail-file', 'scheduled', 'due', 'priority', 'start', 'created'],
        flags: ['completed'],
      });
      if (options.title !== undefined && positionals.length > 0) {
        throw new UsageError('标题可写成位置参数，或用 --title，不要同时给两种。');
      }
      const title = options.title ?? positionals.join(' ');
      if (title.trim() === '') throw new UsageError('用法：dsh-todo add <标题...> [选项]');
      const detail = await readDetailOption(options);
      const input = {
        title,
        ...(detail !== undefined ? { detail } : {}),
        ...(options.scheduled !== undefined ? { scheduled: nullable(options.scheduled) } : {}),
        ...(options.due !== undefined ? { due: nullable(options.due) } : {}),
        ...(options.priority !== undefined ? { priority: nullable(options.priority) } : {}),
        ...(options.start !== undefined ? { start: nullable(options.start) } : {}),
        ...(options.created !== undefined ? { created: nullable(options.created) } : {}),
        ...(options.completed ? { completed: true } : {}),
      };
      const target = needFile();
      const result = await addTodoFile(target, input, optionsForStore);
      if (global.json) {
        jsonOut({
          ok: true,
          changed: result.changed,
          revision: result.revision,
          task: result.task,
          issues: result.issues,
        });
      } else {
        textOut(`已添加 ${result.task.id}：${result.task.title}`);
        if (result.task.due) textOut(`  截止 ${result.task.due}${result.task.scheduled ? `，计划 ${result.task.scheduled}` : ''}`);
      }
      return 0;
    }

    if (command === 'edit') {
      const { options, positionals } = parseCommand(tokens, {
        values: ['title', 'detail', 'detail-file', 'scheduled', 'due', 'priority', 'start', 'created'],
        flags: ['clear-detail'],
      });
      expectPositionals(positionals, 1, 1, '用法：dsh-todo edit <id> [--title ...] [--due ...] ...');
      if (options['clear-detail'] && (options.detail !== undefined || options['detail-file'] !== undefined)) {
        throw new UsageError('--clear-detail 不能与 --detail/--detail-file 同时使用。');
      }
      const patch = {};
      if (options.title !== undefined) patch.title = options.title;
      const detail = await readDetailOption(options);
      if (detail !== undefined) patch.detail = detail;
      if (options['clear-detail']) patch.detail = '';
      for (const field of ['scheduled', 'due', 'start', 'created']) {
        if (options[field] !== undefined) patch[field] = nullable(options[field]);
      }
      if (options.priority !== undefined) patch.priority = nullable(options.priority);
      if (Object.keys(patch).length === 0) throw new UsageError('edit 至少需要一个修改项。');
      const target = needFile();
      const result = await updateTodoFile(target, positionals[0], patch, optionsForStore);
      if (global.json) {
        jsonOut({ ok: true, changed: result.changed, revision: result.revision, task: result.task });
      } else {
        textOut(result.changed ? `已更新 ${result.task.id}` : `没有变化：${result.task.id}`);
      }
      return 0;
    }

    if (command === 'done') {
      const { positionals } = parseCommand(tokens);
      expectPositionals(positionals, 1, 1, '用法：dsh-todo done <id> --file <path>');
      const target = needFile();
      const result = await toggleTodoFile(target, positionals[0], { ...optionsForStore, completed: true });
      if (global.json) {
        jsonOut({ ok: true, changed: result.changed, revision: result.revision, task: result.task });
      } else {
        textOut(result.changed ? `已完成 ${result.task.id}：${result.task.title}${result.task.done ? `（✅ ${result.task.done}）` : ''}` : `已经是完成状态：${result.task.id}`);
      }
      return 0;
    }

    if (command === 'undo') {
      const { options, positionals } = parseCommand(tokens, { flags: ['last'] });
      expectPositionals(positionals, 0, 1, '用法：dsh-todo undo <id>（恢复未完成）或 dsh-todo undo [--last]（撤销上一次写操作）');
      if (options.last && positionals.length > 0) throw new UsageError('undo --last 不接受任务 id。');
      const target = needFile();
      if (positionals.length === 1) {
        const result = await toggleTodoFile(target, positionals[0], { ...optionsForStore, completed: false });
        if (global.json) {
          jsonOut({ ok: true, action: 'reopen', changed: result.changed, revision: result.revision, task: result.task });
        } else {
          textOut(result.changed ? `已恢复为未完成：${result.task.id}：${result.task.title}` : `本来就是未完成：${result.task.id}`);
        }
      } else {
        const result = await undoTodoFile(target, optionsForStore);
        if (global.json) jsonOut({ ok: true, action: 'undo-last', ...result });
        else textOut(`已撤销上一次操作，文件恢复到 revision ${result.revision.slice(0, 12)}。`);
      }
      return 0;
    }

    if (command === 'remove') {
      const { positionals } = parseCommand(tokens);
      expectPositionals(positionals, 1, 1, '用法：dsh-todo remove <id> --file <path>');
      const target = needFile();
      const result = await archiveTodoFile(target, positionals[0], optionsForStore);
      if (global.json) {
        jsonOut({ ok: true, changed: result.changed, revision: result.revision, task: result.task, archivedFromId: result.archivedFromId });
      } else {
        textOut(`已移入归档：${result.task.id}：${result.task.title}`);
        textOut(result.undoId
          ? '可用 dsh-todo undo --last 撤销最近一步，请沿用本次笔记与备份选项。'
          : '保留数为 0，本次归档没有可撤销的备份。');
      }
      return 0;
    }

    if (command === 'sync') {
      const { options, positionals } = parseCommand(tokens, { flags: ['check', 'dry-run'] });
      if (options.check && options['dry-run']) throw new UsageError('--check 与 --dry-run 只能二选一。');
      expectPositionals(positionals, 0, 0, 'sync 不接受位置参数。');
      const target = needFile();
      if (options['dry-run']) {
        const { text, revision, issues } = await listTodosFile(target);
        const { changed, assignments } = ensureIdsInText(text);
        if (global.json) {
          jsonOut({ ok: true, dryRun: true, changed, revision, assignments, issues });
        } else {
          textOut(`预览：将修复 ${assignments.length} 行，不写文件。正式执行时将重新生成 ID。`);
          for (const item of assignments) {
            textOut(`  - 第 ${item.line} 行：${item.oldId ? '重复' : '缺失'}${item.archived ? '（归档）' : ''}`);
          }
          for (const issue of issues.filter((i) => i.protected)) textOut(`  - 第 ${issue.line} 行：${issue.message}`);
        }
        return 0;
      }
      if (options.check) {
        const snapshot = await listTodosFile(target);
        const ok = snapshot.issues.length === 0;
        if (global.json) {
          jsonOut({ ok, check: true, revision: snapshot.revision, issues: snapshot.issues, counts: { active: snapshot.tasks.length, archived: snapshot.archivedTasks.length } });
        } else if (ok) {
          textOut(`ID 检查通过：活动 ${snapshot.tasks.length} 条，归档 ${snapshot.archivedTasks.length} 条，全部有唯一 ID。`);
        } else {
          textOut(`发现 ${snapshot.issues.length} 个 ID 问题：`);
          for (const issue of snapshot.issues) textOut(`  - 第 ${issue.line ?? (issue.lines ?? []).join('/')} 行：${issue.message}`);
          if (snapshot.issues.some((i) => !i.protected)) textOut(`运行 dsh-todo sync --file "${target}" 修复。`);
        }
        return ok ? 0 : 1;
      }
      const result = await ensureTodoIdsFile(target, optionsForStore);
      if (global.json) {
        jsonOut({ ok: true, changed: result.changed, revision: result.revision, assignments: result.assignments, issues: result.issues });
      } else if (result.changed) {
        textOut(`ID 已修复 ${result.assignments.length} 条：`);
        for (const item of result.assignments) {
          textOut(`  - 第 ${item.line} 行：${item.oldId ?? '(无)'} → ${item.newId}${item.archived ? '（归档）' : ''}`);
        }
      } else if (!result.issues.length) {
        textOut('ID 全部有效，无需修复。');
      }
      if (!global.json) {
        for (const issue of result.issues) textOut(`第 ${issue.line} 行：${issue.message}`);
      }
      return 0;
    }

    if (command === 'project') {
      const { options, positionals } = parseCommand(tokens, { values: ['note', 'date'] });
      expectPositionals(positionals, 0, 0, 'project 不接受位置参数。');
      const target = needFile();
      const snapshot = await listTodosFile(target);
      const noteName = options.note ?? path.basename(target).replace(/\.md$/i, '');
      const date = options.date ?? todayLocal();
      const view = getTodayView(snapshot.tasks, date);
      const markdown = renderWikilinkProjection({ noteName, date, source: snapshot.document });
      if (global.json) {
        jsonOut({ ok: true, noteName, date, counts: view.counts, markdown });
      } else {
        textOut(markdown);
      }
      return 0;
    }

    if (command === 'watch') {
      const { positionals } = parseCommand(tokens);
      expectPositionals(positionals, 0, 0, 'watch 不接受位置参数。');
      const target = needFile();
      const intervalMs = global.interval === null ? 750 : Number(global.interval);
      if (!Number.isFinite(intervalMs) || intervalMs < 10) throw new UsageError('--interval 必须是不小于 10 的毫秒数。');
      const snapshot = await listTodosFile(target);
      if (global.json) {
        stdout(`${JSON.stringify({ type: 'watching', file: target, revision: snapshot.revision, intervalMs })}\n`);
      } else {
        textOut(`正在监视 ${target}（每 ${intervalMs} ms 轮询；Ctrl+C 退出）…`);
      }
      await new Promise((resolve) => {
        const watcher = watchTodoFile(target, {
          intervalMs,
          unref: false,
          onChange: (event) => {
            if (global.json) stdout(`${JSON.stringify(event)}\n`);
            else if (event.type === 'removed') textOut('文件已移走或删除。');
            else textOut(`[${new Date().toLocaleTimeString()}] ${event.type === 'created' ? '文件已出现' : '文件已更新'} revision=${String(event.revision).slice(0, 12)}`);
          },
          onError: (error) => {
            if (global.json) stdout(`${JSON.stringify({ type: 'error', error: { code: error.code, message: error.message } })}\n`);
            else stderr(`监视错误：${error.message}\n`);
          },
        });
        const stop = () => {
          watcher.close();
          resolve();
        };
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
      });
      return 0;
    }

    if (command === 'demo') {
      const { options, positionals } = parseCommand(tokens, { values: ['dir'] });
      expectPositionals(positionals, 0, 0, 'demo 不接受位置参数；用 --dir <目录> 指定位置。');
      const directory = path.resolve(options.dir ?? 'dsh-todo-demo');
      let exists = true;
      try {
        await fsp.stat(directory);
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') exists = false;
        else throw error;
      }
      if (exists) throw new TodoError(ErrorCodes.ALREADY_EXISTS, `目录已存在，不会覆盖：${directory}。请换一个空目录（--dir）。`);
      await fsp.mkdir(directory, { recursive: true });
      const notePath = path.join(directory, '待办.md');
      const diaryPath = path.join(directory, '日记-示例.md');
      const now = new Date();
      const today = todayLocal(now);
      await initTodoFile(notePath);
      const demoInputs = [
        {
          title: '交本周实验报告',
          detail: '整理实验数据与波形截图。\n- 附上测试结果\n- 检查图表编号',
          due: addDays(today, -1),
          priority: 'highest',
          scheduled: addDays(today, -1),
        },
        {
          title: '给妈妈打电话',
          detail: '问问家里最近怎么样，周末有没有空视频。',
          due: today,
          priority: 'high',
        },
        {
          title: '整理书桌',
          detail: '把资料按项目归档，清掉不用的草稿纸。',
          scheduled: today,
          priority: 'low',
        },
        {
          title: '读完《深度工作》第三章',
          detail: '记三条可以立刻用在毕设上的做法。',
          due: addDays(today, 3),
          priority: 'medium',
        },
      ];
      let last;
      for (const input of demoInputs) last = await addTodoFile(notePath, input, { now });
      const projection = renderWikilinkProjection({ noteName: '待办', date: today, source: last.tasks });
      const diary = [
        `# ${today} 日记（示例）`,
        '',
        '这是 dsh-todo demo 生成的示例日记。下面是根据待办笔记投影出的今日列表。',
        '它不是第二份待办：要勾选，请点击链接回到 [[待办]] 里的原始任务。',
        '',
        projection,
        '',
      ].join('\n');
      await atomicWriteFile(diaryPath, diary);
      const view = getTodayView(last.tasks, today);
      if (global.json) {
        jsonOut({ ok: true, directory, notePath, diaryPath, revision: last.revision, counts: view.counts });
      } else {
        textOut(`示例库已生成：${directory}`);
        textOut(`  待办笔记：${notePath}`);
        textOut(`  示例日记：${diaryPath}`);
        textOut(`  今日视图：${view.counts.total} 条（逾期 ${view.counts.overdue}，今日 ${view.counts.today}）`);
        textOut('');
        textOut('下一步：');
        textOut(`  dsh-todo list --today --file "${notePath}"`);
        textOut(`  dsh-todo add "新任务" --file "${notePath}" --due ${today} --priority high`);
        textOut('然后把 DSH 插件配置里的 vaultPath / notePath 指到自己的 Obsidian 库。');
      }
      return 0;
    }

    throw new UsageError(`未知命令：${command}。运行 dsh-todo --help 查看帮助。`);
  } catch (error) {
    if (error instanceof UsageError) {
      if (wantsJson) stdout(formatJson({ ok: false, error: { code: 'USAGE_ERROR', message: error.message } }));
      else stderr(`用法错误：${error.message}\n运行 dsh-todo --help 查看用法。\n`);
      return 2;
    }
    const todo = isTodoError(error) ? error : toTodoError(error);
    if (wantsJson) {
      stdout(formatJson({ ok: false, error: { code: todo.code, message: todo.message, details: todo.details } }));
    } else {
      stderr(`错误 [${todo.code}]：${todo.message}\n`);
    }
    return 1;
  }
}

const code = await main(process.argv.slice(2));
if (code !== 0) process.exitCode = code;
