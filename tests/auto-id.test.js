import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createTodoApi, ROUTE_PREFIX } from '../src/host/api.js';
import { cleanupDir, listenLoopback, makeTempDir } from './helpers.js';

const NOTE = '# 我的待办\n\n- [ ] 在 Obsidian 手写的新任务 📅 2026-12-28\n  手写详情\n\n- [ ] 第二条手写任务\n';

async function start(t, autoAssignIds) {
  const dir = await makeTempDir('dsh-todo-autoid-');
  t.after(() => cleanupDir(dir));
  const file = path.join(dir, '待办事项.md');
  await fs.writeFile(file, NOTE, 'utf8');
  const server = http.createServer(createTodoApi({ filePath: file, autoAssignIds }));
  await listenLoopback(server);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}${ROUTE_PREFIX}`;
  return { file, getList: async () => { const r = await fetch(base + '/list'); return r.json(); } };
}

test('autoAssignIds: Obsidian-style tasks without block ids are repaired on first poll', async (t) => {
  const { file, getList } = await start(t, true);
  const data = await getList();
  assert.equal(data.ok, true);
  assert.equal(data.tasks.length, 2);
  assert.deepEqual(data.issues, []);
  assert.deepEqual(data.duplicateIds, []);
  assert.match(data.tasks[0].id, /^td-\d{8}-[a-z0-9]{6}$/);
  assert.match(data.tasks[1].id, /^td-\d{8}-[a-z0-9]{6}$/);
  assert.notEqual(data.tasks[0].id, data.tasks[1].id);
  assert.equal(data.tasks[0].title, '在 Obsidian 手写的新任务');
  assert.equal(data.tasks[0].due, '2026-12-28');
  const onDisk = await fs.readFile(file, 'utf8');
  assert.ok(onDisk.includes('手写详情'));
  assert.ok(onDisk.includes('^' + data.tasks[0].id));
  assert.ok(onDisk.includes('^' + data.tasks[1].id));
  const again = await getList();
  assert.equal(again.revision, data.revision, 'second poll must not rewrite anything');
  assert.deepEqual(again.tasks.map((x) => x.id), data.tasks.map((x) => x.id));
});

test('autoAssignIds defaults off for embedded/test callers; explicit true catches duplicate ids too', async (t) => {
  const legacy = await start(t, false);
  const raw = await legacy.getList();
  assert.equal(raw.issues.filter((x) => x.code === 'missing-id').length, 2);
  assert.equal((await fs.readFile(legacy.file, 'utf8')).includes('^td-'), false);

  const dir = await makeTempDir('dsh-todo-autodup-');
  t.after(() => cleanupDir(dir));
  const file = path.join(dir, 'dup.md');
  await fs.writeFile(file, '# 待办\n\n- [ ] 第一条 ^td-20261228-aaaaaa\n\n- [ ] 第二条 ^td-20261228-aaaaaa\n', 'utf8');
  const server = http.createServer(createTodoApi({ filePath: file, autoAssignIds: true }));
  await listenLoopback(server);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const r = await fetch(`http://127.0.0.1:${server.address().port}${ROUTE_PREFIX}/list`);
  const data = await r.json();
  assert.deepEqual(data.issues, []);
  assert.equal(data.tasks[0].id, 'td-20261228-aaaaaa', 'first occurrence keeps id');
  assert.notEqual(data.tasks[1].id, data.tasks[0].id, 'later duplicate gets fresh id');
});

test('M3: polling a protected note is read-only even with autoAssignIds enabled', async (t) => {
  const { file, getList } = await start(t, true);
  const text = ['- [ ] 保留 ^original-1', '~~~', '- [ ] 示例', '~~~'].join('\n');
  await fs.writeFile(file, text);
  const dir = path.dirname(file);
  const before = await fs.readdir(dir);
  for (let i = 0; i < 2; i++) {
    const data = await getList();
    assert.equal(data.tasks.length, 1);
    assert.equal(data.issues[0].protected, true);
    assert.equal(await fs.readFile(file, 'utf8'), text);
    assert.deepEqual(await fs.readdir(dir), before, 'even a redundant lock would create a directory');
  }
});
