import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createTodoApi, ROUTE_PREFIX } from '../src/host/api.js';
import { inject as hostInject, name as hostName, apply as applyHost } from '../src/host/index.js';
import * as rootExports from '../src/index.js';
import { resolveTodoConfig } from '../src/config.js';
import { writeUserConfig } from '../src/user-config.js';
import { ErrorCodes, TodoError, hashBytes, initTodoFile, readTodoFile } from '../src/index.js';
import { cleanupDir, makeTempDir } from './helpers.js';

async function startApi(t, options) {
  const handler = createTodoApi(options);
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });
  const address = server.address();
  const origin = `http://127.0.0.1:${address.port}`;
  const base = `${origin}/dsh-obsidian-todo`;
  const call = async (action, { method = 'GET', body, headers = {}, raw, absolutePath = null } = {}) => {
    const url = absolutePath ?? `${base}${action}`;
    const hasBody = raw !== undefined || body !== undefined;
    const response = await fetch(url, {
      method,
      headers: hasBody ? { 'content-type': 'application/json', ...headers } : headers,
      body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* keep raw text for assertions */
    }
    return { status: response.status, headers: response.headers, text, json };
  };
  return { handler, server, origin, base, call };
}

async function withTemp(t, prefix) {
  const dir = await makeTempDir(prefix);
  t.after(async () => cleanupDir(dir));
  return dir;
}

/** Run the real host entry against a throwaway WebServer and read /health. */
async function hostHealthWith(bundleConfig) {
  let route;
  applyHost({ webServer: { register(value) { route = value; return () => {}; } }, effect(fn) { fn(); } }, bundleConfig);
  const server = http.createServer(route.handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${ROUTE_PREFIX}/health`);
    return { status: response.status, health: await response.json() };
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

/** Save/restore the two DSH_OBSIDIAN_TODO_* variables tests may touch. */
function preserveEnv(t) {
  const saved = {
    file: process.env.DSH_OBSIDIAN_TODO_FILE,
    config: process.env.DSH_OBSIDIAN_TODO_CONFIG,
  };
  t.after(() => {
    if (saved.file !== undefined) process.env.DSH_OBSIDIAN_TODO_FILE = saved.file;
    else delete process.env.DSH_OBSIDIAN_TODO_FILE;
    if (saved.config !== undefined) process.env.DSH_OBSIDIAN_TODO_CONFIG = saved.config;
    else delete process.env.DSH_OBSIDIAN_TODO_CONFIG;
  });
}

test('resolveTodoConfig: no baked personal paths, precedence and relative resolution', () => {
  const cwd = path.join(os.tmpdir(), 'dsh-todo-cwd');
  const vault = path.join(cwd, 'Vault');
  const empty = resolveTodoConfig({}, {}, cwd);
  assert.equal(empty.configured, false);
  assert.equal(empty.filePath, null);
  assert.equal(empty.backupRetention, 20);
  assert.equal(empty.maxBodyBytes, 262144);

  const onlyVault = resolveTodoConfig({ vaultPath: vault }, {}, cwd);
  assert.equal(onlyVault.filePath, path.join(vault, 'DSH待办.md'));
  assert.equal(onlyVault.configured, true);

  const relative = resolveTodoConfig({ vaultPath: vault, notePath: 'notes/待办.md' }, {}, cwd);
  assert.equal(relative.filePath, path.join(vault, 'notes', '待办.md'));

  const envOnly = resolveTodoConfig({ vaultPath: vault }, { DSH_OBSIDIAN_TODO_FILE: 'env-todo.md' }, cwd);
  assert.equal(envOnly.filePath, path.join(vault, 'env-todo.md'));

  const precedence = resolveTodoConfig(
    { vaultPath: vault, notePath: 'config.md' },
    { DSH_OBSIDIAN_TODO_FILE: 'env.md' },
    cwd,
  );
  assert.equal(precedence.filePath, path.join(vault, 'config.md'));

  const absoluteNote = path.join(cwd, 'elsewhere', 'todo.md');
  const absolute = resolveTodoConfig({ notePath: absoluteNote }, { DSH_OBSIDIAN_TODO_FILE: 'env.md' }, cwd);
  assert.equal(absolute.filePath, absoluteNote);

  const tilde = resolveTodoConfig({}, { DSH_OBSIDIAN_TODO_FILE: '~/notes/todo.md' }, cwd);
  assert.equal(tilde.filePath, path.join(os.homedir(), 'notes', 'todo.md'));

  const extras = resolveTodoConfig(
    { vaultPath: vault, backupDir: 'backups', backupRetention: 5, maxBodyBytes: 4096, defaultNoteName: 'Todo.md' },
    {},
    cwd,
  );
  assert.equal(extras.filePath, path.join(vault, 'Todo.md'));
  assert.equal(extras.backupDir, path.join(cwd, 'backups'));
  assert.equal(extras.backupRetention, 5);
  assert.equal(extras.maxBodyBytes, 4096);
  const invalid = resolveTodoConfig({ backupRetention: -3, maxBodyBytes: 10 }, {}, cwd);
  assert.equal(invalid.backupRetention, 20);
  assert.equal(invalid.maxBodyBytes, 262144);
  assert.throws(() => resolveTodoConfig(null, {}, cwd), (error) => error instanceof TodoError && error.code === ErrorCodes.VALIDATION_ERROR);
});

test('DSH host entry registers one required auth prefix route with WebServer', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-hostreg-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  preserveEnv(t);
  process.env.DSH_OBSIDIAN_TODO_CONFIG = path.join(dir, 'no-user-config.json');
  delete process.env.DSH_OBSIDIAN_TODO_FILE;
  assert.equal(hostName, 'dsh-obsidian-todo');
  assert.deepEqual(hostInject, ['webServer']);
  // The package root is the loader entry named by cordis.patch.yml and must
  // expose the same Cordis plugin surface as ./host.
  assert.equal(rootExports.name, hostName);
  assert.deepEqual(rootExports.inject, hostInject);
  assert.equal(rootExports.apply, applyHost);
  const routes = [];
  const disposers = [];
  let effectCalls = 0;
  const fakeCtx = {
    webServer: {
      register(route) {
        routes.push(route);
        return () => {
          route.disposed = true;
        };
      },
    },
    effect(fn) {
      effectCalls += 1;
      const disposer = fn();
      if (typeof disposer === 'function') disposers.push(disposer);
    },
    logger: { info() {} },
  };
  applyHost(fakeCtx, { notePath: file });
  assert.equal(effectCalls, 1);
  assert.equal(routes.length, 1);
  const route = routes[0];
  assert.equal(route.kind, 'prefix');
  assert.equal(route.path, ROUTE_PREFIX);
  assert.equal(route.auth, 'required');
  assert.equal(typeof route.handler, 'function');
  // The registered handler is the real API: exercise health through it.
  const server = http.createServer(route.handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });
  const port = server.address().port;
  const health = await fetch(`http://127.0.0.1:${port}${ROUTE_PREFIX}/health`).then((response) => response.json());
  assert.equal(health.ok, true);
  assert.equal(health.configured, true);
  assert.equal(health.healthy, true);
  assert.equal(health.noteName, '待办');
  assert.equal('filePath' in health, false);
  assert.equal(routes[0].auth, 'required');
  for (const dispose of disposers) dispose();
  assert.equal(route.disposed, true);
});

test('DSH host entry stays loaded when unconfigured and reports NOT_CONFIGURED', async (t) => {
  const saved = process.env.DSH_OBSIDIAN_TODO_FILE;
  const savedConfig = process.env.DSH_OBSIDIAN_TODO_CONFIG;
  delete process.env.DSH_OBSIDIAN_TODO_FILE;
  process.env.DSH_OBSIDIAN_TODO_CONFIG = path.join(os.tmpdir(), 'dsh-todo-missing-config-for-test.json');
  t.after(() => {
    if (saved !== undefined) process.env.DSH_OBSIDIAN_TODO_FILE = saved;
    else delete process.env.DSH_OBSIDIAN_TODO_FILE;
    if (savedConfig !== undefined) process.env.DSH_OBSIDIAN_TODO_CONFIG = savedConfig;
    else delete process.env.DSH_OBSIDIAN_TODO_CONFIG;
  });
  let route;
  applyHost(
    {
      webServer: { register(value) { route = value; return () => {}; } },
      effect(fn) { fn(); },
    },
    {},
  );
  assert.ok(route);
  const server = http.createServer(route.handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });
  const port = server.address().port;
  const healthRes = await fetch(`http://127.0.0.1:${port}${ROUTE_PREFIX}/health`);
  const health = await healthRes.json();
  assert.equal(healthRes.status, 200);
  assert.equal(health.configured, false);
  const listRes = await fetch(`http://127.0.0.1:${port}${ROUTE_PREFIX}/list`);
  const list = await listRes.json();
  assert.equal(listRes.status, 503);
  assert.equal(list.error.code, ErrorCodes.NOT_CONFIGURED);
  assert.equal('filePath' in list.error, false);
});

test('DSH host config merge: empty bundle placeholders keep the user note; non-empty bundle fields override it', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-hostcfg-');
  const userVault = path.join(dir, 'UserVault');
  await fs.mkdir(userVault, { recursive: true });
  await initTodoFile(path.join(userVault, 'user-note.md'));
  await initTodoFile(path.join(dir, 'bundle-note.md'));
  const cfgFile = path.join(dir, 'obsidian-todo.json');
  await writeUserConfig({ vaultPath: userVault, notePath: 'user-note.md' }, { DSH_OBSIDIAN_TODO_CONFIG: cfgFile });

  preserveEnv(t);
  process.env.DSH_OBSIDIAN_TODO_CONFIG = cfgFile;
  delete process.env.DSH_OBSIDIAN_TODO_FILE;

  // Repository cordis.patch.yml placeholder: empty strings must not erase the user file.
  const placeholder = await hostHealthWith({ vaultPath: '', notePath: '', backupRetention: 20 });
  assert.equal(placeholder.status, 200);
  assert.equal(placeholder.health.noteName, 'user-note');
  // Non-empty bundle fields win over the user-level file.
  assert.equal((await hostHealthWith({ notePath: path.join(dir, 'bundle-note.md') })).health.noteName, 'bundle-note');
  assert.equal((await hostHealthWith({ vaultPath: dir, notePath: 'bundle-note.md' })).health.noteName, 'bundle-note');
  // Only empty/whitespace bundle strings: still the user note.
  assert.equal((await hostHealthWith({ vaultPath: '   ', notePath: '  ', backupRetention: 20 })).health.noteName, 'user-note');
});

test('DSH host config precedence: env fills an unset notePath, beats vault default, loses to notePath and bundle', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-hostenv-');
  const vault = path.join(dir, 'Vault');
  await fs.mkdir(vault, { recursive: true });
  await initTodoFile(path.join(vault, 'DSH待办.md'));
  const envNote = path.join(dir, 'env-note.md');
  await initTodoFile(envNote);
  const bundleNote = path.join(dir, 'bundle-note.md');
  await initTodoFile(bundleNote);
  await initTodoFile(path.join(vault, 'user-note.md'));
  const cfgFile = path.join(dir, 'obsidian-todo.json');

  preserveEnv(t);
  process.env.DSH_OBSIDIAN_TODO_CONFIG = cfgFile;
  delete process.env.DSH_OBSIDIAN_TODO_FILE;
  const withUser = (cfg) => writeUserConfig(cfg, { DSH_OBSIDIAN_TODO_CONFIG: cfgFile });
  const placeholder = { vaultPath: '', notePath: '' };

  // User has vaultPath only: env note overrides the vault default.
  await withUser({ vaultPath: vault });
  process.env.DSH_OBSIDIAN_TODO_FILE = envNote;
  assert.equal((await hostHealthWith(placeholder)).health.noteName, 'env-note');

  // No env: vaultPath + defaultNoteName (DSH待办.md).
  delete process.env.DSH_OBSIDIAN_TODO_FILE;
  assert.equal((await hostHealthWith(placeholder)).health.noteName, 'DSH待办');

  // User notePath wins over env.
  process.env.DSH_OBSIDIAN_TODO_FILE = envNote;
  await withUser({ vaultPath: vault, notePath: 'user-note.md' });
  assert.equal((await hostHealthWith(placeholder)).health.noteName, 'user-note');

  // Non-empty bundle notePath wins over both the user file and env.
  assert.equal((await hostHealthWith({ notePath: bundleNote })).health.noteName, 'bundle-note');

  // Env value beats a bundle vaultPath-only default too.
  await withUser({});
  delete process.env.DSH_OBSIDIAN_TODO_FILE;
  process.env.DSH_OBSIDIAN_TODO_FILE = envNote;
  assert.equal((await hostHealthWith({ vaultPath: vault, notePath: '' })).health.noteName, 'env-note');
});

test('HTTP API: health/list/create/update/toggle/delete/undo round trip with revisions', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-api-');
  const file = path.join(dir, '我的待办.md');
  await initTodoFile(file);
  const { call } = await startApi(t, { filePath: file, backupRetention: 20 });

  const health = await call('/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);
  assert.equal(health.json.configured, true);
  assert.equal(health.json.exists, true);
  assert.equal(health.json.healthy, true);
  assert.equal(health.json.noteName, '我的待办');
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.match(health.headers.get('content-type'), /application\/json/);
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(health.text.includes(dir), false);

  const initial = await call('/list');
  assert.equal(initial.status, 200);
  assert.equal(initial.json.ok, true);
  assert.equal(initial.json.revision, hashBytes(await fs.readFile(file)));
  assert.deepEqual(initial.json.tasks, []);
  assert.deepEqual(initial.json.counts, { total: 0, open: 0, completed: 0 });
  assert.equal(initial.json.noteName, '我的待办');
  assert.equal(initial.text.includes(dir), false);
  let revision = initial.json.revision;

  const created = await call('/create', {
    method: 'POST',
    body: { baseRevision: revision, title: '买牛奶', detail: '低脂的\n- 顺便买面包', scheduled: '2026-01-31', due: '2026-02-01', priority: 'high' },
  });
  assert.equal(created.status, 200);
  assert.equal(created.json.changed, true);
  assert.equal(created.json.task.title, '买牛奶');
  assert.equal(created.json.task.priority, 'high');
  assert.match(created.json.task.id, /^td-\d{8}-[0-9a-z]{6}$/);
  assert.notEqual(created.json.revision, revision);
  assert.equal(created.json.tasks.length, 1);
  const id = created.json.task.id;
  revision = created.json.revision;
  assert.equal(created.json.revision, hashBytes(await fs.readFile(file)));
  assert.match(await fs.readFile(file, 'utf8'), /- \[ \] 买牛奶 ⏫ ⏳ 2026-01-31 📅 2026-02-01/);

  const stale = await call('/create', { method: 'POST', body: { baseRevision: initial.json.revision, title: '旧版本写入' } });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.ok, false);
  assert.equal(stale.json.error.code, ErrorCodes.CONFLICT);
  assert.equal(stale.json.error.details.expected, initial.json.revision);
  assert.equal(stale.json.error.details.actual, revision);
  assert.equal((await readTodoFile(file)).tasks.length, 1);

  const updated = await call('/update', {
    method: 'POST',
    body: { id, baseRevision: revision, patch: { title: '买低脂牛奶', due: null, priority: 'highest' } },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.changed, true);
  assert.equal(updated.json.task.title, '买低脂牛奶');
  assert.equal(updated.json.task.due, null);
  assert.equal(updated.json.task.priority, 'highest');
  assert.equal(updated.json.tasks[0].detail, '低脂的\n- 顺便买面包');
  revision = updated.json.revision;

  const toggled = await call('/toggle', { method: 'POST', body: { id, baseRevision: revision, completed: true } });
  assert.equal(toggled.status, 200);
  assert.equal(toggled.json.task.completed, true);
  assert.ok(toggled.json.task.done);
  revision = toggled.json.revision;
  const toggledAgain = await call('/toggle', { method: 'POST', body: { id, baseRevision: revision } });
  assert.equal(toggledAgain.status, 200);
  assert.equal(toggledAgain.json.task.completed, false);
  assert.equal(toggledAgain.json.task.done, null);
  revision = toggledAgain.json.revision;

  const removed = await call('/delete', { method: 'POST', body: { id, baseRevision: revision } });
  assert.equal(removed.status, 200);
  assert.equal(removed.json.changed, true);
  assert.equal(removed.json.tasks.length, 0);
  assert.equal(removed.json.archivedCount, 1);
  assert.equal(removed.json.task.archived, true);
  assert.match(await fs.readFile(file, 'utf8'), /dsh-todo:archive:start/);
  revision = removed.json.revision;

  const undone = await call('/undo', { method: 'POST', body: { baseRevision: revision } });
  assert.equal(undone.status, 200);
  assert.equal(undone.json.ok, true);
  assert.equal(undone.json.changed, true);
  assert.equal(undone.json.tasks.length, 1);
  assert.equal(undone.json.archivedCount, 0);
  assert.equal(undone.json.tasks[0].id, id);
  revision = undone.json.revision;

  // Repair a task added outside the API without a block id.
  await fs.writeFile(file, `${await fs.readFile(file, 'utf8')}- [ ] 外部添加的无 ID 任务\n`, 'utf8');
  const withIssue = await call('/list');
  assert.equal(withIssue.status, 200);
  assert.equal(withIssue.json.issues.length, 1);
  assert.equal(withIssue.json.issues[0].code, 'missing-id');
  const synced = await call('/sync', { method: 'POST', body: { baseRevision: withIssue.json.revision } });
  assert.equal(synced.status, 200);
  assert.equal(synced.json.changed, true);
  assert.equal(synced.json.assignments.length, 1);
  assert.equal(synced.json.issues.length, 0);
  assert.equal(synced.json.tasks.length, 2);
  assert.equal(new Set(synced.json.tasks.map((task) => task.id)).size, 2);
});

test('HTTP API: missing note, unconfigured service, method and route errors', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-apimissing-');
  const missing = path.join(dir, '不存在.md');
  const { call } = await startApi(t, { filePath: missing });
  const health = await call('/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.configured, true);
  assert.equal(health.json.exists, false);
  assert.equal(health.json.healthy, false);
  const list = await call('/list');
  assert.equal(list.status, 404);
  assert.equal(list.json.error.code, ErrorCodes.NOT_FOUND);
  assert.equal(list.text.includes(dir), false);
  const create = await call('/create', { method: 'POST', body: { baseRevision: 'x', title: '无法写入' } });
  assert.equal(create.status, 404);
  assert.equal(create.json.error.code, ErrorCodes.NOT_FOUND);
  const visibleEntries = (await fs.readdir(dir)).filter((name) => !name.startsWith('.dsh-todo-backups'));
  assert.equal(visibleEntries.length, 0);

  const { call: unconfiguredCall } = await startApi(t, { filePath: null });
  const uHealth = await unconfiguredCall('/health');
  assert.equal(uHealth.status, 200);
  assert.equal(uHealth.json.configured, false);
  for (const action of ['/list', '/create', '/update', '/toggle', '/delete', '/undo', '/sync']) {
    const response = action === '/list'
      ? await unconfiguredCall(action)
      : await unconfiguredCall(action, { method: 'POST', body: { baseRevision: 'x' } });
    assert.equal(response.status, 503, action);
    assert.equal(response.json.error.code, ErrorCodes.NOT_CONFIGURED, action);
  }

  const { call: methodCall, origin } = await startApi(t, { filePath: missing });
  const postHealth = await methodCall('/health', { method: 'POST', body: {} });
  assert.equal(postHealth.status, 405);
  assert.equal(postHealth.headers.get('allow'), 'GET');
  const postList = await methodCall('/list', { method: 'POST', body: {} });
  assert.equal(postList.status, 405);
  assert.equal(postList.headers.get('allow'), 'GET');
  const getCreate = await methodCall('/create');
  assert.equal(getCreate.status, 405);
  assert.equal(getCreate.headers.get('allow'), 'POST');
  const unknown = await methodCall('/nope');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.error.code, ErrorCodes.NOT_FOUND);
  const elsewhere = await methodCall('', { absolutePath: `${origin}/elsewhere` });
  assert.equal(elsewhere.status, 404);
  assert.equal(elsewhere.json.error.code, ErrorCodes.NOT_FOUND);
});

test('HTTP API: request body validation, size limit and no path parameters', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-apibody-');
  const file = path.join(dir, '待办.md');
  await initTodoFile(file);
  const { call } = await startApi(t, { filePath: file, maxBodyBytes: 2048 });
  let base = (await call('/list')).json.revision;

  const wrongType = await call('/create', { method: 'POST', raw: '{"title":"x"}', headers: { 'content-type': 'text/plain' } });
  assert.equal(wrongType.status, 415);
  assert.equal(wrongType.json.error.code, 'UNSUPPORTED_MEDIA_TYPE');

  const badJson = await call('/create', { method: 'POST', raw: '{not json' });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.json.error.code, ErrorCodes.VALIDATION_ERROR);

  const empty = await call('/create', { method: 'POST', raw: '' });
  assert.equal(empty.status, 400);
  assert.equal(empty.json.error.code, ErrorCodes.VALIDATION_ERROR);

  const arrayBody = await call('/create', { method: 'POST', raw: '[]' });
  assert.equal(arrayBody.status, 400);
  assert.equal(arrayBody.json.error.code, ErrorCodes.VALIDATION_ERROR);

  const missingRevision = await call('/create', { method: 'POST', body: { title: '没有 revision' } });
  assert.equal(missingRevision.status, 400);
  assert.equal(missingRevision.json.error.code, ErrorCodes.VALIDATION_ERROR);

  const wrongRevisionType = await call('/create', { method: 'POST', body: { title: 'x', baseRevision: 42 } });
  assert.equal(wrongRevisionType.status, 400);

  const unknownField = await call('/create', { method: 'POST', body: { title: 'x', baseRevision: base, admin: true } });
  assert.equal(unknownField.status, 400);
  assert.equal(unknownField.json.error.code, ErrorCodes.VALIDATION_ERROR);

  const badTitleMetadata = await call('/create', { method: 'POST', body: { title: '任务 📅 2026-02-01', baseRevision: base } });
  assert.equal(badTitleMetadata.status, 400);

  const seeded = await call('/create', { method: 'POST', body: { baseRevision: base, title: '种子任务' } });
  assert.equal(seeded.status, 200);
  assert.equal(seeded.json.tasks.length, 1);
  const seededId = seeded.json.task.id;
  base = seeded.json.revision;

  const invalidUpdatePatch = await call('/update', { method: 'POST', body: { id: seededId, baseRevision: base, patch: [] } });
  assert.equal(invalidUpdatePatch.status, 400);
  const missingPatch = await call('/update', { method: 'POST', body: { id: seededId, baseRevision: base } });
  assert.equal(missingPatch.status, 400);

  const oversized = await call('/create', { method: 'POST', raw: JSON.stringify({ title: 'x', baseRevision: base, detail: 'a'.repeat(3000) }) });
  assert.equal(oversized.status, 413);
  assert.equal(oversized.json.error.code, 'PAYLOAD_TOO_LARGE');

  const notFoundTask = await call('/toggle', { method: 'POST', body: { id: 'td-20260131-ffffff', baseRevision: base, completed: true } });
  assert.equal(notFoundTask.status, 404);
  assert.equal(notFoundTask.json.error.code, ErrorCodes.NOT_FOUND);

  const withQuery = await call('/list?file=/etc/passwd&path=../secret');
  assert.equal(withQuery.status, 200);
  assert.equal(withQuery.json.tasks.length, 1);
  assert.equal((await readTodoFile(file)).tasks.length, 1);
  assert.equal((await fs.readdir(dir)).some((name) => name.includes('passwd')), false);
});

test('HTTP API: no-store JSON error for unsupported encoding and malformed archive', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-apifmt-');
  const file = path.join(dir, '待办.md');
  await fs.writeFile(file, '- [ ] crlf\r\n', 'utf8');
  const { call } = await startApi(t, { filePath: file });
  const list = await call('/list');
  assert.equal(list.status, 422);
  assert.equal(list.json.error.code, ErrorCodes.UNSUPPORTED_LINE_ENDING);
  assert.equal(list.headers.get('cache-control'), 'no-store');
  const health = await call('/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.healthy, false);
  assert.equal(health.json.error.code, ErrorCodes.UNSUPPORTED_LINE_ENDING);
  await fs.writeFile(file, '<!-- dsh-todo:archive:start -->\n', 'utf8');
  const malformed = await call('/list');
  assert.equal(malformed.status, 422);
  assert.equal(malformed.json.error.code, ErrorCodes.MALFORMED_DOCUMENT);
});

test('POST /setup: cancellation is a no-op, a successful pick rebinds the live API, missing setup is rejected', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-setupapi-');
  const first = path.join(dir, 'first.md');
  const second = path.join(dir, 'second.md');
  await fs.writeFile(first, '# 一\n\n- [ ] 第一条 ^td-20260101-aaaaaa\n', 'utf8');
  await fs.writeFile(second, '# 二\n\n- [ ] 第二条 ^td-20260101-bbbbbb\n', 'utf8');

  let next = { cancelled: true };
  const { call } = await startApi(t, { filePath: first, setup: async () => next });

  const before = await call('/list');
  assert.equal(before.json.noteName, 'first');
  assert.equal(before.json.tasks[0].title, '第一条');

  const cancelled = await call('/setup', { method: 'POST', body: {} });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.json.cancelled, true);
  assert.equal(cancelled.json.noteName, 'first');
  assert.equal((await call('/list')).json.tasks[0].title, '第一条');

  next = { cancelled: false, filePath: second, backupDir: null };
  const switched = await call('/setup', { method: 'POST', body: {} });
  assert.equal(switched.status, 200);
  assert.equal(switched.json.cancelled, false);
  assert.equal(switched.json.configured, true);
  assert.equal(switched.json.noteName, 'second');
  const after = await call('/list');
  assert.equal(after.json.noteName, 'second');
  assert.equal(after.json.tasks[0].title, '第二条');

  const wrongMethod = await call('/setup');
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get('allow'), 'POST');

  const plain = await startApi(t, { filePath: first });
  const unsupported = await plain.call('/setup', { method: 'POST', body: {} });
  assert.equal(unsupported.status, 503);
  assert.equal(unsupported.json.error.code, ErrorCodes.NOT_CONFIGURED);
});
