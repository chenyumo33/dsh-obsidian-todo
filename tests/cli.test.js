import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addTodoFile, hashBytes, parseDocument, readTodoFile } from '../src/index.js';
import { cleanupDir, makeTempDir, waitFor } from './helpers.js';

const CLI = fileURLToPath(new URL('../src/cli/index.js', import.meta.url));
const CLEAN_ENV = { ...process.env };
delete CLEAN_ENV.DSH_OBSIDIAN_TODO_FILE;

async function withTemp(t, prefix) {
  const dir = await makeTempDir(prefix);
  t.after(async () => cleanupDir(dir));
  return dir;
}

function runCli(args, { env = {}, cwd = process.cwd() } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd,
      env: { ...CLEAN_ENV, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.once('error', reject);
    child.once('close', (code) => {
      resolve({
        code,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      });
    });
  });
}

function parseJson(result) {
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`stdout is not JSON: ${result.stdout}\nstderr: ${result.stderr}\n${error}`);
  }
}

test('CLI: help and version work without a file', async () => {
  const help = await runCli(['--help']);
  assert.equal(help.code, 0);
  const pkg = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(help.stdout.includes('dsh-todo ' + pkg.version));
  assert.match(help.stdout, /--file/);
  assert.match(help.stdout, /undo \[--last\]/);
  const version = await runCli(['--version']);
  assert.equal(version.code, 0);
  assert.equal(version.stdout.trim(), pkg.version);
  const noArgs = await runCli([]);
  assert.equal(noArgs.code, 0);
  assert.match(noArgs.stdout, /用法/);
});

test('CLI: full lifecycle init → add → list/show → edit → done → undo/reopen → remove → undo --last', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-cli-life-');
  const file = path.join(dir, '待办.md');
  const init = await runCli(['init', '--file', file, '--json']);
  assert.equal(init.code, 0, init.stderr);
  assert.equal(parseJson(init).ok, true);
  assert.equal(parseJson(init).taskCount, 0);
  const initAgain = await runCli(['init', '--file', file, '--json']);
  assert.equal(initAgain.code, 1);
  assert.equal(parseJson(initAgain).error.code, 'ALREADY_EXISTS');

  const added = await runCli([
    'add', '写周报', '--file', file,
    '--detail', '整理本周\n第二行',
    '--scheduled', '2026-01-31', '--due', '2026-02-02', '--priority', 'high', '--json',
  ]);
  assert.equal(added.code, 0, added.stderr);
  const addJson = parseJson(added);
  assert.equal(addJson.ok, true);
  const id = addJson.task.id;
  assert.match(id, /^td-\d{8}-[0-9a-z]{6}$/);
  assert.equal(addJson.task.detail, '整理本周\n第二行');
  assert.equal(addJson.task.due, '2026-02-02');

  const humanList = await runCli(['list', '--file', file]);
  assert.equal(humanList.code, 0);
  assert.match(humanList.stdout, /状态\s+优先级\s+计划\s+截止\s+ID\s+标题/);
  assert.match(humanList.stdout, /写周报/);
  assert.match(humanList.stdout, /2026-02-02/);

  const jsonList = await runCli(['list', '--file', file, '--json']);
  assert.equal(jsonList.code, 0);
  const listJson = parseJson(jsonList);
  assert.equal(listJson.tasks.length, 1);
  assert.equal(listJson.tasks[0].id, id);
  assert.equal(listJson.issues.length, 0);
  assert.equal(listJson.revision, hashBytes(await fs.readFile(file)));

  const today = await runCli(['list', '--today', '--date', '2026-02-02', '--file', file, '--json']);
  assert.equal(today.code, 0);
  const todayJson = parseJson(today);
  assert.equal(todayJson.counts.total, 1);
  assert.equal(todayJson.tasks[0].status, 'today');
  assert.equal(todayJson.date, '2026-02-02');

  const shown = await runCli(['show', id, '--file', file, '--json']);
  assert.equal(shown.code, 0);
  const shownJson = parseJson(shown);
  assert.equal(shownJson.task.title, '写周报');
  assert.equal(shownJson.task.detail, '整理本周\n第二行');
  assert.equal(shownJson.task.priority, 'high');
  const shownHuman = await runCli(['show', id, '--file', file]);
  assert.equal(shownHuman.code, 0);
  assert.match(shownHuman.stdout, /标题：写周报/);
  assert.match(shownHuman.stdout, /整理本周/);

  const edited = await runCli([
    'edit', id, '--file', file,
    '--title', '写周报（终稿）', '--due', 'none', '--priority', 'highest', '--clear-detail', '--json',
  ]);
  assert.equal(edited.code, 0, edited.stderr);
  const editJson = parseJson(edited).task;
  assert.equal(editJson.title, '写周报（终稿）');
  assert.equal(editJson.due, null);
  assert.equal(editJson.priority, 'highest');
  assert.equal(editJson.detail, '');
  assert.equal(editJson.scheduled, '2026-01-31');

  const done = await runCli(['done', id, '--file', file, '--json']);
  assert.equal(done.code, 0, done.stderr);
  const doneJson = parseJson(done);
  assert.equal(doneJson.task.completed, true);
  assert.ok(doneJson.task.done);
  const doneAgain = await runCli(['done', id, '--file', file, '--json']);
  assert.equal(doneAgain.code, 0);
  assert.equal(parseJson(doneAgain).changed, false);

  const reopened = await runCli(['undo', id, '--file', file, '--json']);
  assert.equal(reopened.code, 0, reopened.stderr);
  const reopenJson = parseJson(reopened);
  assert.equal(reopenJson.action, 'reopen');
  assert.equal(reopenJson.task.completed, false);
  assert.equal(reopenJson.task.done, null);

  const removed = await runCli(['remove', id, '--file', file, '--json']);
  assert.equal(removed.code, 0, removed.stderr);
  const removeJson = parseJson(removed);
  assert.equal(removeJson.task.archived, true);
  assert.equal(removeJson.archivedFromId, id);
  assert.match(await fs.readFile(file, 'utf8'), /dsh-todo:archive:start/);

  const allHuman = await runCli(['list', '--all', '--file', file]);
  assert.equal(allHuman.code, 0);
  assert.match(allHuman.stdout, /\[x\]\*/);
  assert.match(allHuman.stdout, /写周报（终稿）/);
  const afterRemove = parseJson(await runCli(['list', '--file', file, '--json']));
  assert.equal(afterRemove.tasks.length, 0);
  assert.equal(afterRemove.archivedCount, 1);

  const undoLast = await runCli(['undo', '--last', '--file', file, '--json']);
  assert.equal(undoLast.code, 0, undoLast.stderr);
  const undoJson = parseJson(undoLast);
  assert.equal(undoJson.action, 'undo-last');
  assert.equal(undoJson.changed, true);
  const restored = parseJson(await runCli(['list', '--file', file, '--json']));
  assert.equal(restored.tasks.length, 1);
  assert.equal(restored.tasks[0].id, id);
  assert.equal(restored.tasks[0].title, '写周报（终稿）');
  const lastUndo = await runCli(['undo', '--file', file, '--json']);
  assert.equal(lastUndo.code, 0, lastUndo.stderr);
  assert.equal(parseJson(lastUndo).action, 'undo-last');
  const afterChainUndo = parseJson(await runCli(['list', '--file', file, '--json']));
  assert.equal(afterChainUndo.tasks[0].completed, true);
});

test('CLI: detail file is accepted with CRLF normalized and --title option works', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-cli-detail-');
  const file = path.join(dir, '待办.md');
  const detailFile = path.join(dir, 'detail.txt');
  await fs.writeFile(detailFile, '\uFEFF第一行\r\n第二行\r\n', 'utf8');
  assert.equal((await runCli(['init', '--file', file])).code, 0);
  const added = await runCli(['add', '--title', '带详情文件', '--detail-file', detailFile, '--file', file, '--json']);
  assert.equal(added.code, 0, added.stderr);
  assert.equal(parseJson(added).task.detail, '第一行\n第二行');
  const conflict = await runCli(['add', '标题', '--detail', 'x', '--detail-file', detailFile, '--file', file, '--json']);
  assert.equal(conflict.code, 2);
  assert.equal(parseJson(conflict).error.code, 'USAGE_ERROR');
});

test('CLI: env DSH_OBSIDIAN_TODO_FILE works without --file and --file overrides it', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-cli-env-');
  const envFile = path.join(dir, 'env.md');
  const explicit = path.join(dir, 'explicit.md');
  assert.equal((await runCli(['init'], { env: { DSH_OBSIDIAN_TODO_FILE: envFile } })).code, 0);
  assert.equal((await runCli(['add', '环境变量任务'], { env: { DSH_OBSIDIAN_TODO_FILE: envFile } })).code, 0);
  assert.equal((await readTodoFile(envFile)).tasks[0].title, '环境变量任务');
  assert.equal((await runCli(['init', '--file', explicit])).code, 0);
  const added = await runCli(['add', '显式文件任务', '--file', explicit, '--json'], { env: { DSH_OBSIDIAN_TODO_FILE: envFile } });
  assert.equal(added.code, 0, added.stderr);
  assert.equal((await readTodoFile(explicit)).tasks[0].title, '显式文件任务');
  assert.equal((await readTodoFile(envFile)).tasks.length, 1);
  const missing = await runCli(['list']);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /缺少待办文件/);
});

test('CLI: sync --check reports issues with exit 1, sync repairs them, then check passes', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-cli-sync-');
  const file = path.join(dir, '待办.md');
  await fs.writeFile(file, '- [ ] 无 ID\n- [ ] 重复一 ^td-20260131-aaaaaa\n- [ ] 重复二 ^td-20260131-aaaaaa\n', 'utf8');
  const check = await runCli(['sync', '--check', '--file', file, '--json']);
  assert.equal(check.code, 1);
  const checkJson = parseJson(check);
  assert.equal(checkJson.ok, false);
  assert.equal(checkJson.issues.length, 2);
  const humanCheck = await runCli(['sync', '--check', '--file', file]);
  assert.equal(humanCheck.code, 1);
  assert.match(humanCheck.stdout, /发现 2 个 ID 问题/);
  const fixed = await runCli(['sync', '--file', file, '--json']);
  assert.equal(fixed.code, 0, fixed.stderr);
  const fixedJson = parseJson(fixed);
  assert.equal(fixedJson.changed, true);
  assert.equal(fixedJson.assignments.length, 2);
  assert.equal(fixedJson.issues.length, 0);
  const checkAgain = await runCli(['sync', '--check', '--file', file, '--json']);
  assert.equal(checkAgain.code, 0);
  assert.equal(parseJson(checkAgain).ok, true);
  const doc = parseDocument(await fs.readFile(file, 'utf8'));
  assert.equal(doc.tasks.length, 3);
  assert.equal(new Set(doc.tasks.map((task) => task.id)).size, 3);
});

test('CLI: project prints a marker-wrapped wikilink block and never writes the diary', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-cli-project-');
  const file = path.join(dir, '我的待办.md');
  await runCli(['init', '--file', file]);
  const added = parseJson(await runCli(['add', '截止今天', '--due', '2026-02-02', '--priority', 'high', '--file', file, '--json']));
  const human = await runCli(['project', '--file', file, '--date', '2026-02-02']);
  assert.equal(human.code, 0, human.stderr);
  assert.match(human.stdout, /<!-- dsh-todo:projection:start -->/);
  assert.match(human.stdout, /### 今日待办 · 2026-02-02/);
  assert.ok(human.stdout.includes(`[[我的待办#^${added.task.id}|截止今天]]`));
  assert.equal(human.stdout.includes('- [ ]'), false);
  assert.equal(human.stdout.includes('- [x]'), false);
  const json = await runCli(['project', '--file', file, '--note', '我的待办', '--date', '2026-02-02', '--json']);
  assert.equal(json.code, 0);
  const data = parseJson(json);
  assert.equal(data.counts.total, 1);
  assert.equal(data.markdown, human.stdout.trimEnd());
  const visibleEntries = (await fs.readdir(dir)).filter((name) => !name.startsWith('.'));
  assert.deepEqual(visibleEntries, ['我的待办.md']);
});

test('CLI: demo creates an empty-directory example vault and refuses to overwrite', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-cli-demo-');
  const demoDir = path.join(dir, 'demo');
  const demo = await runCli(['demo', '--dir', demoDir, '--json']);
  assert.equal(demo.code, 0, demo.stderr);
  const data = parseJson(demo);
  assert.equal(data.ok, true);
  assert.equal(data.counts.total, 3);
  assert.equal(data.counts.overdue, 1);
  assert.equal(data.counts.today, 2);
  const note = await readTodoFile(data.notePath);
  assert.equal(note.tasks.length, 4);
  assert.equal(note.issues.length, 0);
  const diary = await fs.readFile(data.diaryPath, 'utf8');
  assert.match(diary, /<!-- dsh-todo:projection:start -->/);
  assert.match(diary, /\[\[待办#\^td-/);
  assert.equal(/^\s*- \[[ xX]\]/m.test(diary), false);
  const again = await runCli(['demo', '--dir', demoDir, '--json']);
  assert.equal(again.code, 1);
  assert.equal(parseJson(again).error.code, 'ALREADY_EXISTS');
  const human = await runCli(['demo', '--dir', path.join(dir, 'demo-human')]);
  assert.equal(human.code, 0);
  assert.match(human.stdout, /示例库已生成/);
});

test('CLI: invalid input, unknown command, missing task and usage errors have stable exit codes', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-cli-errors-');
  const file = path.join(dir, '待办.md');
  await runCli(['init', '--file', file]);
  const badDate = await runCli(['add', '坏日期', '--due', '2026-02-30', '--file', file, '--json']);
  assert.equal(badDate.code, 1);
  assert.equal(parseJson(badDate).error.code, 'VALIDATION_ERROR');
  const humanBadDate = await runCli(['add', '坏日期', '--due', '2026-02-30', '--file', file]);
  assert.equal(humanBadDate.code, 1);
  assert.match(humanBadDate.stderr, /错误 \[VALIDATION_ERROR\]/);
  const noEdit = await runCli(['edit', 'td-20260131-aaaaaa', '--file', file, '--json']);
  assert.equal(noEdit.code, 2);
  assert.equal(parseJson(noEdit).error.code, 'USAGE_ERROR');
  const unknown = await runCli(['frobnicate', '--file', file, '--json']);
  assert.equal(unknown.code, 2);
  assert.equal(parseJson(unknown).error.code, 'USAGE_ERROR');
  const missing = await runCli(['show', 'td-20260131-ffffff', '--file', file, '--json']);
  assert.equal(missing.code, 1);
  assert.equal(parseJson(missing).error.code, 'NOT_FOUND');
  const badOption = await runCli(['list', '--file', file, '--bogus']);
  assert.equal(badOption.code, 2);
  assert.equal(badOption.stdout, '');
  assert.equal((await readTodoFile(file)).tasks.length, 0);
});

test('CLI: watch emits watching and changed JSON lines, then stops on kill', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-cli-watch-');
  const file = path.join(dir, '待办.md');
  await runCli(['init', '--file', file]);
  const child = spawn(process.execPath, [CLI, 'watch', '--file', file, '--json', '--interval', '30'], {
    env: CLEAN_ENV,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const lines = [];
  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let index;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) lines.push(JSON.parse(line));
    }
  });
  const stderr = [];
  child.stderr.on('data', (chunk) => stderr.push(chunk));
  t.after(() => {
    if (child.exitCode === null) child.kill();
  });
  await waitFor(() => lines.some((line) => line.type === 'watching'), { timeout: 4000 });
  const added = await addTodoFile(file, { title: 'watch 任务' });
  await waitFor(() => lines.some((line) => line.type === 'changed' && line.revision === added.revision), { timeout: 4000 });
  const exited = new Promise((resolve) => child.once('close', resolve));
  child.kill();
  await exited;
  assert.equal(lines.some((line) => line.type === 'changed'), true);
  assert.equal(stderr.join(''), '');
});
