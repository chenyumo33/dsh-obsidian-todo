import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../src/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('package manifest, bundle patch and built client artifact are consistent', async () => {
  const pkg = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'dsh-obsidian-todo');
  assert.equal(pkg.version, VERSION);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.bin['dsh-todo'], './src/cli/index.js');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.deepEqual(pkg.dsh.client.inject, [
    '@deepseek-ai/dsh-client-ui-slots',
    '@deepseek-ai/dsh-client-ui-sidebar',
    '@deepseek-ai/dsh-client-ui-sidebar-right',
  ]);
  const patch = await fs.readFile(path.join(ROOT, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /- insert:/);
  assert.match(patch, /name: dsh-obsidian-todo/);
  assert.match(patch, /vaultPath: ''/);
  assert.match(patch, /notePath: ''/);
  const cli = await fs.readFile(path.join(ROOT, 'src/cli/index.js'), 'utf8');
  assert.ok(cli.startsWith('#!/usr/bin/env node\n'));
  const stats = await fs.stat(path.join(ROOT, 'lib/client.js'));
  assert.ok(stats.size > 20_000);
});

test('built lib/client.js registers through __ModuleLoader__ and exports inject/apply', async () => {
  const code = await fs.readFile(path.join(ROOT, 'lib/client.js'), 'utf8');
  assert.match(code, /^\/\* Built by scripts\/build-client\.mjs/);
  assert.match(code, /window\.__ModuleLoader__\.load\(/);
  assert.equal(code.includes('process.env'), false);
  assert.equal(code.includes('require("react")') || code.includes("require('react')"), true);

  const styleElements = new Map();
  const fakeDocument = {
    getElementById(id) {
      return styleElements.get(id) ?? null;
    },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        id: '',
        textContent: '',
        attributes: {},
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        remove() {
          styleElements.delete(this.id);
        },
      };
    },
    head: {
      appendChild(element) {
        styleElements.set(element.id, element);
      },
    },
  };
  const loaded = [];
  const sandbox = {
    window: { __ModuleLoader__: { load(entry) { loaded.push(entry); } } },
    document: fakeDocument,
  };
  vm.runInNewContext(code, sandbox, { filename: 'lib/client.js' });
  assert.equal(loaded.length, 1);
  const entry = loaded[0];
  assert.equal(entry.id, 'dsh-obsidian-todo');
  assert.equal(typeof entry.factory, 'function');
  const reactStub = {
    useState() {},
    useEffect() {},
    useRef() {},
    useCallback() {},
    createElement() {},
    Fragment: Symbol('Fragment'),
  };
  const jsxRuntimeStub = {
    jsx(type, props) { return { type, props }; },
    jsxs(type, props) { return { type, props }; },
    Fragment: Symbol('Fragment'),
  };
  const exports = entry.factory((name) => {
    if (name === 'react') return reactStub;
    if (name === 'react/jsx-runtime') return jsxRuntimeStub;
    throw new Error(`unexpected external module: ${name}`);
  });
  assert.equal(typeof exports.apply, 'function');
  assert.equal(Array.isArray(exports.inject), true);
  assert.deepEqual(Array.from(exports.inject), ['slots', 'sidebarRightTabs', 'sidebarRight']);

  const contributions = [];
  const effects = [];
  const disposers = [];
  const openedTabs = [];
  const fakeContext = {
    effect(fn, label) {
      effects.push(label);
      const dispose = fn();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
    slots: {
      inject(name, callback) {
        return callback();
      },
      register(options, component) {
        contributions.push({ kind: 'slot', options, component });
        return () => {};
      },
    },
    sidebarRightTabs: {
      register(definition) {
        contributions.push({ kind: 'tab', definition });
        return () => {};
      },
    },
    sidebarRight: {
      openTab(kind) {
        openedTabs.push(kind);
      },
    },
  };
  exports.apply(fakeContext);
  const tab = contributions.find((item) => item.kind === 'tab');
  assert.ok(tab);
  assert.equal(tab.definition.id, 'dsh-obsidian-todo/panel');
  assert.equal(tab.definition.kind, 'obsidianTodo');
  assert.equal(tab.definition.priority, 'extension');
  assert.equal(typeof tab.definition.title, 'function');
  assert.equal(tab.definition.guide.length, 1);

  const pane = contributions.find((item) => item.kind === 'slot' && item.options.name === 'sidebar.right.pane.tab');
  assert.ok(pane);
  assert.equal(pane.options.key, tab.definition.id);
  assert.equal(typeof pane.component, 'function');
  const footer = contributions.find((item) => item.kind === 'slot' && item.options.name === 'sidebar.footer.action');
  assert.ok(footer);
  assert.equal(footer.options.id, 'dsh-obsidian-todo');
  assert.equal(footer.options.label, '待办');
  assert.equal(typeof footer.component, 'function');
  assert.ok(styleElements.has('dsh-obsidian-todo-client-style'));
  assert.match(styleElements.get('dsh-obsidian-todo-client-style').textContent, /--dsw-alias-bg-base/);
  assert.ok(effects.includes('dsh-obsidian-todo: tab type'));
  assert.ok(effects.includes('dsh-obsidian-todo: right sidebar panel'));
  assert.ok(effects.includes('dsh-obsidian-todo: sidebar entry'));

  // Footer component opens the right-sidebar tab by kind and renders a compact label.
  const footerTree = footer.component({ wide: true });
  const children = footerTree.props.children.filter(Boolean);
  assert.equal(children.length, 2);
  assert.equal(children[1].props.children, '待办');
  footerTree.props.onClick();
  assert.deepEqual(openedTabs, ['obsidianTodo']);
  for (const dispose of disposers) dispose();
  // The style is owned by the plugin effect and removed on disposal.
  assert.equal(styleElements.has('dsh-obsidian-todo-client-style'), false);
});

test('DSH auth uses the 0.3 WebServer admission, not the removed requestRejection API', async () => {
  const host = await fs.readFile(path.join(ROOT, 'src/host/index.js'), 'utf8');
  const api = await fs.readFile(path.join(ROOT, 'src/host/api.js'), 'utf8');
  assert.match(host, /export const inject = \['webServer'\]/);
  assert.match(host, /auth: 'required'/);
  assert.match(host, /kind: 'prefix'/);
  assert.match(host, /ctx\.webServer\.register/);
  assert.equal(/\.requestRejection\s*\(/.test(host + api), false);
  assert.match(api, /webserver\/authorize/);
});
