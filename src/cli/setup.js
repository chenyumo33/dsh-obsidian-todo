#!/usr/bin/env node
import path from 'node:path';
import { initTodoFile } from '../core/store.js';
import { isTodoError } from '../core/errors.js';
import { resolveTodoConfig } from '../config.js';
import { readUserConfig, resolveUserConfigPath, writeUserConfig } from '../user-config.js';
import { VERSION } from '../version.js';

function usage() {
  return [
    `dsh-todo-setup ${VERSION} — 配置 dsh-obsidian-todo 使用哪一篇 Obsidian 笔记`,
    '',
    '用法：',
    '  dsh-todo-setup --vault "<Obsidian 库根目录>" [--note "<库内相对路径.md>"] [--init]',
    '  dsh-todo-setup --file "<待办笔记绝对路径.md>" [--init]',
    '  dsh-todo-setup --show',
    '',
    '写入仅属于当前用户的配置：~/.dsh/obsidian-todo.json（可用 DSH_OBSIDIAN_TODO_CONFIG 改位置）。',
    '--vault 只给库目录时默认用库内 DSH待办.md；--note 可写相对 vault 的路径，也可写绝对路径。',
    '--init 会在目标文件不存在时创建初始待办笔记；不覆盖已有文件。',
    '重新运行本命令并给新路径即可改绑；--show 查看当前解析结果且不写任何文件。',
  ].join('\n');
}

function parse(argv) {
  const out = { init: false, show: false, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--init') out.init = true;
    else if (a === '--show') out.show = true;
    else if (a === '--json') out.json = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (['--vault', '--note', '--file', '--default-note'].includes(a)) {
      if (i + 1 >= argv.length) throw new Error(`${a} 需要一个值`);
      out[a.slice(2)] = argv[++i];
    } else throw new Error(`未知参数：${a}`);
  }
  return out;
}

async function main() {
  try {
    const a = parse(process.argv.slice(2));
    if (a.help) { console.log(usage()); return 0; }
    if (a.show) {
      const saved = readUserConfig();
      const effective = resolveTodoConfig(saved, {}, process.cwd());
      const result = { ok: true, userConfigFile: resolveUserConfigPath(), exists: Object.keys(saved).length > 0, saved, configured: effective.configured, noteFile: effective.filePath };
      if (a.json) console.log(JSON.stringify(result, null, 2));
      else {
        console.log(`配置文件：${result.userConfigFile}`);
        console.log(`用户配置：${result.exists ? '已保存' : '不存在（尚未 setup）'}`);
        console.log(`生效笔记：${effective.filePath ?? '未配置'}`);
        if (Object.keys(saved).length) console.log(JSON.stringify(saved, null, 2));
      }
      return 0;
    }
    if (!a.vault && !a.file && !a.note && !a['default-note']) { console.log(usage()); return 2; }
    const prev = readUserConfig();
    const next = { ...prev };
    if (a.vault !== undefined) next.vaultPath = path.resolve(a.vault);
    if (a['default-note'] !== undefined) next.defaultNoteName = a['default-note'];
    if (a.file !== undefined) {
      next.notePath = path.resolve(a.file);
      delete next.vaultPath;
    } else if (a.note !== undefined) {
      next.notePath = a.note;
    } else if (a.vault !== undefined && a.init) {
      next.notePath = next.defaultNoteName || 'DSH待办.md';
    }
    const effective = resolveTodoConfig(next, {}, process.cwd());
    if (!effective.configured) throw new Error('配置没有指向任何笔记。请提供 --vault 或 --file。');
    const savedPath = await writeUserConfig(next);
    let initialized = false;
    if (a.init) { await initTodoFile(effective.filePath); initialized = true; }
    const result = { ok: true, userConfigFile: savedPath, config: next, noteFile: effective.filePath, initialized };
    if (a.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`已保存用户配置：${savedPath}`);
      console.log(`DSH 待办将使用：${effective.filePath}`);
      console.log('重启 DSH 后生效；以后重新运行本命令即可改绑另一篇笔记。');
    }
    return 0;
  } catch (e) {
    console.error(isTodoError(e) ? `${e.code}: ${e.message}` : (e instanceof Error ? e.message : String(e)));
    return 1;
  }
}
process.exitCode = await main();
