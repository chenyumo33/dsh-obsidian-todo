import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ErrorCodes,
  PROJECTION_END,
  PROJECTION_START,
  TodoError,
  renderWikilinkProjection,
  upsertProjectionBlock,
} from '../src/index.js';
import { sampleNote } from './helpers.js';

function catchTodo(fn, code) {
  assert.throws(fn, (error) => error instanceof TodoError && error.code === code);
}

test('wikilink projection renders markers, links and metadata without checkboxes', () => {
  const block = renderWikilinkProjection({ noteName: '我的待办', date: '2026-02-02', source: sampleNote() });
  assert.equal(block, [
    PROJECTION_START,
    '### 今日待办 · 2026-02-02',
    '',
    '- [[我的待办#^td-20260131-aaaaaa|写周报]] · 今天 · 高 · 截止 2026-02-02',
    PROJECTION_END,
  ].join('\n'));
  assert.equal(/^\s*- \[[ xX]\]/m.test(block), false);
  assert.equal(block.includes('- [ ]'), false);
  assert.equal(block.includes('- [x]'), false);
});

test('wikilink projection shows overdue days and sorts by the today view', () => {
  const source = [
    '- [ ] 截止今天 🔼 📅 2026-02-02 ^td-20260131-aaaaaa',
    '- [ ] 逾期两天 🔺 📅 2026-01-31 ^td-20260131-bbbbbb',
    '- [ ] 未来任务 📅 2026-03-01 ^td-20260131-cccccc',
    '',
  ].join('\n');
  const block = renderWikilinkProjection({ noteName: '待办', date: '2026-02-02', source });
  assert.match(block, /- \[\[待办#\^td-20260131-bbbbbb\|逾期两天\]\] · 逾期 2 天 · 最高 · 截止 2026-01-31/);
  assert.ok(block.indexOf('逾期两天') < block.indexOf('截止今天'));
  assert.equal(block.includes('未来任务'), false);
});

test('wikilink projection escapes alias-breaking characters and handles empty view', () => {
  const source = '- [ ] 看 A|B [草稿] #1 ^2 📅 2026-02-02 ^td-20260131-aaaaaa\n';
  const block = renderWikilinkProjection({ noteName: 'Folder/待办', date: '2026-02-02', source });
  assert.match(block, /- \[\[Folder\/待办#\^td-20260131-aaaaaa\|看 A｜B ［草稿］ ＃1 ＾2\]\] · 今天/);
  const empty = renderWikilinkProjection({ noteName: '待办.md', date: '2026-02-02', source: '' });
  assert.match(empty, /- 今天没有到期的待办。/);
  assert.ok(empty.startsWith(PROJECTION_START));
  assert.ok(empty.endsWith(PROJECTION_END));
});

test('wikilink projection handles missing ids and validates note names', () => {
  const block = renderWikilinkProjection({ noteName: '待办', date: '2026-02-02', source: '- [ ] 没有 ID 📅 2026-02-01\n' });
  assert.match(block, /- 没有 ID（缺少 block id，无法链接）/);
  assert.equal(block.includes('[['), false);
  catchTodo(() => renderWikilinkProjection({ noteName: '', date: '2026-02-02', source: '' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => renderWikilinkProjection({ noteName: 'a|b', date: '2026-02-02', source: '' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => renderWikilinkProjection({ noteName: '待办#x', date: '2026-02-02', source: '' }), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => renderWikilinkProjection({ noteName: '待办', date: 'bad-date', source: '' }), ErrorCodes.VALIDATION_ERROR);
});

test('upsertProjectionBlock appends once, replaces idempotently and preserves surrounding bytes', () => {
  const diary = '# 日记\n\n今天写了不少东西。\n\n## 其他\n\n尾部内容。\n';
  const first = renderWikilinkProjection({ noteName: '待办', date: '2026-02-02', source: sampleNote() });
  const appended = upsertProjectionBlock(diary, first);
  assert.equal(appended.mode, 'appended');
  assert.equal(appended.changed, true);
  assert.ok(appended.text.startsWith(diary));
  assert.ok(appended.text.endsWith(`${first}\n`));
  const again = upsertProjectionBlock(appended.text, first);
  assert.equal(again.mode, 'unchanged');
  assert.equal(again.changed, false);
  assert.equal(again.text, appended.text);

  const second = renderWikilinkProjection({ noteName: '待办', date: '2026-02-03', source: sampleNote() });
  const replaced = upsertProjectionBlock(appended.text, second);
  assert.equal(replaced.mode, 'replaced');
  assert.ok(replaced.text.startsWith('# 日记\n\n今天写了不少东西。\n\n## 其他\n\n尾部内容。\n\n' + PROJECTION_START));
  assert.ok(replaced.text.endsWith(`${PROJECTION_END}\n`));
  assert.equal(replaced.text.includes('### 今日待办 · 2026-02-02'), false);
  assert.equal(replaced.text.includes('2026-02-03'), true);
  assert.equal((replaced.text.match(/dsh-todo:projection:start/g) ?? []).length, 1);
});

test('upsertProjectionBlock handles no-newline diary, invalid blocks and malformed markers', () => {
  const block = renderWikilinkProjection({ noteName: '待办', date: '2026-02-02', source: '' });
  const noNewline = upsertProjectionBlock('# 日记\n\n无末尾换行', block);
  assert.equal(noNewline.text.endsWith('\n'), false);
  assert.equal(noNewline.text.includes('\n\n' + PROJECTION_START), true);
  const empty = upsertProjectionBlock('', block);
  assert.equal(empty.text, block);
  const already = upsertProjectionBlock(`${block}\n`, block);
  assert.equal(already.mode, 'unchanged');
  catchTodo(() => upsertProjectionBlock(`${PROJECTION_START}\n`, block), ErrorCodes.MALFORMED_DOCUMENT);
  catchTodo(() => upsertProjectionBlock(`${PROJECTION_END}\n${PROJECTION_START}\n`, block), ErrorCodes.MALFORMED_DOCUMENT);
  catchTodo(() => upsertProjectionBlock('日记\r\n', block), ErrorCodes.UNSUPPORTED_LINE_ENDING);
  catchTodo(() => upsertProjectionBlock('# 日记\n', 'a\r\nb'), ErrorCodes.VALIDATION_ERROR);
  catchTodo(() => upsertProjectionBlock('# 日记\n', 42), ErrorCodes.VALIDATION_ERROR);
});
