import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { setImmediate } from 'node:timers/promises';
import { addTodoFile, readTodoFile } from '../src/index.js';
import { createTodoApi } from '../src/host/api.js';
import { cleanupDir, listenLoopback, makeTempDir, waitFor } from './helpers.js';

const bundle = await fs.readFile(new URL('../lib/client.js', import.meta.url), 'utf8');
const original = '- [ ] 原标题 ^td-20260101-aaaaaa\n  原详情\n';

// Event-level checks against the actual compiled panel and HTTP store, without
// shipping a DOM runner. Only mount effects, state slots and JSX are simulated.
async function panel(t, options = {}) {
  const dir = await makeTempDir('dsh-m1-panel-');
  const file = path.join(dir, 'A.md');
  const other = options.sameName ? path.join(dir, '第二个库', 'A.md') : path.join(dir, 'B.md');
  if (options.sameName) await fs.mkdir(path.dirname(other));
  await Promise.all([file, other].map((name) => fs.writeFile(name, original)));
  const { loseSetup, failAfterSetup, failList, breakResponse, sameName: _sameName, ...apiOptions } = options;
  const server = http.createServer(createTodoApi({
    filePath: file, autoAssignIds: true, setup: async () => ({ filePath: other }), ...apiOptions,
  }));
  await listenLoopback(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  const calls = [];
  let pending = 0;
  let delay = null;
  async function request(url, args) {
    pending++;
    try {
      if (failList && url.endsWith('/list')) throw new TypeError('Failed to fetch private-fixture-path');
      if (failAfterSetup && url.endsWith('/list') && calls.at(-1)?.action === 'setup') {
        calls.push({ action: 'list', status: 503 });
        return { ok: false, status: 503, json: async () => ({ error: { code: 'IO_ERROR', message: '暂时无法加载' } }) };
      }
      const reply = await fetch(base + url, args);
      const json = await reply.json();
      if (breakResponse && url.endsWith('/list')) breakResponse(json);
      calls.push({ action: url.split('/').at(-1), body: args.body && JSON.parse(args.body), status: reply.status });
      if (loseSetup && url.endsWith('/setup')) throw new Error('response lost after commit');
      if (delay && url.endsWith(delay.action)) {
        const hold = delay;
        delay = null;
        hold.loaded();
        await hold.wait;
      }
      return { ok: reply.ok, status: reply.status, json: async () => json };
    } finally {
      pending--;
    }
  }
  const cells = [];
  let cursor = 0;
  const effects = [];
  let mounted = false;
  let tick;
  let component;
  const react = {
    useState(value) {
      const i = cursor++;
      if (!mounted) cells[i] = typeof value === 'function' ? value() : value;
      return [cells[i], (v) => { cells[i] = typeof v === 'function' ? v(cells[i]) : v; }];
    },
    useRef(value) { return cells[cursor++] ??= { current: value }; },
    useCallback(fn) { return fn; },
    useEffect(fn) { if (!mounted) effects.push(fn); },
  };
  const element = (type, props) => ({ type, props });
  const jsx = { jsx: element, jsxs: element, Fragment: Symbol('Fragment') };
  const noop = () => {};
  const window = {
    setInterval(fn) { tick = fn; return 1; },
    clearInterval: noop, addEventListener: noop, removeEventListener: noop,
    __ModuleLoader__: {
      load(entry) {
        const plugin = entry.factory((name) => name === 'react' ? react : jsx);
        plugin.apply({
          effect: (fn) => fn(),
          sidebarRightTabs: { register: noop },
          slots: {
            inject: (_, fn) => fn(),
            register(meta, fn) { if (meta.name === 'sidebar.right.pane.tab') component = fn; },
          },
        });
      },
    },
  };
  const document = {
    visibilityState: 'visible', getElementById: () => ({}),
    addEventListener: noop, removeEventListener: noop,
  };
  vm.runInNewContext(bundle, { window, document, fetch: request, AbortController, DOMException });
  function render() {
    cursor = 0;
    const all = [];
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.props) return;
      if (typeof node.type === 'function') return visit(node.type(node.props));
      all.push(node);
      visit(node.props.children);
    }
    visit(component());
    return all;
  }
  render();
  mounted = true;
  const dispose = effects.map((fn) => fn());
  t.after(async () => {
    for (const fn of dispose) fn?.();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await cleanupDir(dir);
  });
  async function settle() {
    await setImmediate();
    await waitFor(() => pending === 0, { timeout: 5000, interval: 5 });
    await setImmediate();
  }
  const holdList = (action = '/list') => {
    let loaded;
    let release;
    const ready = new Promise((resolve) => { loaded = resolve; });
    const wait = new Promise((resolve) => { release = resolve; });
    delay = { loaded, wait, action };
    return { ready, release };
  };
  const find = (match) => render().find(({ type, props }) => match(type, props))?.props;
  const byClass = (name) => find((_, p) => p.className?.split(' ').includes(name));
  const button = (name) => find((tag, p) => tag === 'button' && (p.children === name || p['aria-label'] === name));
  const title = () => find((tag, p) => tag === 'input' && p.maxLength === 500 && !p['aria-label']);
  const click = (p) => {
    assert.ok(p, 'expected a rendered control');
    assert.ok(!p.disabled, 'expected an enabled control');
    p.onClick();
  };
  const edit = (value) => {
    click(byClass('dot-row-main'));
    title().onChange({ target: { value } });
  };
  const save = async () => { click(button('保存')); await settle(); };
  const read = () => readTodoFile(file);
  await settle();
  const noteName = () => find((type) => type === 'strong')?.children;
  const switchElsewhere = () => request('/dsh-obsidian-todo/setup', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  return { render, switchElsewhere, noteName, file, other, edit, save, click, read, button, byClass, title, holdList, settle, calls, tick };
}

test('M1 X1: archive undo expires on a poll after another writer adds a task', async (t) => {
  const ui = await panel(t);
  ui.click(ui.byClass('dot-row-delete'));
  ui.click(ui.button('确认移除'));
  await ui.settle();
  const old = ui.button('撤销');
  assert.ok(old && !old.disabled);
  await addTodoFile(ui.file, { title: '不能误删的新增' });
  const before = await ui.read();
  ui.tick();
  await ui.settle();
  const stale = ui.button('撤销');
  if (stale && !stale.disabled) {
    ui.click(stale);
    await ui.settle();
  }
  assert.equal((await ui.read()).revision, before.revision);
  assert.ok(!stale || stale.disabled);
  assert.equal((await ui.read()).archivedTasks.length, 1);
});

test('M1 X1: immediate undo still restores the archived task', async (t) => {
  const ui = await panel(t);
  ui.click(ui.byClass('dot-row-delete'));
  ui.click(ui.button('确认移除'));
  await ui.settle();
  ui.click(ui.button('撤销'));
  await ui.settle();
  assert.equal((await ui.read()).text, original);
  assert.equal(ui.calls.at(-1).action, 'undo');
  assert.ok(ui.calls.at(-1).body.undoId);
});

test('M1 X2: an in-flight list must not replace the edit base or authorize stale fields', async (t) => {
  const ui = await panel(t);
  await fs.writeFile(ui.file, original.replace('原详情', '外部详情'));
  const hold = ui.holdList();
  ui.tick();
  await hold.ready;
  try {
    ui.edit('只改标题');
  } finally {
    hold.release();
  }
  await ui.settle();
  await ui.save();
  assert.equal(ui.calls.find((c) => c.action === 'update').status, 409);
  assert.equal((await ui.read()).tasks[0].detail, '外部详情');
  assert.equal(ui.title().value, '只改标题');
});

test('M1 X3: retry sends only local changes and preserves remote details', async (t) => {
  const ui = await panel(t);
  ui.edit('只改标题');
  await fs.writeFile(ui.file, original.replace('原详情', '外部详情'));
  await ui.save();
  assert.equal(ui.title().value, '只改标题');
  assert.equal(ui.byClass('dot-textarea').value, '外部详情');
  await ui.save();
  assert.equal((await ui.read()).tasks[0].detail, '外部详情');
  assert.equal((await ui.read()).tasks[0].title, '只改标题');
  const changes = ui.calls.filter((c) => c.action === 'update');
  assert.deepEqual(changes.map((c) => c.status), [409, 200]);
  for (const change of changes) assert.deepEqual(change.body.patch, { title: '只改标题' });
});

for (const choice of ['采用笔记值', '保留我的修改']) {
  test(`M1 X3: same-field conflict requires an explicit choice: ${choice}`, async (t) => {
    const ui = await panel(t);
    ui.edit('我的标题');
    await fs.writeFile(ui.file, original.replace('原标题', '外部标题'));
    await ui.save();
    assert.equal(ui.button('保存').disabled, true);
    assert.equal((await ui.read()).tasks[0].title, '外部标题');
    ui.click(ui.button(choice));
    await ui.save();
    assert.equal((await ui.read()).tasks[0].title, choice === '采用笔记值' ? '外部标题' : '我的标题');
  });
}

test('M1 X4: invalid save keeps the draft, file and undo history intact', async (t) => {
  const ui = await panel(t);
  ui.edit('我的标题');
  ui.byClass('dot-textarea').onChange({ target: { value: '<!-- dsh-todo:archive:start -->' } });
  await ui.save();
  assert.equal(await fs.readFile(ui.file, 'utf8'), original);
  assert.equal(ui.title().value, '我的标题');
  ui.byClass('dot-textarea').onChange({ target: { value: '正确详情' } });
  await ui.save();
  assert.equal((await ui.read()).tasks[0].detail, '正确详情');
});

test('M1 X5: completing the expanded row cannot leave the next poll permanently suspended', async (t) => {
  const ui = await panel(t);
  ui.click(ui.byClass('dot-row-main'));
  ui.click(ui.byClass('dot-check'));
  await ui.settle();
  await addTodoFile(ui.file, { title: '刚刚出现' });
  ui.tick();
  await ui.settle();
  assert.equal(ui.byClass('dot-title')?.children, '刚刚出现');
});

test('M1 X6: when a late list for A arrives, the panel stays bound to B', async (t) => {
  const ui = await panel(t);
  const hold = ui.holdList();
  ui.tick();
  await hold.ready;
  try {
    ui.click(ui.button('更换笔记…'));
    await waitFor(() => ui.calls.filter((c) => c.action === 'list').length >= 3);
    await setImmediate();
  } finally {
    hold.release();
  }
  await ui.settle();
  assert.equal(ui.noteName(), 'B');
  ui.edit('写到选中的乙');
  await ui.save();
  assert.equal((await readTodoFile(ui.other)).tasks[0].title, '写到选中的乙');
  assert.equal((await ui.read()).text, original);
  assert.ok(ui.calls.at(-1).body.bindingId);
});

test('M1 X1: automatic ID repair between archive and undo expires the original action', async (t) => {
  const ui = await panel(t);
  ui.click(ui.byClass('dot-row-delete'));
  ui.click(ui.button('确认移除'));
  await ui.settle();
  await fs.appendFile(ui.file, '\n- [ ] 外部手写任务\n');
  ui.tick();
  await ui.settle();
  const current = await ui.read();
  assert.ok(current.tasks[0].id);
  assert.ok(!ui.button('撤销') || ui.button('撤销').disabled);
  assert.equal(current.archivedTasks.length, 1);
});

test('M1 X3: a removed target leaves the visible draft recoverable but prevents saving it elsewhere', async (t) => {
  const ui = await panel(t);
  ui.edit('仍然可复制的草稿');
  await fs.writeFile(ui.file, original.replace('aaaaaa', 'bbbbbb'));
  await ui.save();
  assert.equal(ui.title()?.value, '仍然可复制的草稿');
  assert.equal(ui.button('保存').disabled, true);
  ui.click(ui.button('取消'));
  await ui.settle();
  ui.tick();
  await ui.settle();
  assert.equal(ui.byClass('dot-title').children, '原标题');
  assert.equal((await ui.read()).tasks[0].id, 'td-20260101-bbbbbb');
});

test('M1 X3: retry cannot overwrite another same-field change after an explicit choice', async (t) => {
  const ui = await panel(t);
  ui.edit('我的标题');
  await fs.writeFile(ui.file, original.replace('原标题', '外部标题一'));
  await ui.save();
  assert.ok(ui.button('保留我的修改'));
  ui.click(ui.button('保留我的修改'));
  await fs.writeFile(ui.file, original.replace('原标题', '外部标题二'));
  await ui.save();
  assert.equal(ui.button('保存').disabled, true);
  assert.equal((await ui.read()).tasks[0].title, '外部标题二');
  assert.equal(ui.title().value, '我的标题');
});

test('M1: refreshing or selecting another note must not silently discard an edit', async (t) => {
  const ui = await panel(t);
  ui.edit('勿丢稿');
  for (const name of ['立即刷新', '更换笔记…']) {
    const control = ui.button(name);
    if (!control.disabled) ui.click(control);
    await ui.settle();
    assert.equal(ui.title()?.value, '勿丢稿');
  }
  assert.equal(ui.calls.filter((c) => c.action === 'setup').length, 0);
});

test('M1: a dropped setup response cannot leave an actionable stale list', async (t) => {
  const ui = await panel(t, { loseSetup: true });
  ui.click(ui.button('更换笔记…'));
  await ui.settle();
  assert.equal(ui.calls.at(-1).status, 200, 'the Host changed notes before the response was lost');
  assert.equal(ui.byClass('dot-row-main'), undefined);
  assert.equal(ui.noteName(), '未连接');
  ui.tick();
  await ui.settle();
  assert.equal(ui.noteName(), 'B');
  assert.equal(await fs.readFile(ui.file, 'utf8'), original);
  assert.equal(await fs.readFile(ui.other, 'utf8'), original);
});

test('M1: removing the note itself clears stale undo instead of leaving a dead action', async (t) => {
  const ui = await panel(t);
  ui.click(ui.byClass('dot-row-delete'));
  ui.click(ui.button('确认移除'));
  await ui.settle();
  assert.ok(ui.button('撤销'));
  await fs.rename(ui.file, ui.file + '.moved');
  ui.tick();
  await ui.settle();
  assert.equal(ui.button('撤销'), undefined);
});

test('M1: a queued click on an expired undo cannot send another write', async (t) => {
  const ui = await panel(t);
  ui.click(ui.byClass('dot-row-delete'));
  ui.click(ui.button('确认移除'));
  await ui.settle();
  const queued = ui.button('撤销').onClick;
  await addTodoFile(ui.file, { title: '第三方任务' });
  const before = await ui.read();
  ui.tick();
  await ui.settle();
  queued();
  await ui.settle();
  assert.equal(ui.calls.filter((c) => c.action === 'undo').length, 0);
  assert.equal((await ui.read()).revision, before.revision);
});

test('M2: same-name targets display distinct identifiers and never render absolute paths', async (t) => {
  const ui = await panel(t, { sameName: true });
  const a = ui.byClass('dot-source-key')?.children;
  const label = ui.noteName();
  ui.click(ui.button('更换笔记…'));
  await ui.settle();
  assert.equal(ui.noteName(), label);
  const b = ui.byClass('dot-source-key')?.children;
  assert.notEqual(a, b);
  assert.match(a, /^[a-f0-9]{10}$/);
  assert.match(b, /^[a-f0-9]{10}$/);
});

test('M2: backup details load on demand and do not close an unsaved editor', async (t) => {
  const ui = await panel(t);
  assert.equal(ui.calls.length, 1);
  ui.edit('编辑中的标题');
  ui.click(ui.button('备份状态'));
  await ui.settle();
  assert.equal(ui.calls.at(-1).action, 'backups');
  assert.ok(ui.byClass('dot-backup-panel'));
  assert.equal(ui.title().value, '编辑中的标题');
  ui.click(ui.button('备份状态'));
  await ui.settle();
  assert.equal(ui.byClass('dot-backup-panel'), undefined);
  assert.equal(ui.calls.filter((entry) => entry.action === 'backups').length, 1);
  assert.equal((await ui.read()).text, original);
});

test('M2: delayed backup status for a previous note must not paint over the new binding', async (t) => {
  const ui = await panel(t);
  const control = ui.button('备份状态');
  assert.ok(control);
  const hold = ui.holdList('/backups');
  ui.click(control);
  await hold.ready;
  try {
    ui.click(ui.button('更换笔记…'));
    await waitFor(() => ui.noteName() === 'B');
  } finally {
    hold.release();
  }
  await ui.settle();
  assert.equal(ui.noteName(), 'B');
  assert.equal(ui.byClass('dot-backup-panel'), undefined);
});

test('M2: a successful bind followed by list failure identifies B without enabling stale A actions', async (t) => {
  const ui = await panel(t, { failAfterSetup: true });
  ui.click(ui.button('更换笔记…'));
  await ui.settle();
  assert.equal(ui.noteName(), 'B');
  assert.ok(ui.byClass('dot-bound-pending'));
  assert.equal(ui.byClass('dot-row-main'), undefined);
  assert.equal(ui.button('备份状态'), undefined);
  ui.click(ui.button('重试'));
  await ui.settle();
  assert.equal(ui.noteName(), 'B');
  assert.equal(ui.byClass('dot-bound-pending'), undefined);
  assert.ok(ui.byClass('dot-row-main'));
});

test('M2: a status request returning after a write cannot resurrect a previous backup count', async (t) => {
  const ui = await panel(t);
  assert.ok(ui.button('备份状态'));
  const hold = ui.holdList('/backups');
  ui.click(ui.button('备份状态'));
  await hold.ready;
  try {
    ui.click(ui.byClass('dot-check'));
    await waitFor(() => ui.calls.some((c) => c.action === 'toggle'));
    await setImmediate();
  } finally {
    hold.release();
  }
  await ui.settle();
  assert.equal(ui.byClass('dot-backup-panel'), undefined);
  assert.equal((await ui.read()).tasks[0].completed, true);
});

test('M2: when another window changes to an unreadable file, polling retires the old rows', async (t) => {
  const ui = await panel(t);
  const key = ui.byClass('dot-source-key')?.children;
  await fs.writeFile(ui.other, '新绑定暂时不可读\r\n');
  await ui.switchElsewhere();
  ui.tick();
  await ui.settle();
  assert.equal(ui.noteName(), 'B');
  assert.notEqual(ui.byClass('dot-source-key')?.children, key);
  assert.ok(ui.byClass('dot-bound-pending'));
  assert.equal(ui.byClass('dot-row-main'), undefined);
  await fs.writeFile(ui.other, original.replace('原标题', '乙的内容'));
  ui.tick();
  await ui.settle();
  assert.equal(ui.byClass('dot-title').children, '乙的内容');
  assert.equal(ui.byClass('dot-bound-pending'), undefined);
});

test('M2: if a bound file disappears the displayed identity remains available for diagnosis', async (t) => {
  const ui = await panel(t);
  const key = ui.byClass('dot-source-key')?.children;
  await fs.rename(ui.file, ui.file + '.moved');
  ui.tick();
  await ui.settle();
  assert.equal(ui.noteName(), 'A');
  assert.equal(ui.byClass('dot-source-key')?.children, key);
  assert.ok(ui.byClass('dot-bound-pending'));
  assert.equal(ui.byClass('dot-row-main'), undefined);
});

test('M3: one tab stop, arrow navigation and a labelled panel in the compiled bundle', async (t) => {
  const ui = await panel(t);
  const tabs = () => ui.render().filter((n) => n.props.role === 'tab').map((n) => n.props);
  assert.deepEqual(tabs().map((p) => p.tabIndex), [0, -1, -1]);
  let focus = -1;
  let prevented = false;
  const controls = tabs().map((_, i) => ({ focus: () => { focus = i; } }));
  const key = (i, value) => tabs()[i].onKeyDown({
    key: value, currentTarget: { parentElement: { querySelectorAll: () => controls } },
    preventDefault: () => { prevented = true; },
  });
  key(0, 'ArrowLeft');
  assert.equal(prevented, true);
  assert.equal(focus, 2);
  assert.deepEqual(tabs().map((p) => p.tabIndex), [-1, -1, 0]);
  key(2, 'Home');
  key(0, 'ArrowRight');
  assert.equal(focus, 1);
  const region = ui.render().find((n) => n.props.role === 'tabpanel').props;
  assert.ok(region.id && region['aria-labelledby']);
  assert.equal(tabs()[1]['aria-controls'], region.id);
  assert.equal(region['aria-labelledby'], tabs()[1].id);
  key(1, 'End');
  assert.equal(focus, 2);
});

test('M3: a custom anchor is read-only without a misleading repair button', async (t) => {
  const ui = await panel(t);
  await fs.writeFile(ui.file, '- [ ] 保留 ^custom\n');
  await ui.tick();
  await ui.settle();
  assert.equal(ui.byClass('dot-check').disabled, true);
  assert.equal(ui.button('修复 ID'), undefined);
  assert.match(JSON.stringify(ui.render()), /自定义|已有块/);
  assert.equal(ui.calls.filter((c) => c.action === 'sync').length, 0);
});

test('M3: a failed initial fetch offers a concrete retry, not the raw browser error', async (t) => {
  const ui = await panel(t, { failList: true });
  const text = JSON.stringify(ui.render());
  assert.doesNotMatch(text, /Failed to fetch|private-fixture-path/);
  assert.match(text, /DSH/);
  assert.match(text, /重试/);
});

test('M3: even a 200 with a valid binding cannot replace usable tasks with an invalid snapshot', async (t) => {
  let corrupt = false;
  const ui = await panel(t, { breakResponse(json) { if (corrupt) json.tasks = null; } });
  corrupt = true;
  await ui.tick();
  await ui.settle();
  assert.equal(ui.byClass('dot-title').children, '原标题');
  assert.match(JSON.stringify(ui.render()), /同步失败/);
  corrupt = false;
  ui.click(ui.button('立即刷新'));
  await ui.settle();
  assert.doesNotMatch(JSON.stringify(ui.render()), /同步失败/);
});
