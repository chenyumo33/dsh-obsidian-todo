import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as sdk from 'dsh-obsidian-todo';
import host, * as plugin from 'dsh-obsidian-todo/host';

const read = (path) => fs.readFile(new URL('../' + path, import.meta.url), 'utf8');
const pkg = JSON.parse(await read('package.json'));

test('M3: every public value declared at the package root exists at runtime and vice versa', async () => {
  const types = await read(pkg.types);
  const values = [...types.matchAll(/^export declare (?:const|function|class) (\w+)/gm)].map((m) => m[1]);
  assert.deepEqual(values.sort(), Object.keys(sdk).sort());
});

test('M3: loader and Host have resolvable subpath types; root and Host share one implementation', async () => {
  for (const key of ['apply', 'name', 'inject']) {
    assert.equal(plugin[key], sdk[key]);
    assert.equal(host[key], sdk[key]);
  }
  for (const subpath of ['./host', './client']) {
    const entry = pkg.exports[subpath];
    assert.ok(entry.types && entry.default);
    assert.ok((await read(entry.types)).trim());
    assert.ok((await read(entry.default)).length > 0);
  }
});

test('M3: consumer-facing helpers have the declared behavior, not just a name', () => {
  const id = 'td-20260131-abcdef';
  assert.equal(sdk.assertId(id), id);
  assert.equal(sdk.assertDate('2026-01-31'), '2026-01-31');
  assert.equal(sdk.dateStamp(new Date(2026, 0, 31)), '20260131');
  assert.equal(sdk.ID_SUFFIX_LENGTH, 6);
  assert.ok(sdk.ID_SUFFIX_ALPHABET.includes('0'));
  assert.equal(sdk.EMOJI_DATE_FIELD['📅'], 'due');
  assert.equal(sdk.compareOptionalDates(null, null), 0);
  assert.equal(sdk.taskFields(sdk.parseDocument('- [ ] 甲 ^' + id).tasks[0]).title, '甲');
  assert.equal(sdk.dedentDetail(['  甲', '  乙']), '甲\n乙');
  assert.equal(sdk.isArchiveMarker(sdk.ARCHIVE_START), true);
  assert.equal(sdk.splitLinesWithOffsets('甲\n乙').lines[1].start, 2);
  assert.throws(() => sdk.assertTodoText('\r\n'), { code: 'UNSUPPORTED_LINE_ENDING' });
});

test('M3: package and lockfile versions match the CLI; README local links are shipped', async () => {
  const lock = JSON.parse(await read('package-lock.json'));
  assert.deepEqual([pkg.name, pkg.version, lock.version, lock.packages[''].version],
    [sdk.PACKAGE_NAME, sdk.VERSION, sdk.VERSION, sdk.VERSION]);
  const readme = await read('README.md');
  for (const [, path] of readme.matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) {
    const relative = path.replace(/^\.\//, '');
    assert.ok(pkg.files.includes(relative.split('/')[0]), 'not in package: ' + relative);
    assert.ok((await read(relative)).length);
  }
});

test('M3: explicitly include the tested prerelease, not the whole 0.4 desktop line', async () => {
  const lock = JSON.parse(await read('package-lock.json'));
  assert.deepEqual(lock.packages[''].engines, pkg.engines);
  assert.deepEqual(pkg.engines.dsh.split(/\s*\|\|\s*/), ['>=0.3.0-rc.5 <0.4.0', '0.4.0-rc.1']);
});
