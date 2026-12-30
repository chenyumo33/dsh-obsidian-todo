import { ErrorCodes, TodoError } from './errors.js';

/**
 * Lines that contain examples rather than document structure. Keep the
 * original line numbers/offsets: this is a mask, not a Markdown rewrite.
 * Only an initial YAML header, fenced blocks and standalone multiline
 * comments are special here. Inline backticks do not start a code block.
 * @param {{ text: string }[]} lines
 * @returns {Set<number>}
 */
export function literalLines(lines) {
  const hidden = new Set();
  let end = null;
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].text;
    if (end) {
      hidden.add(i);
      if (end.test(line)) end = null;
      continue;
    }
    if (i === 0 && /^---[ \t]*$/.test(line)) {
      end = /^(?:---|\.\.\.)[ \t]*$/;
    } else {
      const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
      if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
        // A shorter run, a different delimiter, or text is not a closer.
        end = new RegExp('^ {0,3}' + fence[1][0] + '{' + fence[1].length + ',}[ \\t]*$');
      } else if (/^ {0,3}<!--/.test(line) && !line.includes('-->', line.indexOf('<!--') + 4)) {
        end = /-->/;
      } else if (/^ {0,3}%%/.test(line) && !line.includes('%%', line.indexOf('%%') + 2)) {
        end = /%%/;
      }
    }
    if (end) {
      start = i;
      hidden.add(i);
    }
  }
  if (end) {
    throw new TodoError(
      ErrorCodes.MALFORMED_DOCUMENT,
      `第 ${start + 1} 行开始的属性区、代码块或注释尚未闭合。请先补上结束标记。`,
      { line: start + 1 },
    );
  }
  return hidden;
}
