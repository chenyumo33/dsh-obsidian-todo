import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Open the Windows folder/file picker (setup-gui.ps1) and return its JSON
 * choice: {cancelled:true} | {vault, create:true} | {vault, note} | {file}.
 * Shared by the `--gui` CLI flag and the DSH host `/setup` endpoint.
 */
export function runSetupGuiPicker(initialVault) {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('图形选择目前只支持 Windows（使用系统文件夹/文件对话框）。'));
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
