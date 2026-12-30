import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { ErrorCodes, TodoError } from './errors.js';

/**
 * Resolve existing parent links as well as an existing file. A new note
 * under a junction must have the same identity before and after --init.
 * A dangling link is not a missing directory that we may freely create.
 */
export function canonicalPath(value) {
  let current = path.resolve(value);
  const missing = [];
  for (;;) {
    try {
      const resolved = realpathSync.native(current);
      return path.join(resolved, ...missing);
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        throw new TodoError(ErrorCodes.IO_ERROR, '路径无法解析，请检查目录和访问权限。', {}, error);
      }
      if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw new TodoError(ErrorCodes.VALIDATION_ERROR, '路径包含失效的文件或目录链接。');
      }
      const parent = path.dirname(current);
      if (parent === current) throw new TodoError(ErrorCodes.NOT_FOUND, '文件所在的卷不存在。');
      missing.unshift(path.basename(current));
      current = parent;
    }
  }
}

export function insideDirectory(directory, target) {
  const rel = path.relative(directory, target);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}
