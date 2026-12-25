import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function makeTempDir(prefix = 'dsh-todo-test-') {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

export async function cleanupDir(dir) {
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 30 });
}

export async function waitFor(predicate, { timeout = 3000, interval = 25 } = {}) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw lastError ?? new Error('waitFor timed out');
}

export async function readText(file) {
  return fs.readFile(file, 'utf8');
}

export const FIXED_NOW = new Date(2026, 0, 31, 9, 30, 0);

export function sampleNote() {
  return [
    '# 我的待办',
    '',
    '## 待办',
    '',
    '- [ ] 写周报 ⏫ ⏳ 2026-01-31 📅 2026-02-02 ^td-20260131-aaaaaa',
    '  整理本周完成事项。',
    '  - 数据来自项目周报',
    '',
    '- [x] 买牛奶 🔼 ✅ 2026-01-31 ^td-20260131-bbbbbb',
    '  低脂的。',
    '',
    '## 归档',
    '',
    '<!-- dsh-todo:archive:start -->',
    '- [x] 已归档任务 ✅ 2026-01-30 ^td-20260130-cccccc',
    '<!-- dsh-todo:archive:end -->',
    '',
  ].join('\n');
}
