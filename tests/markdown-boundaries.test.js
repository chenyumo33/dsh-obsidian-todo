import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  addTaskToText, ARCHIVE_START, ARCHIVE_END, ensureIdsInText, parseDocument, toggleTaskInText,
} from '../src/index.js';
import { main } from '../src/cli/index.js';
import { cleanupDir, FIXED_NOW, makeTempDir } from './helpers.js';

const id = 'td-20260131-abcdef';
const opts = { now: FIXED_NOW, randomBytes: (n) => new Uint8Array(n) };
const example = '- [ ] 示例 ^' + id;
const actual = '- [ ] 正文 ^' + id;

for (const [name, region] of [
  ['front matter', ['---', 'sample:', example, '...']],
  ['backtick', ['````js', '```', example, '  `````  ']],
  ['tilde', ['  ~~~md', '```', example, '~~~']],
  ['HTML comment', ['<!--', example, '-->']],
  ['Obsidian comment', ['%%', example, '%%']],
]) {
  test(`M3: ${name} samples are never parsed as tasks, moved or given an ID`, () => {
    const prefix = region.join('\n') + '\n';
    const text = prefix + actual + '\n- [ ] 待补\n';
    const parsed = parseDocument(text);
    assert.deepEqual(parsed.tasks.map((t) => t.title), ['正文', '待补']);
    assert.deepEqual(parsed.duplicateIds, []);
    assert.equal(parsed.tasks[0].line, region.length);
    const result = ensureIdsInText(text, opts);
    assert.deepEqual(result.assignments.map((a) => a.line), [region.length + 2]);
    assert.ok(result.text.startsWith(prefix + actual + '\n'));
    const next = toggleTaskInText(result.text, id, opts).text;
    assert.ok(next.startsWith(prefix + '- [x] 正文 '));
  });
}

test('M3: archive examples and leading spaces before a fence do not hide real tasks or attach as details', () => {
  const code = ['  ~~~', ARCHIVE_START, '- [x] 示例', '  ~~~'].join('\n');
  const text = [actual, '  正文详情', '', code, '- [ ] 末尾'].join('\n');
  const doc = parseDocument(text);
  assert.equal(doc.archive, null);
  assert.equal(doc.tasks[0].detail, '正文详情');
  assert.equal(doc.tasks.length, 2);
  assert.ok(toggleTaskInText(text, id, opts).text.endsWith(code + '\n- [ ] 末尾'));
});

test('M3: no silent append into an unclosed example or YAML header', () => {
  for (const prefix of ['---\nname: test', '~~~js\n', '```\n', '<!--\n', '%%\n']) {
    assert.throws(() => addTaskToText(prefix, { title: '必须可见' }), { code: 'MALFORMED_DOCUMENT' });
  }
  const text = ['# 分隔符不是文件头', '---', '```a`b', actual].join('\n');
  assert.equal(parseDocument(text).tasks[0].title, '正文');
});

test('M3: sync touches only the ID, never spacing, duplicate metadata, checkbox case or trailing whitespace', () => {
  const raw = '- [X]  有   两个日期 📅2026-01-30\t📅 2026-01-31  \t';
  const fixed = ensureIdsInText(raw + '\n\t  原样详情\n', opts);
  assert.equal(fixed.text, raw.trimEnd() + ' ^td-20260131-000000  \t\n\t  原样详情\n');
  const duplicate = actual + '\n' + ARCHIVE_START + '\n- [X]  旧\t行 ^' + id + ' \t\n' + ARCHIVE_END;
  const result = ensureIdsInText(duplicate, opts);
  assert.equal(result.text, duplicate.replace(id + ' \t', 'td-20260131-000000 \t'));
  assert.equal(result.assignments[0].archived, true);
  assert.equal(ensureIdsInText(result.text).changed, false);
});

test('M3: user anchors and malformed managed anchors are read-only; inline math is not an anchor', () => {
  const lines = ['- [ ] 普通 ^my-Block  ', '- [ ] 日期错 ^td-20261340-zzzzzz'];
  const text = [...lines, '- [ ] 公式 x^2'].join('\n');
  const result = ensureIdsInText(text, opts);
  assert.deepEqual(result.assignments.map((a) => a.line), [3]);
  assert.ok(result.text.startsWith(lines.join('\n') + '\n'));
  const issues = parseDocument(result.text).issues;
  assert.deepEqual(issues.map(({ code, protected: kept }) => [code, kept]), [
    ['missing-id', true], ['missing-id', true],
  ]);
  assert.equal(ensureIdsInText(result.text).changed, false);
  assert.throws(() => addTaskToText('', { title: '不要再附加一个 ^manual' }), { code: 'VALIDATION_ERROR' });
});

async function cli(t, text) {
  const dir = await makeTempDir();
  t.after(() => cleanupDir(dir));
  const file = path.join(dir, '任务.md');
  await fs.writeFile(file, text);
  return { dir, file, run: async (...args) => {
    let stdout = '';
    let stderr = '';
    const code = await main([...args, '--json', '--file', file], {
      stdout: (s) => { stdout += s; }, stderr: (s) => { stderr += s; },
    });
    return { code, payload: JSON.parse(stdout || stderr) };
  } };
}

test('M3: sync --dry-run distinguishes protected rows, missing IDs and duplicates without writing or locking', async (t) => {
  const text = [actual, '- [ ] 待补', '- [ ] 固定 ^manual', actual, '~~~', '- [ ] 忽略', '~~~'].join('\n');
  const { dir, file, run } = await cli(t, text);
  const { code, payload } = await run('sync', '--dry-run');
  assert.equal(code, 0);
  assert.equal(payload.dryRun, true);
  assert.deepEqual(payload.assignments.map((a) => a.line), [2, 4]);
  assert.equal(payload.issues.filter((i) => i.protected).length, 1);
  assert.notEqual((await run('sync', '--dry-run', '--check')).code, 0);
  assert.equal(await fs.readFile(file, 'utf8'), text);
  assert.deepEqual(await fs.readdir(dir), ['任务.md']);
  const updated = await run('sync');
  assert.deepEqual(updated.payload.assignments.map((a) => a.line), [2, 4]);
  assert.equal(updated.payload.issues[0].protected, true);
  assert.equal((await run('sync', '--check')).code, 1);
});

test('M3: project checks for ambiguous archived targets before filtering to today', async (t) => {
  const { run } = await cli(t, [actual, ARCHIVE_START, actual, ARCHIVE_END].join('\n'));
  const result = await run('project', '--date', '2026-01-31');
  assert.notEqual(result.code, 0);
  assert.equal(result.payload.error.code, 'DUPLICATE_ID');
});
