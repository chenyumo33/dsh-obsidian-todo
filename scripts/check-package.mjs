// Verify the actual npm file list, not just a whitelist in package.json.
// Invoke via npm run check:pack; no install, publication, or network access.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as api from 'dsh-obsidian-todo';
import * as host from 'dsh-obsidian-todo/host';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const paths = ['.', './host'].map((key) => path.resolve(root, pkg.exports[key].types));
const program = ts.createProgram(paths, {
  module: ts.ModuleKind.NodeNext, target: ts.ScriptTarget.ES2022, noEmit: true, strict: true,
});
const checker = program.getTypeChecker();
for (const [index, runtime] of [api, host].entries()) {
  const file = program.getSourceFile(paths[index]);
  const declared = checker.getExportsOfModule(checker.getSymbolAtLocation(file)).filter((item) => {
    const target = item.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(item) : item;
    return target.flags & ts.SymbolFlags.Value;
  }).map((item) => item.name);
  assert.deepEqual(declared.sort(), Object.keys(runtime).sort(), 'runtime/type export mismatch: ' + paths[index]);
  console.log(path.relative(root, paths[index]), declared.length, 'public values');
}

const [pack] = JSON.parse(execFileSync(process.execPath, [
  process.env.npm_execpath, 'pack', '--json', '--dry-run', '--ignore-scripts', '--offline',
], { cwd: root, encoding: 'utf8', windowsHide: true }));
const files = new Set(pack.files.map((entry) => entry.path));
assert.equal(pack.version, api.VERSION);
for (const file of [...Object.values(pkg.exports).flatMap((v) => typeof v === 'string' ? [v] : Object.values(v)),
  ...Object.values(pkg.bin), 'LICENSE', 'README.md', 'CHANGELOG.md', 'SECURITY.md', 'CONTRIBUTING.md']) {
  assert.ok(files.has(file.replace(/^\.\//, '')), 'entry missing from package: ' + file);
}
let checked = 0;
for (const file of files) {
  assert.ok(!/^(?:tests|scripts|node_modules|work|\.github)\//.test(file), 'development file in package: ' + file);
  if (!file.endsWith('.md')) continue;
  const content = await readFile(path.join(root, file), 'utf8');
  for (const [, link] of content.matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) {
    const target = path.posix.join(path.posix.dirname(file), decodeURIComponent(link));
    const included = files.has(target) || (target.endsWith('/') && [...files].some((x) => x.startsWith(target)));
    assert.ok(included, 'broken package link: ' + file + ' → ' + target);
    checked++;
  }
}
console.log(`${pack.name}@${pack.version}: ${files.size} files, ${checked} local links checked.`);
