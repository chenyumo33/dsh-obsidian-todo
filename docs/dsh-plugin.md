# DSH 插件接入说明（Host + Client）

本文面向想把 `dsh-obsidian-todo` 装进 DeepSeek Harness（DSH）的人，说明它用了哪些扩展点、如何配置、每个接口做什么。插件现为 **v0.3.0**；Windows 11 + DSH Desktop 0.3.0-rc.5 已完成真实安装、重启、右侧栏读写、外部同步、自动补 ID 与日记投影验收；2026-12-28 升级到 DSH Desktop 0.4.0-rc.1 后复核了加载（Host 路由已注册并受 WebServer 准入保护、侧栏底部「待办」入口可见），未在该版本逐项重跑面板读写交互。

> **版本基线**：Host/Client API 结论来自 DSH `0.3.0-rc.5` 安装包内的源码/README 只读核对（`@deepseek-ai/dsh-host-webserver`、`dsh-client-ui-sidebar-right`、`dsh-client-ui-sidebar`、`dsh-client-ui-schedule`、`dsh-client-ui-react`、`dsh-client-connection`、`dsh-api-gateway` 及升级指南）。2026-12-28 在 `0.4.0-rc.1` 安装包内复核：`dsh-host-webserver` 仍有 `register(route)`，`dsh-client-ui-sidebar-right` 客户端产物仍含 `sidebarRightTabs` / `sidebar.right.pane.tab`，`dsh-client-ui-sidebar` 仍含 `sidebar.footer.action`。

## 目录

- [组成与构建](#组成与构建)
- [Host 鉴权：与旧资料不同的关键点](#host-鉴权与旧资料不同的关键点)
- [配置](#配置)
- [HTTP 接口](#http-接口)
- [错误格式与状态码](#错误格式与状态码)
- [Client 扩展点与界面](#client-扩展点与界面)
- [在 DSH 中安装](#在-dsh-中安装)
- [重载、停用与卸载](#重载停用与卸载)
- [故障排查](#故障排查)
- [人工验收清单](#人工验收清单)

## 组成与构建

`package.json` 中的 DSH 声明：

```json
{
  "name": "dsh-obsidian-todo",
  "main": "./src/index.js",
  "exports": {
    ".": { "types": "./src/index.d.ts", "default": "./src/index.js" },
    "./host": "./src/host/index.js",
    "./client": "./lib/client.js",
    "./cordis.patch.yml": "./cordis.patch.yml"
  },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "inject": [
        "@deepseek-ai/dsh-client-ui-slots",
        "@deepseek-ai/dsh-client-ui-sidebar",
        "@deepseek-ai/dsh-client-ui-sidebar-right"
      ]
    }
  },
  "engines": { "node": ">=22", "dsh": ">=0.3.0-rc.5 <0.4.0" }
}
```

- Host 插件源文件是 `src/host/index.js`（`export const name/inject`, `export function apply`，同时提供 default 对象）；包根入口 `src/index.js` 在核心 API 之外重新导出 `apply`、`inject`、`name`，因此 `cordis.patch.yml` 里的 `name: dsh-obsidian-todo` 经包根加载时能直接拿到 Cordis 插件导出。也可以显式从 `dsh-obsidian-todo/host` 加载。
- Client 入口 `lib/client.js` 是提交在仓库中的构建产物，由 `npm run build` 用 esbuild 从 `src/client/index.tsx` 打包，外层格式为：

  ```js
  window.__ModuleLoader__.load({
    id: "dsh-obsidian-todo",
    factory: function (require) {
      var module = { exports: {} };
      // esbuild CJS bundle：external 仅 react / react-dom / react / jsx-runtime
      return module.exports; // { apply, inject, default }
    }
  });
  ```

  这里 `require('react')` 与 `require('react/jsx-runtime')` 由 DSH 共享模块表回答（0.3 的 `@deepseek-ai/dsh-client-ui-react` 提供），bundle 不携带第二份 React。
- `cordis.patch.yml` 是 bundle 插入清单，里面只有 `dsh-obsidian-todo` 一行与配置项，不含任何真实用户路径。

## Host 鉴权：与旧资料不同的关键点

旧版第三方插件资料常说「用 `ctx.get('connection').requestRejection(request)` 自己鉴权」。**在 0.3.0-rc.5 上这条路已不存在**：安装包内的 `docs/upgrade-guide/v0.2.2-rc.2/connection-page-peer/guide.zh.md` 写明 Connection 移除了 `requestRejection`、`BrowserAuth`、`peer(id)` 等，改为路由由 WebServer 统一准入；`dsh-host-webserver/src/index.ts` 中 `WebRoute.auth` 默认 `'required'`，在调用 handler 前：

1. 触发 `webserver/authorize(request, policy)`；
2. Connection 的监听器检查 Host/Origin fence（不信任的 authority 返回 403）；
3. 已注册的认证 provider（Token 或 Desktop 等）验证凭据；成功后传入 `peer`，失败返回 401/503；
4. 只有允许后才进入 handler。

所以本插件的 Host 路由显式写：

```js
ctx.webServer.register({
  kind: 'prefix',
  path: '/dsh-obsidian-todo',
  auth: 'required',
  handler: createTodoApi({ ... }),
})
```

插件不读取/记录/转发浏览器 Cookie 或 token，也不接收客户端传入的文件路径。**不要**把 `createTodoApi()` 直接挂到无鉴权的独立 HTTP 服务上并暴露到网络；它只设计为挂在 DSH 已准入的 WebServer 后面。当前测试使用 `http.createServer(createTodoApi(...))` 仅为本机回环验证，不经过 DSH 登录态。

## 配置

**推荐普通用户使用用户级配置文件**，不要修改 npm 包内的 `cordis.patch.yml`（更新会被覆盖）。在仓库或解压后的包目录执行（`npm link`/`npm install -g` 后可用短命令 `dsh-todo-setup`，否则用 `node src/cli/setup.js`）：

```bash
node src/cli/setup.js --vault "<Obsidian 库根目录>" --note "待办/我的待办.md" --init
node src/cli/setup.js --show
```

它原子写入 `~/.dsh/obsidian-todo.json`（默认 Windows `C:\Users\<你>\.dsh\obsidian-todo.json`，可用 `DSH_OBSIDIAN_TODO_CONFIG` 改路径）：

```json
{
  "vaultPath": "D:/Notes/MyVault",
  "notePath": "待办/我的待办.md"
}
```

- `--vault` 必须是已存在的库根目录；`--note` 是相对库内的笔记路径（也可是绝对路径），相对 `--note` 必须留在库内。
- 只给 `--vault` 时重置为该库的默认笔记 `defaultNoteName`（默认 `DSH待办.md`），不会沿用上一次别的库的 `notePath`。
- `--file "<路径>"` 可直接指定单篇笔记（相对路径按当前目录解析，保存为绝对路径并移除 `vaultPath`）。
- Windows 图形选择：`dsh-todo-setup --gui`（或 `node src/cli/setup.js --gui`，已安装时 `dsh plugin --profile desktop exec dsh-todo-setup --gui`）弹出文件夹/文件对话框：先选库根目录，再选已有 `.md`；取消选文件时可选择在库里新建 `DSH待办.md`；取消不改任何配置。
- 目标笔记必须已存在，否则加 `--init`：不存在则创建初始待办（含缺失上级目录），已存在则**不覆盖**并直接绑定。
- 校验失败（目录不存在、笔记不存在/不是文件/编码格式不受支持、`--vault` 与 `--file` 同用等）以退出码 1 结束，**不会写入或改动已有配置**；重新运行 setup 即改绑；`--show` 打印配置文件、保存的字段、生效笔记及其是否存在。
- DSH Host 启动时读取该文件；仓库/压缩包中自带的 `cordis.patch.yml` 是空占位，**不含任何真实路径**。用户配置不在 Git 仓库里，更新包不会丢。

解析由 `src/config.js` 的 `resolveTodoConfig(config, env, cwd)` 完成；Host 先读用户配置，再逐键合并 bundle/profile 的显式配置（非空字符串、非 `null` 才覆盖；空字符串/空白字符串忽略），然后按以下优先级选文件：

1. `config.notePath`（显式笔记路径；绝对路径，或相对 `vaultPath`/cwd）——用户配置里的 `notePath` 非空时，环境变量不会覆盖它；
2. 环境变量 `DSH_OBSIDIAN_TODO_FILE`（同样规则；仅 `notePath` 为空时生效，优先于 `vaultPath` 默认文件名）；
3. 仅 `config.vaultPath` → `vaultPath` + `config.defaultNoteName`（默认 `DSH待办.md`）。

如果三者为空 → `configured: false`，插件仍加载，`/health` 返回 `configured:false`，其他接口返回 503 `NOT_CONFIGURED`。

| 配置键 | 默认 | 说明 |
|---|---|---|
| `vaultPath` | `''` | Obsidian 库根目录；支持 `~` 展开；相对路径相对 DSH 进程 cwd |
| `notePath` | `''` | 待办笔记路径；绝对或相对 `vaultPath`（无 vaultPath 时相对 cwd） |
| `defaultNoteName` | `DSH待办.md` | 仅配置 vaultPath 时使用 |
| `backupDir` | 空（自动） | 空则用待办笔记同级 `.dsh-todo-backups/<文件名>-<路径哈希>/` |
| `backupRetention` | `20` | 保留最近 N 份备份；`0` 表示写入成功后清空备份（写入仍成功，但之后无法 `undo`，见下） |
| `maxBodyBytes` | `262144` | POST JSON 体积上限（字节）；≥1024 才生效 |

> 实现上每次写入仍会先创建临时备份以便原子写失败时回滚，但 `backupRetention: 0` 会在写入成功后清空所有备份，因此之后无法通过 `undo` 撤销。建议保留默认值 20；需要撤销能力就不要设为 0。

`cordis.patch.yml` 默认：

```yaml
- insert:
    - id: dsh-obsidian-todo
      name: dsh-obsidian-todo
      config:
        vaultPath: ''
        notePath: ''
        backupRetention: 20
```

高级部署才需要动 `config`：非空显式值覆盖用户配置。普通使用只需 `dsh-todo-setup`；不要把真实路径提交回本项目。

## HTTP 接口

全部位于 DSH 同源前缀 `/dsh-obsidian-todo`，JSON UTF-8；响应带 `cache-control: no-store`、`x-content-type-options: nosniff`。客户端用相对 URL `fetch('/dsh-obsidian-todo/...', { credentials: 'same-origin' })`，不硬编码主机/端口。

### `GET /health`

永远 200（只要插件在运行），不泄露路径：

```json
{
  "ok": true,
  "name": "dsh-obsidian-todo",
  "version": "0.3.0",
  "configured": true,
  "exists": true,
  "healthy": true,
  "revision": "<sha256 hex>",
  "mtimeMs": 1790000000000,
  "size": 1234,
  "noteName": "我的待办"
}
```

文件不存在时 `configured:true, exists:false, healthy:false`；文件存在但不可读/格式不支持时 `configured:true, exists:true, healthy:false, error:{code,message}`。

### `GET /list`

```json
{
  "ok": true,
  "revision": "<sha256 hex>",
  "mtimeMs": 1790000000000,
  "size": 1234,
  "noteName": "我的待办",
  "tasks": [
    {
      "id": "td-20260131-abc123",
      "title": "写周报",
      "detail": "整理本周完成事项。\n- 数据来自项目周报",
      "completed": false,
      "priority": "high",
      "created": null,
      "start": null,
      "scheduled": "2026-01-31",
      "due": "2026-02-02",
      "done": null,
      "cancelled": null,
      "archived": false
    }
  ],
  "archivedCount": 1,
  "issues": [],
  "duplicateIds": [],
  "counts": { "total": 1, "open": 1, "completed": 0 }
}
```

`tasks` 是活动区的全部任务（含已完成），归档任务不返回详情，只给 `archivedCount`。`issues` 报告缺失/重复 id。`revision` 是后续写操作的 `baseRevision`。

### 写操作共同规则

- `POST`，`Content-Type: application/json`；body 必须是 JSON 对象，≤ `maxBodyBytes`。
- 必须携带 `baseRevision`（字符串，来自最近一次 `/list` 或写操作返回的 `revision`）。过期 → 409 `CONFLICT`，文件不变。
- 成功响应都返回新快照及 `changed`、`task`：

  ```json
  {
    "ok": true, "changed": true, "task": { "...": "..." },
    "revision": "<new sha256>", "mtimeMs": 1790000000000, "size": 1290,
    "noteName": "我的待办", "tasks": [], "archivedCount": 0,
    "issues": [], "duplicateIds": [], "counts": { "total": 0, "open": 0, "completed": 0 }
  }
  ```

### `POST /create`

```json
{
  "baseRevision": "<revision>",
  "title": "买牛奶",
  "detail": "低脂的",
  "scheduled": "2026-01-31",
  "due": "2026-02-01",
  "priority": "high"
}
```

也接受 `created/start/completed/done/cancelled`；不接受未知字段（400）。`title` 不能为空、不能带换行或保留元数据 emoji。

### `POST /update`

```json
{
  "id": "td-20260131-abc123",
  "baseRevision": "<revision>",
  "patch": {
    "title": "买低脂牛奶",
    "detail": "新的详情",
    "scheduled": null,
    "due": "2026-02-03",
    "priority": "highest"
  }
}
```

`patch` 允许字段同核心；`null`/`''` 清空日期或优先级；`patch` 为空对象是合法 no-op（`changed:false`）。不允许修改 `id`、未知字段。`completed` 的修改也可通过 patch 完成，但 UI 使用 `/toggle`。

### `POST /toggle`

```json
{ "id": "td-20260131-abc123", "baseRevision": "<revision>", "completed": true }
```

省略 `completed` 时翻转当前状态。设置 true 时若原未完成且无 `done`，写入本地今天；设置 false 时清空 `done`（除非显式另传，HTTP 接口不接受额外 `done` 参数，使用 `/update` 可显式控制）。

### `POST /delete`

```json
{ "id": "td-20260131-abc123", "baseRevision": "<revision>" }
```

软删除：移入归档区并标记完成。响应中 `task.archived === true`、`tasks` 不再含该任务。

### `POST /undo`

```json
{ "baseRevision": "<revision>" }
```

按备份链撤销最近一次可匹配写入（通常是刚才的 `/delete`，也可能是上一条因冲突提示后再次尝试的写入）。返回：

```json
{
  "ok": true, "changed": true, "task": null, "undoneFrom": "<old revision>",
  "revision": "<restored sha256>", "mtimeMs": 1790000000000, "size": 1234,
  "noteName": "我的待办", "tasks": [], "archivedCount": 0, "issues": [], "duplicateIds": [],
  "counts": { "total": 0, "open": 0, "completed": 0 }
}
```

外部修改之后可能返回 409 `CONFLICT`；没有备份返回 409 `UNDO_UNAVAILABLE`。

### `POST /sync`

```json
{ "baseRevision": "<revision>" }
```

为缺失/重复 id 的任务分配新 id（首条重复保留），仅重写受影响的任务行。响应额外带 `assignments: [{line, oldId, newId, archived}]`。

### `POST /setup`

```json
{}
```

在面板里点「选择 Obsidian 笔记…」/「更换笔记…」时调用：宿主运行 `src/cli/setup-gui.ps1` 弹出系统对话框（Windows），校验选择并写入 `~/.dsh/obsidian-todo.json`，然后当前 Host 实例立即切换到新笔记，**不需要重启 DSH**。响应：

```json
{ "ok": true, "cancelled": false, "configured": true, "noteName": "我的待办" }
```

取消时返回 `{ "ok": true, "cancelled": true, ... }` 且状态不变。没有 `setup` 回调的嵌入/测试调用方会得到 503 `NOT_CONFIGURED`；如果 profile 的 bundle 配置里显式写了 `vaultPath` / `notePath`，返回 400 并提示先清空 profile 覆盖（命令行改绑）。不返回任何绝对路径。

## 错误格式与状态码

```json
{ "ok": false, "error": { "code": "CONFLICT", "message": "…", "details": { "expected": "…", "actual": "…" } } }
```

| HTTP | code 示例 | 触发 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | 非 JSON、空 body、数组 body、未知字段、标题/日期/优先级非法、缺 `baseRevision` |
| 404 | `NOT_FOUND` | 文件不存在、任务 id 不存在、归档任务当活动任务改、未知接口前缀 |
| 405 | `METHOD_NOT_ALLOWED` | 已知路径的方法不对；响应带 `Allow` |
| 409 | `CONFLICT` / `DUPLICATE_ID` / `UNDO_UNAVAILABLE` / `ALREADY_EXISTS` | 修订号过期、重复 id、无法撤销 |
| 413 | `PAYLOAD_TOO_LARGE` | body 超过 `maxBodyBytes` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 非 `application/json` |
| 422 | `UNSUPPORTED_ENCODING` / `UNSUPPORTED_LINE_ENDING` / `MALFORMED_DOCUMENT` | 文件带 BOM/CRLF/非法 UTF-8、归档标记坏 |
| 423 | `LOCK_TIMEOUT` | 3 秒内拿不到同一文件的锁 |
| 500 | `IO_ERROR` | 未预期 I/O；响应不包含原始错误细节与路径 |
| 503 | `NOT_CONFIGURED` | 插件未配置 `vaultPath`/`notePath`/环境变量 |

`details` 经过过滤，不含 `filePath`、`backupPath`、`lockPath` 等本地路径。

## Client 扩展点与界面

源码位于 `src/client/`：

- `index.tsx`：插件 `inject = ['slots','sidebarRightTabs','sidebarRight']`，注册样式、页类型、右侧栏面板与 footer 入口；
- `api.ts`：同源 fetch 封装与 `ApiFailure`；
- `logic.ts`：优先级、日期徽章、今日/全部/已完成排序；
- `styles.ts`：`dot-*` 主题 CSS（优先 `--dsw-alias-*` token，带浅色回退）；
- `types.ts`：任务/快照/草稿类型。

注册细节：

```ts
ctx.sidebarRightTabs.register({
  id: 'dsh-obsidian-todo/panel',
  kind: 'obsidianTodo',
  priority: 'extension',
  title: () => '待办',
  guide: [{ id: 'todos', title: () => '我的待办', description: () => '来自 Obsidian 的个人待办' }],
})

ctx.slots.register(
  { name: 'sidebar.right.pane.tab', key: 'dsh-obsidian-todo/panel' },
  TodoPanel,
)

ctx.slots.register(
  { name: 'sidebar.footer.action', id: 'dsh-obsidian-todo', order: 80, label: '待办' },
  Footer,
)
```

依据：`dsh-client-ui-sidebar-right` README 的 “Extension seats” 两阶段注册与 `dsh-client-ui-schedule/src/client/index.ts` 的活样例；`sidebar.footer.action` 由 `dsh-client-ui-sidebar/src/client/contract/slots.ts` 声明、`SidebarRoot.tsx` 渲染；`dsh-client-ui-sidebar` README 说明 `sidebar.panellist`/`main` 可作为主面板入口（本版本采用更轻的 footer action + 右侧栏 tab，未注册主面板）。

界面行为与限制见 README「界面说明」。仓库里的 [docs/assets](assets/) 是本地 Chromium mock 页面（真实 `lib/client.js` + 真实 Host API，不是 DSH 壳）的交互截图；Windows 11 + DSH Desktop 0.3.0-rc.5 已在 live 右侧栏做过人工功能验收，但没有随仓库公开 DSH 壳内截图；0.4.0-rc.1 只做了加载复核。

## 在 DSH 中安装

> **已实测的三种路径**：DSH Desktop 0.4.0-rc.1 自带 `dsh plugin` 命令，2026-12-28 在隔离的 `DSH_HOME` 里实测 `dsh plugin --profile demo add github:chenyumo33/dsh-obsidian-todo` 与 `add <tgz>` 都会自动登记 bundle，`--dump-config` 输出中出现 `# == dsh-obsidian-todo` 层；`exec dsh-todo-setup ...` 也能直接绑定笔记。Windows 11 + DSH Desktop 0.3.0-rc.5 则按早期手工方式装入 `desktop` profile 并完成 live 验收。本包的 `dsh` 声明（`dsh.bundle.patch` 指向 `cordis.patch.yml`，`dsh.client` 指向 `lib/client.js`）在各条路径下相同。

### 最省事：从 GitHub 直接装（0.4.0-rc.1 隔离 `DSH_HOME` 实测）

1. 找到 `dsh` 命令：DSH Desktop 自带启动器 `<DSH 安装目录>\resources\runtime\cli\bin\dsh.cmd`（Windows；不在 PATH 就用完整路径）。`dsh plugin --help` 会说明它把剩余参数转发给 profile 目录里的 pnpm。
2. 建议先退出 DSH Desktop，然后两条命令完成安装与绑定（想固定版本用 `github:chenyumo33/dsh-obsidian-todo#v0.3.0`）：

   ```powershell
   dsh plugin --profile desktop add github:chenyumo33/dsh-obsidian-todo
   dsh plugin --profile desktop exec dsh-todo-setup --vault "<你的库根>" --note "待办/我的待办.md" --init
   dsh plugin --profile desktop exec dsh-todo-setup --show
   ```

   实测：`add github:...` 在隔离的 `demo` profile 里自动写入 `dependencies` 与 `dsh.profile.bundles`（含 `lib/client.js`，无需 clone / npm pack）；`exec dsh-todo-setup --vault ... --note ... --init` 与 `--show` 均 exit 0，生成配置与初始笔记。
3. 重新启动 DSH Desktop。打开右侧栏的「待办」页，或点侧栏底部的「待办」入口；应能看到刚绑定的笔记内容。之后在 Obsidian 里直接改同一篇笔记，面板 4 秒内同步；手写 `- [ ] 标题` 缺少的 block id 由 Host 轮询 `/list` 自动补。
4. 改绑：重跑第 2 步的 `exec dsh-todo-setup` 指向新笔记，再重启 DSH。

### 本地 tgz：`dsh plugin`（离线/开发；DSH Desktop 0.4.0-rc.1 实测可用）

1. 在仓库目录构建并打包：

   ```bash
   npm ci
   npm run check
   npm pack
   ```

   得到 `dsh-obsidian-todo-0.3.0.tgz`。
2. 找到 `dsh` 命令：DSH Desktop 自带启动器 `<DSH 安装目录>\resources\runtime\cli\bin\dsh.cmd`（Windows；不在 PATH 就用完整路径）。`dsh plugin --help` 会说明它把剩余参数转发给 profile 目录里的 pnpm。
3. 建议先退出 DSH Desktop，然后把 tgz 装进桌面端使用的 profile（默认名 `desktop`）：

   ```powershell
   dsh plugin --profile desktop add "<绝对路径>\dsh-obsidian-todo-0.3.0.tgz"
   ```

   该命令转发给 pnpm，并在包声明了 `dsh.bundle` 时自动把 `dsh-obsidian-todo` 追加到 profile `package.json` 的 `dsh.profile.bundles`；不需要手工改 profile 文件。验证层已登记（不启动 DSH）：

   ```powershell
   dsh --profile desktop --dump-config
   ```

   输出中应出现 `# == dsh-obsidian-todo` 层，内含 `id: dsh-obsidian-todo` 与空的 `vaultPath` / `notePath` 占位。
4. 写用户级绑定（不需要改已安装包里的任何文件；也可以像上一节那样用 `dsh plugin --profile desktop exec dsh-todo-setup ...`）：

   ```bash
   node src/cli/setup.js --vault "<你的库根>" --note "待办/我的待办.md" --init
   ```

   写入 `~/.dsh/obsidian-todo.json`；`--init` 会创建不存在的笔记，已有笔记不覆盖。也可以换 `--file "<路径>.md"` 或只用 `--vault`（默认库内 `DSH待办.md`）。
5. 重新启动 DSH Desktop。打开右侧栏的「待办」页，或点侧栏底部的「待办」入口；应能看到刚绑定的笔记内容。之后在 Obsidian 里直接改同一篇笔记，面板 4 秒内同步；手写 `- [ ] 标题` 缺少的 block id 由 Host 轮询 `/list` 自动补。
6. 改绑：重新运行第 4 步指向新笔记，再重启 DSH。

### 手工方式（没有 `dsh plugin` 的旧版本；0.3.0-rc.5 已按此验收）

1. 同上：`npm ci && npm run check && npm pack` 得到 `dsh-obsidian-todo-0.3.0.tgz`，解包到 `<dsh-home>/bundles/dsh-obsidian-todo`（Windows `<dsh-home>` 为 `C:\Users\<你>\.dsh`）。
2. 让包成为 DSH profile 可解析的依赖：在 profile 的 `node_modules` 下建 `dsh-obsidian-todo` Junction/符号链接指向 bundles 副本，profile `package.json` 的 `dependencies` 写 `link:` 路径，并把名称加入 `dsh.profile.bundles`。DSH 0.3.0-rc.5 上用 `pnpm install --offline` 可能因其他依赖缺 tarball 失败，所以手工链接是当时最稳的路径。
3. profile 的 `dsh.profile.bundles` 加入 `dsh-obsidian-todo` 后，DSH 的 bundle 加载器会读取包内 `dsh.bundle.patch` 指向的 `cordis.patch.yml`，把 Host 插件行插入 loader 树；`dsh.client` 声明会被 `dsh-client-modules` 识别并提供 `./client`。
4. 同「本地 tgz」一节的第 4–6 步：`node src/cli/setup.js ...` 写用户级绑定 → 重启 DSH → 打开右侧栏「待办」。

本包没有自定义安装器，也不会去改写 profile。

## 重载、停用与卸载

- Host 路由通过 `ctx.effect` 注册，插件卸载/重载时返回的 disposer 会释放路由，不会留下重复前缀。
- 客户端 `ctx.effect` 注册 tab 类型、pane 内容与 footer slot；卸载时相应释放，样式节点也随 effect 清理。
- 停用/卸载后，待办 Markdown 不受影响；`.dsh-todo-backups/` 是本地备份，可按自己的保留策略删除。
- 卸载步骤取决于 DSH 的插件管理方式；核心是移除 profile 依赖/启用条目并重载。本仓库不提供自动卸载脚本。

## 故障排查

| 现象 | 排查方向 |
|---|---|
| 面板显示「先把待办笔记接上」 | 503 `NOT_CONFIGURED`：用户级配置未生效、环境变量未设置或 bundle 配置为空；先运行 `node src/cli/setup.js --show` 确认，再重启 DSH |
| 面板显示「待办笔记还不存在」 | 配置路径没有文件；运行 `node src/cli/setup.js --vault ... --note ... --init` 重新绑定并创建，或 `dsh-todo init --file <同一路径>`；确认 DSH 进程有权限访问该路径 |
| `dsh-todo-setup` 报路径不存在/格式不支持 | 校验失败不会改配置；核对 `--vault` 目录、`--note` 是否在库内、目标笔记是否为 UTF-8 无 BOM + LF，再重跑；`--show` 可看当前仍生效的旧绑定 |
| 显示「同步失败」网络错误 | 插件 Host 未激活、`webServer` 不可用、bundle 未加载或版本不兼容；查看 DSH 日志中 `[dsh-obsidian-todo]` |
| 文件格式错误 422 | 笔记带 BOM/CRLF 或归档标记损坏；先用编辑器另存为 UTF-8 无 BOM + LF，核对归档标记 |
| 保存时提示外部更新 | Obsidian 修改了同一文件；面板已载入最新快照，草稿仍在，确认后再次保存 |
| 勾选/编辑无反应且提示修复 ID | 笔记里有缺失/重复 block id；点击「修复 ID」或运行 `dsh-todo sync --file ...` |
| 插件未出现在侧栏 | 检查 profile bundle 列表、Client bundle 是否已构建（`lib/client.js`）、`dsh.client.inject` 依赖的官方包在 0.3 是否存在；用浏览器开发者工具看 `__ModuleLoader__` 加载错误 |

## 人工验收清单

以下为 Windows 11 + DSH Desktop 0.3.0-rc.5 已记录的真实运行证据（2026-12-26 至 12-28）：

- [x] 桌面版加载包后重启，右侧栏「待办」可打开并显示真实 Obsidian 笔记（已同步时间可见）
- [x] 通过面板/CLI 添加、列表、勾选真实任务；`undo` 后文件哈希恢复；删除确认/归档/撤销由核心与 Host 自动测试覆盖
- [x] Obsidian 外部修改文件 → 面板数秒内同步（轮询 4 秒）；保存时 revision CAS 冲突恢复由测试覆盖
- [x] Obsidian 手写无 ID 任务 → host 轮询 `/list` 自动补 `^td-…`，无需点击按钮（v0.2.1）
- [x] 真实日记 wikilink 投影安全接入：只改 `dsh-todo:projection` 标记区，写前备份、CAS、原子写、读回校验（v0.2.0）
- [x] 用户级配置 `~/.dsh/obsidian-todo.json` + `dsh-todo-setup` 支持定向任意 vault/笔记，仓库无个人路径（v0.3.0；自动测试覆盖）
- [x] 2026-12-28 升级到 DSH Desktop **0.4.0-rc.1** 后的加载复核：未登录访问 `/dsh-obsidian-todo/health` 返回 401，而不存在的路由返回 404（Host 路由已注册且受 WebServer 准入保护）；侧栏底部出现插件注册的「待办」入口（Client 已加载）
- [x] 2026-12-28 隔离 `DSH_HOME` 实测 `dsh plugin --profile demo add <tgz>`：依赖写入、`dsh.profile.bundles` 自动追加 `dsh-obsidian-todo`、`dsh --profile demo --dump-config` 出现 `# == dsh-obsidian-todo` 层
- [ ] 0.4.0-rc.1 上未逐项重跑面板读写/同步交互
- [ ] Linux/macOS DSH Desktop 全流程未实机验证；未登录/非法 Origin 的拒绝由 DSH WebServer 负责，本插件不重复实现鉴权
