#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { initTodoFile, readTodoFile } from '../core/store.js';
import { isTodoError } from '../core/errors.js';
import { resolveTodoConfig, resolveUserPath } from '../config.js';
import { readUserConfig, resolveUserConfigPath, writeUserConfig } from '../user-config.js';
import { VERSION } from '../version.js';

function usage() {
  return [
    `dsh-todo-setup ${VERSION} — 配置 dsh-obsidian-todo 使用哪一篇 Obsidian 笔记`,
    '',
    '用法：',
    '  dsh-todo-setup --vault "<Obsidian 库根目录>" [--note "<库内相对路径.md>"] [--init]',
    '  dsh-todo-setup --file "<待办笔记路径.md>" [--init]',
    '  dsh-todo-setup --gui            （Windows）弹出对话框：先选库目录，再选已有笔记或新建 DSH待办.md',
    '  dsh-todo-setup --show',
    '',
    '写入仅属于当前用户的配置：~/.dsh/obsidian-todo.json（可用 DSH_OBSIDIAN_TODO_CONFIG 改位置）。',
    '--vault 是已存在的 Obsidian 库目录；只给 --vault 时重置为库内 DSH待办.md。',
    '--note 是相对库根的笔记路径（也可写绝对路径）；目标笔记必须已存在。',
    '--file 直接指定单篇笔记（相对路径按当前目录解析，存为绝对路径）。',
    '--gui 仅 Windows：用系统对话框选择，参数等价于 --vault/--note 或 --file；取消不改任何配置。',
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
    else if (a === '--help' || a === '-h') out.help = true;
    else if (['--vault', '--note', '--file', '--default-note'].includes(a)) {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`${a} 需要一个值`);
      out[a.slice(2)] = argv[++i];
    } else throw new Error(`未知参数：${a}`);
  }
  return out;
}

function nonEmpty(value, flag) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${flag} 不能为空`);
  return value.trim();
}

function statOrNull(target) {
  try {
    return fs.statSync(target);
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Open the Windows folder/file picker (src/cli/setup-gui.ps1) and return its
 * JSON choice: {cancelled:true} | {vault, create:true} | {vault, note} | {file}.
 */
function runGuiPicker(initialVault) {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('--gui 目前只支持 Windows（使用系统文件夹/文件对话框）。'));
  }
  const script = fileURLToPath(new URL('./setup-gui.ps1', import.meta.url));
  const args = ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script];
  if (initialVault) args.push(initialVault);
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn('powershell.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      reject(new Error(`无法启动图形选择对话框（powershell.exe）：${errorText(error)}`));
      return;
    }
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.once('error', (error) => reject(new Error(`无法启动图形选择对话框（powershell.exe）：${errorText(error)}`)));
    child.once('close', (code) => {
      const stdout = Buffer.concat(out).toString('utf8').trim();
      const stderr = Buffer.concat(err).toString('utf8').trim();
      if (code !== 0) {
        reject(new Error(stderr || `图形选择对话框退出码 ${code}`));
        return;
      }
      const line = stdout.split(/\r?\n/).map((value) => value.trim()).filter(Boolean).pop();
      let parsed;
      try {
        parsed = JSON.parse(line ?? '');
      } catch {
        reject(new Error(`图形选择对话框输出无法解析：${stdout.slice(0, 200)}`));
        return;
      }
      if (!parsed || typeof parsed !== 'object') {
        reject(new Error('图形选择对话框输出无效。'));
        return;
      }
      if (parsed.cancelled === true) { resolve({ cancelled: true }); return; }
      if (typeof parsed.file === 'string' && parsed.file.trim() !== '') { resolve({ file: parsed.file }); return; }
      if (typeof parsed.vault === 'string' && parsed.vault.trim() !== '') {
        if (parsed.create === true) { resolve({ vault: parsed.vault, create: true }); return; }
        if (typeof parsed.note === 'string' && parsed.note.trim() !== '') {
          resolve({ vault: parsed.vault, note: parsed.note });
          return;
        }
      }
      reject(new Error('图形选择对话框返回了不完整的选择。'));
    });
  });
}

async function main() {
  try {
    const a = parse(process.argv.slice(2));
    const cwd = process.cwd();
    if (a.help) { console.log(usage()); return 0; }
    if (a.gui) {
      if (a.show) throw new Error('--gui 不能与 --show 一起使用。');
      if (a.vault !== undefined || a.file !== undefined || a.note !== undefined || a['default-note'] !== undefined) {
        throw new Error('--gui 不能与 --vault/--note/--file/--default-note 一起使用。');
      }
      const before = readUserConfig();
      const picked = await runGuiPicker(typeof before.vaultPath === 'string' ? before.vaultPath : undefined);
      if (picked.cancelled) {
        if (a.json) console.log(JSON.stringify({ ok: true, cancelled: true }));
        else console.log('已取消，未修改配置。');
        return 0;
      }
      if (typeof picked.file === 'string') {
        a.file = picked.file;
      } else {
        a.vault = picked.vault;
        if (picked.create === true) a.init = true;
        else a.note = picked.note;
      }
    }
    if (a.show) {
      const saved = readUserConfig();
      const envFile = typeof process.env.DSH_OBSIDIAN_TODO_FILE === 'string' && process.env.DSH_OBSIDIAN_TODO_FILE.trim() !== ''
        ? process.env.DSH_OBSIDIAN_TODO_FILE.trim()
        : null;
      const effective = resolveTodoConfig(saved, process.env, cwd);
      const targetStat = effective.filePath ? statOrNull(effective.filePath) : null;
      const result = {
        ok: true,
        userConfigFile: resolveUserConfigPath(),
        exists: Object.keys(saved).length > 0,
        saved,
        envFile,
        configured: effective.configured,
        noteFile: effective.filePath,
        noteExists: Boolean(targetStat && targetStat.isFile()),
      };
      if (a.json) console.log(JSON.stringify(result, null, 2));
      else {
        console.log(`配置文件：${result.userConfigFile}`);
        console.log(`用户配置：${result.exists ? '已保存' : '不存在（尚未 setup）'}`);
        if (envFile) console.log(`环境变量 DSH_OBSIDIAN_TODO_FILE：${envFile}`);
        console.log(`生效笔记：${effective.filePath ?? '未配置'}`);
        if (effective.filePath) console.log(`文件状态：${result.noteExists ? '存在' : '不存在'}`);
        if (Object.keys(saved).length) console.log(JSON.stringify(saved, null, 2));
      }
      return 0;
    }
    if (!a.vault && !a.file && !a.note && !a['default-note']) { console.log(usage()); return 2; }
    if (a.vault !== undefined && a.file !== undefined) throw new Error('--vault 与 --file 只能二选一。');
    if (a.file !== undefined && a.note !== undefined) throw new Error('--note 只能与 --vault 搭配；--file 本身就是笔记路径。');
    if (a['default-note'] !== undefined && (a.vault === undefined || a.file !== undefined)) {
      throw new Error('--default-note 只能与 --vault 搭配使用。');
    }

    const prev = readUserConfig();
    const next = { ...prev };

    if (a.vault !== undefined) {
      const vaultAbs = resolveUserPath(nonEmpty(a.vault, '--vault'), cwd);
      const vaultStat = statOrNull(vaultAbs);
      if (!vaultStat || !vaultStat.isDirectory()) throw new Error(`Obsidian 库目录不存在或不是目录：${vaultAbs}`);
      next.vaultPath = vaultAbs;
    }
    if (a['default-note'] !== undefined) next.defaultNoteName = nonEmpty(a['default-note'], '--default-note');

    if (a.file !== undefined) {
      const fileAbs = resolveUserPath(nonEmpty(a.file, '--file'), cwd);
      next.notePath = fileAbs;
      delete next.vaultPath;
    } else if (a.note !== undefined) {
      const note = nonEmpty(a.note, '--note');
      if (path.isAbsolute(note) || note.startsWith('~')) {
        next.notePath = resolveUserPath(note, cwd);
      } else {
        if (typeof next.vaultPath !== 'string' || next.vaultPath.trim() === '') {
          throw new Error('使用相对 --note 时必须同时提供 --vault（或先用 --vault 绑定库根）。');
        }
        next.vaultPath = resolveUserPath(next.vaultPath, cwd);
        const resolved = path.resolve(next.vaultPath, note);
        const rel = path.relative(next.vaultPath, resolved);
        if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
          throw new Error(`--note 必须指向 Obsidian 库内的笔记：${note}`);
        }
        next.notePath = rel.split(path.sep).join('/');
      }
    } else if (a.vault !== undefined) {
      // `--vault` alone re-binds to the default note in that vault; an old
      // notePath from a previous binding must not leak into the new vault.
      next.notePath = typeof next.defaultNoteName === 'string' && next.defaultNoteName.trim() !== ''
        ? next.defaultNoteName.trim()
        : 'DSH待办.md';
    }

    const effective = resolveTodoConfig(next, {}, cwd);
    if (!effective.configured || !effective.filePath) throw new Error('配置没有指向任何笔记。请提供 --vault 或 --file。');
    const target = effective.filePath;
    const targetStat = statOrNull(target);
    let existed = false;
    let initialized = false;
    if (targetStat) {
      if (!targetStat.isFile()) throw new Error(`目标路径不是文件：${target}`);
      existed = true;
      try {
        await readTodoFile(target);
      } catch (error) {
        throw new Error(`目标笔记无法读取或格式不受支持：${isTodoError(error) ? `${error.code}: ${error.message}` : errorText(error)}`);
      }
      // --init never overwrites an existing note; binding an existing valid
      // note with --init is allowed and reported as existed.
    } else {
      if (!a.init) throw new Error(`目标笔记不存在：${target}\n请先创建该笔记，或加 --init 创建初始待办笔记（也会创建缺失的上级目录）。`);
      try {
        await initTodoFile(target);
        initialized = true;
      } catch (error) {
        if (error && error.code === 'ALREADY_EXISTS') existed = true;
        else throw error;
      }
    }

    // Only touch the user config after every path/format check and the
    // optional init succeeded, so a bad invocation never overwrites a good one.
    const savedPath = await writeUserConfig(next);
    const result = { ok: true, userConfigFile: savedPath, config: next, noteFile: target, existed, initialized };
    if (a.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`已保存用户配置：${savedPath}`);
      console.log(`DSH 待办将使用：${target}`);
      if (initialized) console.log('已创建初始待办笔记（--init）。');
      else console.log('目标笔记已存在，未改动内容（--init 不覆盖已有文件）。');
      console.log('重启 DSH 后生效（Host 在启动时读取配置）；以后重新运行本命令即可改绑另一篇笔记。');
    }
    return 0;
  } catch (e) {
    console.error(isTodoError(e) ? `${e.code}: ${e.message}` : errorText(e));
    return 1;
  }
}
process.exitCode = await main();
