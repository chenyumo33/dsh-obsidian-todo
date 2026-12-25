import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let esbuild;
try {
  esbuild = await import('esbuild');
} catch {
  console.error('缺少构建依赖 esbuild。请先在仓库根目录运行 npm install。');
  process.exit(1);
}

const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const entry = path.join(root, 'src/client/index.tsx');
const outfile = path.join(root, 'lib/client.js');

const result = await esbuild.build({
  absWorkingDir: root,
  entryPoints: [entry],
  outfile,
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'automatic',
  charset: 'utf8',
  legalComments: 'none',
  minify: false,
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
  logLevel: 'warning',
});

const code = result.outputFiles[0].text;
const wrapped = [
  '/* Built by scripts/build-client.mjs. Do not edit lib/client.js directly; edit src/client/. */',
  'window.__ModuleLoader__.load({',
  `  id: ${JSON.stringify(pkg.name)},`,
  '  factory: function (require) {',
  '    var module = { exports: {} };',
  '    var exports = module.exports;',
  '    (function (module, exports, require) {',
  code,
  '    })(module, exports, require);',
  '    return module.exports;',
  '  }',
  '});',
  '',
].join('\n');

await fs.mkdir(path.dirname(outfile), { recursive: true });
await fs.writeFile(outfile, wrapped, 'utf8');
console.log(`built ${path.relative(root, outfile)} (${Buffer.byteLength(wrapped, 'utf8')} bytes)`);
