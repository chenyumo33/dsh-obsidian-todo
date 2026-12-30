#!/usr/bin/env node
import fs from 'node:fs';
import { bindFromPicker, bindNote } from '../binding.js';
import { backupLocation } from '../core/store.js';
import { isTodoError } from '../core/errors.js';
import { resolveTodoConfig } from '../config.js';
import { readUserConfig, resolveUserConfigPath } from '../user-config.js';
import { VERSION } from '../version.js';
import { runSetupGuiPicker } from './gui-picker.js';

function usage() {
  return [
    `dsh-todo-setup ${VERSION} — 配置 dsh-obsidian-todo 使用哪一篇 Obsidian 笔记`,
    '',
    '用法：',
    '  dsh-todo-setup --vault "<Obsidian 库根目录>" [--note "<库内相对路径.md>"] [--init]',
    '  dsh-todo-setup --file "<待办笔记路径.md>" [--init]',
    '  dsh-todo-setup --gui            （Windows）弹出对话框：先选库目录，再选已有笔记或新建 DSH待办.md',
    '  dsh-todo-setup --backup-dir "<备份根目录>" [--backup-retention 20]',
    '  dsh-todo-setup --default-backups  恢复默认根目录和 20 份保留策略',
    '  dsh-todo-setup --show [--json]',
    '',
    '写入仅属于当前用户的配置：~/.dsh/obsidian-todo.json（可用 DSH_OBSIDIAN_TODO_CONFIG 改位置）。',
    '--vault 是已存在的 Obsidian 库目录；只给 --vault 时用已设的默认名，未设置时为 DSH待办.md。',
    '--note 是相对库根的笔记路径（也可写绝对路径）；目标笔记必须已存在。',
    '--file 直接指定单篇笔记（相对路径按当前目录解析，存为绝对路径）。',
    '--gui 仅 Windows：用系统对话框选择，参数等价于 --vault/--note 或 --file；取消不改任何配置。',
    '--default-note <库内相对路径.md>  与 --vault 搭配，修改命令行默认名。',
    '备份选项可与目标同时设置；单独设置需要已有绑定。保留数为 0–1000，0 表示下次写入后不保留。',
    '--init 在目标笔记不存在时创建初始待办笔记；已有笔记不会被覆盖。',
    '重新运行本命令并给新路径即可改绑；--show 查看当前解析结果且不写任何文件。',
    '校验或初始化失败时不会写入/改动用户配置；配置在重启 DSH 后生效。',
  ].join('\n');
}

function parse(argv) {
  const out = { init: false, show: false, json: false, help: false, gui: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--init') out.init = true;
    else if (a === '--show') out.show = true;
    else if (a === '--json') out.json = true;
    else if (a === '--gui') out.gui = true;
    else if (a === '--default-backups') out.resetBackups = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (['--vault', '--note', '--file', '--default-note', '--backup-dir', '--backup-retention'].includes(a)) {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`${a} 需要一个值`);
      out[a.slice(2)] = argv[++i];
    } else throw new Error(`未知参数：${a}`);
  }
  return out;
}

async function main() {
  try {
    const a = parse(process.argv.slice(2));
    if (a.help) { console.log(usage()); return 0; }
    const hasTarget = [a.vault, a.file, a.note, a['default-note']].some((v) => v !== undefined);
    const hasPolicy = a['backup-dir'] !== undefined || a['backup-retention'] !== undefined || a.resetBackups;
    if (a.show) {
      if (hasTarget || hasPolicy || a.init || a.gui) throw new Error('--show 只能与 --json 一起使用。');
      const saved = readUserConfig();
      const effective = resolveTodoConfig(saved);
      const location = effective.filePath ? backupLocation(effective.filePath, effective.backupDir) : null;
      const result = {
        ok: true, userConfigFile: resolveUserConfigPath(), exists: Object.keys(saved).length > 0,
        saved, envFile: process.env.DSH_OBSIDIAN_TODO_FILE?.trim() || null,
        configured: effective.configured, noteFile: effective.filePath,
        noteExists: Boolean(effective.filePath && fs.statSync(effective.filePath, { throwIfNoEntry: false })?.isFile()),
        noteKey: location?.noteKey ?? null, backupDirectory: location?.directory ?? null,
        backupRetention: effective.backupRetention,
      };
      if (a.json) console.log(JSON.stringify(result, null, 2));
      else {
        console.log(`配置文件：${result.userConfigFile}`);
        console.log(`用户配置：${result.exists ? '已保存' : '不存在（尚未 setup）'}`);
        if (result.envFile) console.log(`环境变量 DSH_OBSIDIAN_TODO_FILE：${result.envFile}`);
        console.log(`生效笔记：${result.noteFile ?? '未配置'}`);
        if (result.noteFile) {
          console.log(`文件状态：${result.noteExists ? '存在' : '不存在'}`);
          printPolicy(result);
        }
      }
      return 0;
    }
    if (a.gui && (hasTarget || hasPolicy || a.init)) {
      throw new Error('--gui 不能与 --vault/--note/--file/--default-note、--init 或备份参数一起使用。');
    }
    if (!a.gui && !hasTarget && !hasPolicy) { console.log(usage()); return 2; }
    const result = a.gui
      ? await bindFromPicker(runSetupGuiPicker)
      : await bindNote({
        vault: a.vault, file: a.file, note: a.note, defaultNote: a['default-note'], init: a.init,
        backupDir: a['backup-dir'], backupRetention: a['backup-retention'], resetBackups: a.resetBackups,
      });
    if (result.cancelled) {
      console.log(a.json ? JSON.stringify({ ok: true, cancelled: true }) : '已取消，未修改配置。');
      return 0;
    }
    const { effective: _resolved, ...output } = result;
    if (a.json) console.log(JSON.stringify({ ok: true, ...output }, null, 2));
    else {
      console.log(`已保存用户配置：${result.userConfigFile}`);
      console.log(`DSH 待办将使用：${result.noteFile}`);
      console.log(result.initialized ? '已创建初始待办笔记（--init）。' : '目标笔记已存在，未改动内容。');
      printPolicy(result);
      console.log('已有 Host 在重新加载后生效；profile 的显式配置优先。');
    }
    return 0;
  } catch (error) {
    console.error(isTodoError(error) ? `${error.code}: ${error.message}` : String(error?.message ?? error));
    return 1;
  }
}

function printPolicy(result) {
  console.log(`笔记标识：${result.noteKey}`);
  console.log(`备份分区：${result.backupDirectory}（保留 ${result.backupRetention} 份）`);
}

process.exitCode = await main();
