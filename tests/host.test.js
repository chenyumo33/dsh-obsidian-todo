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
import { cleanupDir, listenLoopback, makeTempDir } from './helpers.js';

async function startApi(t, options) {
  const handler = createTodoApi(options);
  const server = http.createServer(handler);
  await listenLoopback(server);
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
  await listenLoopback(server);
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
  await listenLoopback(server);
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
  await listenLoopback(server);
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

const M1_ID = 'td-20260101-aaaaaa';
const M1_NOTE = `# 夹具\n\n- [ ] 甲 ^${M1_ID}\n  初始详情\n`;

async function m1Api(t, options = {}) {
  const dir = await withTemp(t, 'dsh-todo-m1-');
  const a = path.join(dir, 'A.md');
  const b = path.join(dir, 'B.md');
  await Promise.all([a, b].map((f) => fs.writeFile(f, M1_NOTE)));
  const { call } = await startApi(t, {
    filePath: a,
    now: () => new Date(2026, 0, 15),
    setup: async () => ({ filePath: b }),
    ...options,
  });
  const list = async () => (await call('/list')).json;
  const post = (action, body) => call('/' + action, { method: 'POST', body });
  return { a, b, list, post };
}

function fromSnapshot(snapshot) {
  return { baseRevision: snapshot.revision, bindingId: snapshot.bindingId };
}

test('M1 X1: an old archive button cannot undo a later CLI add even with its new revision', async (t) => {
  const { a, list, post } = await m1Api(t);
  const archived = (await post('delete', { ...fromSnapshot(await list()), id: M1_ID })).json;
  assert.equal(archived.archivedCount, 1);
  await rootExports.addTodoFile(a, { title: '保留这条新增' });
  const before = await fs.readFile(a);
  const latest = await list();
  const stale = await post('undo', { ...fromSnapshot(latest), undoId: archived.undoId });
  assert.equal(stale.status, 409);
  assert.deepEqual(await fs.readFile(a), before);
  assert.equal((await list()).tasks[0].title, '保留这条新增');
  assert.equal((await list()).archivedCount, 1);
});

test('M1 X1: fresh undo succeeds once; an identical second archive has a different receipt', async (t) => {
  const { a, list, post } = await m1Api(t);
  const remove = async () => (await post('delete', { ...fromSnapshot(await list()), id: M1_ID })).json;
  const first = await remove();
  const revert = (s) => post('undo', { ...fromSnapshot(s), undoId: s.undoId });
  assert.equal((await revert(first)).status, 200);
  assert.equal(await fs.readFile(a, 'utf8'), M1_NOTE);
  const second = await remove();
  assert.equal(first.revision, second.revision);
  assert.equal((await revert(first)).status, 409);
  assert.equal(typeof second.undoId, 'string');
  assert.notEqual(first.undoId, second.undoId);
  assert.equal((await post('undo', fromSnapshot(second))).status, 409);
  assert.equal((await list()).archivedCount, 1);
  assert.equal((await revert(second)).status, 200);
  assert.equal(await fs.readFile(a, 'utf8'), M1_NOTE);
});

test('M1 X1: zero retention makes undo unavailable, not a phantom action', async (t) => {
  const { list, post } = await m1Api(t, { backupRetention: 0 });
  const removed = await post('delete', { ...fromSnapshot(await list()), id: M1_ID });
  assert.equal(removed.status, 200);
  assert.equal(removed.json.undoId, null);
  assert.equal((await list()).archivedCount, 1);
});

test('M1 H14: rejected details leave list, subsequent update and undo working', async (t) => {
  const { a, list, post } = await m1Api(t);
  const initial = await list();
  const bad = await post('update', {
    ...fromSnapshot(initial), id: M1_ID, patch: { detail: '一行\n<!-- dsh-todo:archive:start -->' },
  });
  assert.equal(await fs.readFile(a, 'utf8'), M1_NOTE);
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, ErrorCodes.VALIDATION_ERROR);
  assert.equal((await list()).revision, initial.revision);
  const updated = await post('update', { ...fromSnapshot(initial), id: M1_ID, patch: { title: '可继续写' } });
  assert.equal(updated.status, 200);
  const del = (await post('delete', { ...fromSnapshot(updated.json), id: M1_ID })).json;
  const undo = await post('undo', { ...fromSnapshot(del), undoId: del.undoId });
  assert.equal(undo.status, 200);
  assert.equal(undo.json.tasks[0].title, '可继续写');
});

test('M1 X6: equal bytes never authorize stale writes across note bindings', async (t) => {
  const { a, b, list, post } = await m1Api(t);
  const first = await list();
  assert.equal((await post('setup', {})).status, 200);
  const second = await list();
  assert.equal(first.revision, second.revision);
  for (const action of ['toggle', 'create', 'update', 'delete', 'sync', 'undo']) {
    const input = {
      toggle: { id: M1_ID }, create: { title: '属于甲' }, update: { id: M1_ID, patch: { title: '属于甲' } },
      delete: { id: M1_ID }, sync: {}, undo: {},
    }[action];
    const stale = await post(action, { ...fromSnapshot(first), ...input });
    assert.equal(stale.status, 409, action);
    assert.equal(stale.json.error.code, ErrorCodes.CONFLICT);
    assert.equal(stale.json.error.details.reason, 'binding');
  }
  assert.equal((await post('create', { baseRevision: second.revision, title: '旧客户端' })).status, 409);
  assert.notEqual(first.bindingId, second.bindingId);
  assert.equal(typeof second.bindingId, 'string');
  assert.equal(JSON.stringify(second).includes(path.dirname(b)), false);
  assert.equal(await fs.readFile(b, 'utf8'), M1_NOTE);
  assert.equal((await post('create', { ...fromSnapshot(second), title: '写入乙' })).status, 200);
  assert.match(await fs.readFile(b, 'utf8'), /写入乙/);
  assert.equal(await fs.readFile(a, 'utf8'), M1_NOTE);
});

test('M1: cancel keeps the binding; another picker or write cannot race a pending selection', async (t) => {
  let started;
  let release;
  const entered = new Promise((resolve) => { started = resolve; });
  const wait = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  const { a, list, post } = await m1Api(t, {
    setup: async () => {
      if (++calls === 1) {
        started();
        await wait;
      }
      return { cancelled: true };
    },
  });
  const initial = await list();
  const picking = post('setup', {});
  await entered;
  let change;
  let other;
  try {
    change = await post('toggle', { ...fromSnapshot(initial), id: M1_ID });
    other = await post('setup', {});
  } finally {
    release();
    await picking;
  }
  assert.equal(change.status, 409);
  assert.equal(other.status, 409);
  assert.equal(calls, 1);
  assert.equal(await fs.readFile(a, 'utf8'), M1_NOTE);
  assert.equal((await list()).bindingId, initial.bindingId);
  assert.equal((await post('toggle', { ...fromSnapshot(initial), id: M1_ID })).status, 200);
});

test('M1: a half-read POST cannot be redirected by setup, even when the two files match', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-slow-post-');
  const a = path.join(dir, 'a.md');
  const b = path.join(dir, 'b.md');
  await Promise.all([a, b].map((f) => fs.writeFile(f, M1_NOTE)));
  const { call, handler } = await startApi(t, { filePath: a, setup: async () => ({ filePath: b }) });
  const snapshot = (await call('/list')).json;
  let start;
  let resume;
  const reading = new Promise((resolve) => { start = resolve; });
  const paused = new Promise((resolve) => { resume = resolve; });
  const req = {
    method: 'POST', url: ROUTE_PREFIX + '/toggle', headers: { 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() {
      start();
      await paused;
      yield Buffer.from(JSON.stringify({ ...fromSnapshot(snapshot), id: M1_ID }));
    },
  };
  const res = { writeHead(status) { this.status = status; }, end() {} };
  const pending = handler(req, res);
  await reading;
  try {
    const switched = await call('/setup', { method: 'POST', body: {} });
    assert.equal(switched.status, 200);
  } finally {
    resume();
    await pending;
  }
  assert.equal(res.status, 409);
  assert.equal(await fs.readFile(a, 'utf8'), M1_NOTE);
  assert.equal(await fs.readFile(b, 'utf8'), M1_NOTE);
});

test('M1: a cancelled picker does not invalidate a valid archive undo', async (t) => {
  const { a, list, post } = await m1Api(t, { setup: async () => ({ cancelled: true }) });
  const removed = (await post('delete', { ...fromSnapshot(await list()), id: M1_ID })).json;
  assert.equal((await post('setup', {})).json.cancelled, true);
  assert.equal((await list()).bindingId, removed.bindingId);
  assert.equal((await post('undo', { ...fromSnapshot(removed), undoId: removed.undoId })).status, 200);
  assert.equal(await fs.readFile(a, 'utf8'), M1_NOTE);
});

test('M1: navigating A → B → A still rejects old handles, including identical content', async (t) => {
  const dir = await withTemp(t, 'dsh-todo-aba-');
  const a = path.join(dir, 'A.md');
  const b = path.join(dir, 'B.md');
  await Promise.all([a, b].map((f) => fs.writeFile(f, M1_NOTE)));
  const choices = [b, a];
  const { call } = await startApi(t, { filePath: a, setup: async () => ({ filePath: choices.shift() }) });
  const first = (await call('/list')).json;
  for (let i = 0; i < 2; i++) assert.equal((await call('/setup', { method: 'POST', body: {} })).status, 200);
  const now = (await call('/list')).json;
  assert.equal(now.revision, first.revision);
  const stale = await call('/update', { method: 'POST', body: {
    ...fromSnapshot(first), id: M1_ID, patch: { title: '过期待办' },
  } });
  assert.equal(stale.status, 409);
  assert.equal(await fs.readFile(a, 'utf8'), M1_NOTE);
  assert.notEqual(now.bindingId, first.bindingId);
});

test('M1: binding generation is local to the handler and must not survive Host recreation', async (t) => {
  const { a, list } = await m1Api(t);
  const snapshot = await list();
  const { call } = await startApi(t, { filePath: a, setup: async () => ({ cancelled: true }) });
  const response = await call('/delete', { method: 'POST', body: { ...fromSnapshot(snapshot), id: M1_ID } });
  assert.equal(response.status, 409);
  assert.equal(response.json.error.details.reason, 'binding');
  assert.equal(await fs.readFile(a, 'utf8'), M1_NOTE);
});

test('M1: malformed setup requests cannot start a picker or replace the current handle', async (t) => {
  let calls = 0;
  const { call } = await startApi(t, { setup: async () => { calls++; return { cancelled: true }; } });
  const invalid = await call('/setup', { method: 'POST', raw: '{' });
  const plain = await call('/setup', { method: 'POST', raw: '{}', headers: { 'content-type': 'text/plain' } });
  const stale = await call('/setup', { method: 'POST', body: { bindingId: 'obsolete' } });
  assert.deepEqual([invalid.status, plain.status, stale.status], [400, 415, 409]);
  assert.equal(calls, 0);
});

test('M2: a stable, non-path key distinguishes same-name notes without replacing the binding generation', async (t) => {
  const dir = await withTemp(t, 'm2-same-name-');
  const a = path.join(dir, 'a', '清单.md');
  const b = path.join(dir, 'b', '清单.md');
  for (const f of [a, b]) {
    await fs.mkdir(path.dirname(f));
    await fs.writeFile(f, M1_NOTE);
  }
  const queue = [{ cancelled: true }, { filePath: b }, { filePath: a }];
  const { call } = await startApi(t, { filePath: a, setup: async () => queue.shift() });
  const first = (await call('/list')).json;
  const pick = async () => (await call('/setup', { method: 'POST', body: {} })).json;
  const cancelled = await pick();
  const second = await pick();
  const after = (await call('/list')).json;
  assert.equal(after.noteName, first.noteName);
  assert.equal(after.revision, first.revision);
  assert.notEqual(after.noteKey, first.noteKey);
  assert.match(first.noteKey, /^[a-f0-9]{10}$/);
  assert.equal(cancelled.noteKey, first.noteKey);
  assert.equal(cancelled.bindingId, first.bindingId);
  assert.equal(second.noteKey, after.noteKey);
  const back = await pick();
  assert.equal(back.noteKey, first.noteKey);
  assert.notEqual(back.bindingId, first.bindingId);
  const restarted = await startApi(t, { filePath: a });
  const cold = (await restarted.call('/health')).json;
  assert.equal(cold.noteKey, first.noteKey);
  assert.notEqual(cold.bindingId, first.bindingId);
});

test('M2: backup status is GET-only, path-free, content-free and never auto-repairs', async (t) => {
  const dir = await withTemp(t, 'm2-status-');
  const file = path.join(dir, '目标.md');
  const root = path.join(dir, '自定义私有目录');
  const raw = '- [ ] 提醒正文绝不进入备份接口\n';
  await fs.writeFile(file, raw);
  const { call } = await startApi(t, { filePath: file, backupDir: root, autoAssignIds: true, backupRetention: 3 });
  const meta = await call('/backups?file=other.md');
  assert.equal(meta.status, 200);
  assert.equal(meta.json.backups.count, 0);
  assert.equal(meta.json.backups.retention, 3);
  assert.equal(meta.json.backups.storage, 'custom');
  assert.equal(meta.json.backups.status, 'empty');
  assert.equal(meta.json.revision, hashBytes(raw));
  assert.equal(meta.headers.get('cache-control'), 'no-store');
  assert.doesNotMatch(meta.text, /自定义私有目录|提醒正文|m2-status-|backupDirectory|backupPath|filePath|tasks/);
  assert.equal(await fs.readFile(file, 'utf8'), raw);
  await assert.rejects(fs.access(root), { code: 'ENOENT' });
  assert.equal((await call('/backups', { method: 'POST', body: {} })).status, 405);
  const { call: empty } = await startApi(t, { filePath: null });
  assert.equal((await empty('/backups')).status, 503);
  const list = (await call('/list')).json;
  const repaired = (await call('/backups')).json;
  assert.equal(repaired.backups.count, 1);
  assert.equal(repaired.backups.status, 'ready');
  assert.equal(repaired.bindingId, list.bindingId);
  assert.equal(repaired.noteKey, list.noteKey);
  assert.equal(repaired.revision, list.revision);
});

test('M2: switching updates root and retention together; cancellation preserves both', async (t) => {
  const dir = await withTemp(t, 'm2-policy-');
  const a = path.join(dir, 'A.md');
  const b = path.join(dir, 'B.md');
  const root = path.join(dir, '备份池');
  await Promise.all([a, b].map((f) => fs.writeFile(f, M1_NOTE)));
  const picks = [
    { filePath: b, backupDir: root, backupRetention: 0 },
    { cancelled: true }, { filePath: a, backupDir: null, backupRetention: 5 },
  ];
  const { call } = await startApi(t, { filePath: a, backupRetention: 5, setup: async () => picks.shift() });
  const post = async (route, body = {}) => (await call(route, { method: 'POST', body })).json;
  const fromA = (await call('/list')).json;
  const toB = await post('/setup');
  const removed = await post('/delete', { ...fromSnapshot((await call('/list')).json), id: M1_ID });
  assert.equal(removed.undoId, null);
  assert.equal(removed.noteKey, toB.noteKey);
  assert.equal((await post('/setup')).bindingId, toB.bindingId);
  const metaB = (await call('/backups')).json.backups;
  assert.equal(metaB.retention, 0);
  assert.equal(metaB.count, 0);
  assert.equal(metaB.storage, 'custom');
  await post('/setup');
  const now = (await call('/backups')).json;
  assert.equal(now.noteKey, fromA.noteKey);
  assert.equal(now.backups.retention, 5);
  assert.equal(now.backups.storage, 'default');
  assert.equal(await fs.readFile(a, 'utf8'), M1_NOTE);
});

test('M2: failed picker errors never expose local paths; original binding stays operational', async (t) => {
  const dir = await withTemp(t, 'm2-private-path-');
  const filePath = path.join(dir, '安全.md');
  await fs.writeFile(filePath, M1_NOTE);
  const { call } = await startApi(t, {
    filePath,
    setup: async () => { throw new TodoError(ErrorCodes.IO_ERROR, '读取失败：' + filePath, { filePath }); },
  });
  const initial = (await call('/list')).json;
  const error = await call('/setup', { method: 'POST', body: {} });
  assert.equal(error.status, 500);
  assert.doesNotMatch(error.text, /m2-private-path-/);
  assert.equal((await call('/list')).json.bindingId, initial.bindingId);
  assert.equal(await fs.readFile(filePath, 'utf8'), M1_NOTE);
});

test('M2: an I/O failure in the backup directory cannot expose paths or change the note', async (t) => {
  const dir = await withTemp(t, 'm2-hidden-path-');
  const filePath = path.join(dir, '清单.md');
  const root = path.join(dir, '不是目录');
  await fs.writeFile(filePath, M1_NOTE);
  await fs.writeFile(root, '原件');
  const { call } = await startApi(t, { filePath, backupDir: root });
  const list = await call('/list');
  assert.equal(list.status, 200);
  const err = await call('/backups');
  assert.equal(err.status, 500);
  assert.doesNotMatch(err.text, /m2-hidden-path-|不是目录/);
  assert.equal((await call('/list')).json.revision, list.json.revision);
  assert.equal(await fs.readFile(root, 'utf8'), '原件');
});

test('M2: a renamed parent replaced by a junction must not redirect writes to an identical note', async (t) => {
  const dir = await withTemp(t, 'm2-redirect-');
  const one = path.join(dir, 'first');
  const two = path.join(dir, 'second');
  const original = path.join(one, '同名.md');
  const other = path.join(two, '同名.md');
  for (const f of [original, other]) {
    await fs.mkdir(path.dirname(f));
    await fs.writeFile(f, M1_NOTE);
  }
  const { call } = await startApi(t, { filePath: original, setup: async () => ({ filePath: other }) });
  const before = (await call('/list')).json;
  await fs.rename(one, one + '-old');
  await fs.symlink(two, one, process.platform === 'win32' ? 'junction' : 'dir');
  const update = await call('/toggle', { method: 'POST', body: { ...fromSnapshot(before), id: M1_ID } });
  assert.equal(update.status, 409);
  assert.equal(update.json.error.details.reason, 'binding');
  assert.equal(await fs.readFile(other, 'utf8'), M1_NOTE);
  assert.equal((await call('/setup', { method: 'POST', body: {} })).status, 200);
  const now = (await call('/list')).json;
  assert.notEqual(before.noteKey, now.noteKey);
  assert.notEqual(before.bindingId, now.bindingId);
});

test('M2: the status route ignores requests for full history, contents or arbitrary files', async (t) => {
  const { a, post, list } = await m1Api(t);
  await post('update', { ...fromSnapshot(await list()), id: M1_ID, patch: { title: '隐藏标题' } });
  const { call } = await startApi(t, { filePath: a });
  const info = await call('/backups?history=true&file=else.md');
  assert.equal(info.status, 200);
  assert.equal(info.json.backups.count, 1);
  assert.equal(info.json.backups.history, undefined);
  assert.doesNotMatch(info.text, /隐藏标题|备份路径|\.md|td-20260101/);
});

test('M2: a missing or unreadable bound note has a safe identity, not the unbound state', async (t) => {
  const dir = await withTemp(t, 'm2-source-status-');
  const file = path.join(dir, '仍然绑定.md');
  const { call } = await startApi(t, { filePath: file });
  const health = (await call('/health')).json;
  const missing = await call('/list');
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error.details.noteName, '仍然绑定');
  assert.equal(missing.json.error.details.noteKey, health.noteKey);
  assert.equal(missing.json.error.details.bindingId, health.bindingId);
  assert.doesNotMatch(missing.text, /m2-source-status-/);
  await fs.writeFile(file, '格式错误\r\n');
  const invalid = await call('/list');
  assert.equal(invalid.status, 422);
  assert.equal(invalid.json.error.details.noteName, '仍然绑定');
  assert.equal(invalid.json.error.details.noteKey, health.noteKey);
  const { call: empty } = await startApi(t, {});
  const noBinding = await empty('/list');
  assert.equal(noBinding.status, 503);
  assert.equal(noBinding.json.error.details.noteName, undefined);
});

test('M3: a profile can disable all polling repairs and still explicitly request a guarded sync', async (t) => {
  preserveEnv(t);
  const dir = await withTemp(t, 'dot-id-preview-');
  delete process.env.DSH_OBSIDIAN_TODO_FILE;
  process.env.DSH_OBSIDIAN_TODO_CONFIG = path.join(dir, 'isolated.json');
  const notePath = path.join(dir, 'preview.md');
  const text = '- [ ] 只查看\n- [ ] 保留 ^anchor\n';
  await fs.writeFile(notePath, text);
  let route;
  applyHost({
    webServer: { register(value) { route = value; return () => {}; } },
    effect(fn) { fn(); },
  }, { notePath, autoAssignIds: false });
  const server = http.createServer(route.handler);
  await listenLoopback(server);
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });
  const base = `http://127.0.0.1:${server.address().port}${ROUTE_PREFIX}`;
  const original = await (await fetch(base + '/list')).json();
  assert.equal(original.issues.length, 2);
  assert.equal(await fs.readFile(notePath, 'utf8'), text);
  assert.deepEqual(await fs.readdir(dir), ['preview.md']);
  const sync = await fetch(base + '/sync', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(fromSnapshot(original)),
  });
  const after = await sync.json();
  assert.equal(sync.status, 200);
  assert.deepEqual(after.assignments.map((v) => v.line), [1]);
  assert.equal(after.issues[0].protected, true);
  assert.ok((await fs.readFile(notePath, 'utf8')).endsWith('- [ ] 保留 ^anchor\n'));
});
