#!/usr/bin/env node
import path from 'node:path';
import { syncDiaryProjection } from '../diary-sync.js';
import { isTodoError } from '../core/errors.js';
import { VERSION } from '../version.js';

function usage() {
  return [
    `dsh-todo-sync-diary ${VERSION}`,
    '用法：dsh-todo-sync-diary --file <总待办.md> --diary <日记.md> [--note 待办笔记名] [--date YYYY-MM-DD] [--heading "## 今日待办"] [--write] [--json]',
    '默认只预览不落盘；--write 才写（写前自动备份、标记外字节不变、写后读回校验）。',
  ].join('\n');
}

function parse(argv) {
  const out = { write: false, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--write') out.write = true;
    else if (a === '--json') out.json = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (['--file', '--diary', '--note', '--date', '--heading'].includes(a)) {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} 缺少值`);
      out[a.slice(2)] = v;
    } else throw new Error(`未知参数：${a}`);
  }
  return out;
}

async function main() {
  try {
    const a = parse(process.argv.slice(2));
    if (a.help) { console.log(usage()); return 0; }
    if (!a.file || !a.diary) throw new Error('必须提供 --file 和 --diary');
    const r = await syncDiaryProjection({ todoFile: a.file, diaryFile: a.diary, noteName: a.note, date: a.date, heading: a.heading ?? '## 今日待办', write: a.write });
    if (a.json) { console.log(JSON.stringify(r)); return 0; }
    console.log(`${r.dryRun ? '[dry-run] ' : '[written] '}${r.diary} · ${r.date} · changed=${r.changed} · mode=${r.mode}`);
    if (a.write && r.backup) console.log(`backup=${r.backup}`);
    console.log(r.block);
    return 0;
  } catch (e) {
    const err = isTodoError(e) ? e : null;
    console.error(err ? `${err.code}: ${err.message}` : (e instanceof Error ? e.message : String(e)));
    return 1;
  }
}
process.exitCode = await main();
