// A real DOM/React smoke test for CI. Chrome only sees a temporary local
// page, synthetic responses and a disposable profile; never a running DSH.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const chrome = process.env.CHROME_PATH || (process.platform === 'win32'
  ? path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe')
  : 'google-chrome');
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dot-panel-'));
try {
  await build({
    stdin: { resolveDir: root, contents: `
      import * as react from 'react';
      import * as jsx from 'react/jsx-runtime';
      import { createRoot } from 'react-dom/client';
      let pane;
      window.__ModuleLoader__ = {
        load(entry) {
          const plugin = entry.factory((key) => ({ react, 'react/jsx-runtime': jsx })[key]);
          plugin.apply({
            effect: (fn) => fn(),
            sidebarRightTabs: { register() {} },
            slots: { inject: (_, fn) => fn(), register(slot, fn) {
              if (slot.name === 'sidebar.right.pane.tab') pane = fn;
            } },
          });
        },
      };
      window.fetch = async (url) => {
        if (url !== '/dsh-obsidian-todo/list') throw Error('unexpected request');
        return { ok: true, json: async () => ({
          ok: true, bindingId: 'fixture', noteKey: 'local-only', noteName: 'test'.repeat(25),
          revision: 'a'.repeat(64), tasks: [], duplicateIds: [], issues: [],
        }) };
      };
      window.mount = () => createRoot(document.getElementById('panel')).render(react.createElement(pane));
    ` },
    define: { 'process.env.NODE_ENV': '"production"' },
    bundle: true, platform: 'browser', outfile: path.join(dir, 'shell.js'),
  });
  await fs.copyFile(path.join(root, 'lib/client.js'), path.join(dir, 'client.js'));
  const file = path.join(dir, 'index.html');
  await fs.writeFile(file, `<!doctype html><meta charset="utf-8">
    <body data-check="loading"><div style="width:280px;height:760px" id="panel"></div>
    <script src="shell.js"></script><script src="client.js"></script>
    <script>
      mount();
      const result = (message) => { document.body.dataset.check = message; };
      const probe = setInterval(() => {
        const tabs = document.querySelectorAll('[role="tab"]');
        if (tabs.length !== 3) return;
        clearInterval(probe);
        const list = document.querySelector('.dot-panel');
        if (list.scrollWidth > list.clientWidth + 1) return result('overflow');
        const button = getComputedStyle(document.querySelector('.dot-quick .dot-btn-primary'));
        const lum = (color) => color.match(/[0-9]+/g).slice(0,3)
          .map((n) => n / 255).map((x) => x <= .04045 ? x / 12.92 : ((x+.055)/1.055)**2.4)
          .reduce((sum,x,i) => sum + x * [.2126,.7152,.0722][i], 0);
        const fg = lum(button.color), bg = lum(button.backgroundColor);
        if ((Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05) < 4.5) return result('contrast');
        tabs[0].focus();
        tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        setTimeout(() => {
          const selected = document.querySelector('[role="tab"][aria-selected="true"]');
          const pane = document.querySelector('[role="tabpanel"]');
          result(selected === tabs[2] && selected === document.activeElement &&
            pane?.getAttribute('aria-labelledby') === selected.id ? 'ok' : 'keyboard');
        }, 100);
      }, 50);
    </script>`);
  const { stdout } = await promisify(execFile)(chrome, [
    '--headless', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-sync', '--user-data-dir=' + path.join(dir, 'profile'), '--virtual-time-budget=3000',
    '--dump-dom', pathToFileURL(file).href,
  ], { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
  assert.equal(stdout.match(/<body data-check="([^"]+)"/)?.[1], 'ok');
  console.log('Panel browser smoke: layout, primary contrast, keyboard and ARIA passed.');
} finally {
  assert.equal(path.dirname(await fs.realpath(dir)), await fs.realpath(os.tmpdir()));
  assert.ok(path.basename(dir).startsWith('dot-panel-'));
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
