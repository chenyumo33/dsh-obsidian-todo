import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { makeTempDir, cleanupDir, sampleNote } from './helpers.js';
import { syncDiaryProjection, insertProjectionUnderHeading } from '../src/diary-sync.js';
import { PROJECTION_START, PROJECTION_END } from '../src/projections.js';

const DIARY = [
  '# 2026-01-31 星期六',
  '',
  '## 今日待办',
  '',
  '- [ ] 生活例行：洗茶具',
  '',
  '## 我的修改区',
  '',
  '用户手写内容不动。',
  '',
].join('\n');

async function setup() {
  const dir = await makeTempDir();
  const todo = path.join(dir, '待办事项.md');
  const diary = path.join(dir, '2026-01-31.md');
  await fs.writeFile(todo, sampleNote(), 'utf8');
  await fs.writeFile(diary, DIARY, 'utf8');
  return { dir, todo, diary };
}

test('insertProjectionUnderHeading inserts directly below heading, leaving rest intact', () => {
  const block = `${PROJECTION_START}\n- [[待办#^id|标题]] · 今天\n${PROJECTION_END}`;
  const out = insertProjectionUnderHeading(DIARY, block);
  assert.ok(out.startsWith('# 2026-01-31 星期六\n\n## 今日待办\n\n' + block + '\n'));
  assert.ok(out.endsWith('\n## 我的修改区\n\n用户手写内容不动。\n'));
  assert.equal(out.includes('- [ ] 生活例行：洗茶具'), true);
  assert.equal(insertProjectionUnderHeading(DIARY, block, '## 不存在'), null);
});

test('sync dry-run projects wikilinks under heading and changes nothing', async () => {
  const { dir, todo, diary } = await setup();
  try {
    const beforeTodo = await fs.readFile(todo);
    const r = await syncDiaryProjection({ todoFile: todo, diaryFile: diary, noteName: '待办事项', date: '2026-01-31' });
    assert.equal(r.ok, true); assert.equal(r.dryRun, true); assert.equal(r.changed, true); assert.equal(r.mode, 'inserted-under-heading');
    assert.deepEqual(await fs.readFile(diary, 'utf8'), DIARY);
    assert.deepEqual(await fs.readFile(todo), beforeTodo);
    assert.match(r.block, /^<!-- dsh-todo:projection:start -->/);
    assert.match(r.block, /\[\[待办事项#\^td-20260131-aaaaaa\|写周报\]\]/);
    assert.match(r.block, /今天 · 高 · 截止 2026-02-02/);
    assert.doesNotMatch(r.block, /- \[[ x]\]/);
    assert.equal(r.backup, null);
  } finally { await cleanupDir(dir); }
});

test('sync --write replaces only managed region, backs up and is idempotent', async () => {
  const { dir, todo, diary } = await setup();
  try {
    const r1 = await syncDiaryProjection({ todoFile: todo, diaryFile: diary, noteName: '待办事项', date: '2026-01-31', write: true });
    assert.equal(r1.dryRun, false); assert.equal(r1.changed, true); assert.equal(r1.mode, 'inserted-under-heading');
    assert.ok(r1.backup && (await fs.stat(r1.backup)).isFile());
    assert.equal(await fs.readFile(r1.backup, 'utf8'), DIARY);
    const text = await fs.readFile(diary, 'utf8');
    assert.ok(text.includes('## 今日待办\n\n' + r1.block + '\n\n- [ ] 生活例行：洗茶具'));
    assert.ok(text.includes('## 我的修改区\n\n用户手写内容不动。\n'));
    const r2 = await syncDiaryProjection({ todoFile: todo, diaryFile: diary, noteName: '待办事项', date: '2026-01-31', write: true });
    assert.equal(r2.changed, false); assert.equal(r2.mode, 'unchanged');
    assert.equal(await fs.readFile(diary, 'utf8'), text);
  } finally { await cleanupDir(dir); }
});

test('sync replacement keeps user edits outside markers even after task changes', async () => {
  const { dir, todo, diary } = await setup();
  try {
    const r1 = await syncDiaryProjection({ todoFile: todo, diaryFile: diary, noteName: '待办事项', date: '2026-01-31', write: true });
    let text = await fs.readFile(diary, 'utf8');
    text = text.replace('用户手写内容不动。', '用户后来自己写的一句。\n![[图片.png]]');
    await fs.writeFile(diary, text, 'utf8');
    const changedNote = sampleNote().replace('写周报', '写周报（已改标题）');
    await fs.writeFile(todo, changedNote, 'utf8');
    const r2 = await syncDiaryProjection({ todoFile: todo, diaryFile: diary, noteName: '待办事项', date: '2026-01-31', write: true });
    assert.equal(r2.mode, 'replaced'); assert.equal(r2.changed, true);
    const after = await fs.readFile(diary, 'utf8');
    assert.ok(after.includes('用户后来自己写的一句。\n![[图片.png]]'));
    assert.ok(after.includes('写周报（已改标题）'));
    assert.equal(after.includes('写周报]'), false);
    assert.equal(after.split(PROJECTION_START).length - 1, 1);
    assert.equal(after.split(PROJECTION_END).length - 1, 1);
    assert.equal(r1.block.includes('写周报（已改标题）'), false);
  } finally { await cleanupDir(dir); }
});

test('malformed projection markers fail closed without modifying diary', async () => {
  const { dir, todo, diary } = await setup();
  try {
    const bad = `# bad\n\n${PROJECTION_START}\norphan\n`;
    await fs.writeFile(diary, bad, 'utf8');
    await assert.rejects(() => syncDiaryProjection({ todoFile: todo, diaryFile: diary, date: '2026-01-31', write: true }), { code: 'MALFORMED_DOCUMENT' });
    assert.equal(await fs.readFile(diary, 'utf8'), bad);
  } finally { await cleanupDir(dir); }
});

test('same file or missing diary rejected', async () => {
  const { dir, todo, diary } = await setup();
  try {
    await assert.rejects(() => syncDiaryProjection({ todoFile: todo, diaryFile: todo, date: '2026-01-31' }), { code: 'VALIDATION_ERROR' });
    await assert.rejects(() => syncDiaryProjection({ todoFile: todo, diaryFile: path.join(dir, 'nope.md'), date: '2026-01-31' }), { code: 'NOT_FOUND' });
    assert.equal(await fs.readFile(diary, 'utf8'), DIARY);
  } finally { await cleanupDir(dir); }
});
