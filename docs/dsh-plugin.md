# DSH 插件接入说明（Host + Client）

本文面向想把 `dsh-obsidian-todo` 装进 DeepSeek Harness（DSH）的人，说明它用了哪些扩展点、如何配置、每个接口做什么，以及哪些步骤尚未在 live DSH 中验证。

> **版本基线**：本机安装的 DSH 为 `0.3.0-rc.5`。以下 Host/Client API 结论来自该版本安装包内的源码/README 只读核对（`@deepseek-ai/dsh-host-webserver`、`dsh-client-ui-sidebar-right`、`dsh-client-ui-sidebar`、`dsh-client-ui-schedule`、`dsh-client-ui-react`、`dsh-client-connection`、`dsh-api-gateway` 及升级指南），不是凭旧版文档记忆。

## 目录

- [组成与构建](#组成与构建)
- [Host 鉴权：与旧资料不同的关键点](#host-鉴权与旧资料不同的关键点)
- [配置](#配置)
- [HTTP 接口](#http-接口)
- [错误格式与状态码](#错误格式与状态码)
- [Client 扩展点与界面](#client-扩展点与界面)
- [在 DSH 中安装（手动步骤，未 live 验证）](#在-dsh-中安装手动步骤未-live-验证)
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

由 `src/config.js` 的 `resolveTodoConfig(config, env, cwd)` 解析。优先级：

1. `config.notePath`（显式笔记路径；绝对路径，或相对 `vaultPath`/cwd）；
2. 环境变量 `DSH_OBSIDIAN_TODO_FILE`（同样规则；注意若设置了它而 `notePath` 为空，会覆盖 `vaultPath` 默认文件名）；
3. 仅 `config.vaultPath` → `vaultPath` + `config.defaultNoteName`（默认 `DSH待办.md`）。

如果三者为空 → `configured: false`，插件仍加载，`/health` 返回 `configured:false`，其他接口返回 503 `NOT_CONFIGURED`。

| 配置键 | 默认 | 说明 |
|---|---|---|
| `vaultPath` | `''` | Obsidian 库根目录；支持 `~` 展开；相对路径相对 DSH 进程 cwd |
| `notePath` | `''` | 待办笔记路径；绝对或相对 `vaultPath`（无 vaultPath 时相对 cwd） |
| `defaultNoteName` | `DSH待办.md` | 仅配置 vaultPath 时使用 |
| `backupDir` | 空（自动） | 空则用待办笔记同级 `.dsh-todo-backups/<文件名>-<路径哈希>/` |
| `backupRetention` | `20` | 保留最近 N 份备份；`0` 表示不保留（撤销不可用但新写入仍成功？见下） |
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

请把 `config` 里的占位空串替换成自己的路径，或用环境变量。不要把真实路径提交回本项目。

## HTTP 接口

全部位于 DSH 同源前缀 `/dsh-obsidian-todo`，JSON UTF-8；响应带 `cache-control: no-store`、`x-content-type-options: nosniff`。客户端用相对 URL `fetch('/dsh-obsidian-todo/...', { credentials: 'same-origin' })`，不硬编码主机/端口。

### `GET /health`

永远 200（只要插件在运行），不泄露路径：

```json
{
  "ok": true,
  "name": "dsh-obsidian-todo",
  "version": "0.1.0",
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

界面行为与限制见 README「界面说明」。**未附真实 DSH 截图，未在 live 页面做过人工交互验收。**

## 在 DSH 中安装（手动步骤，未 live 验证）

> 以下步骤描述本包与 DSH bundle 机制的对接方式；不同 DSH 0.3 rc 构建的 profile 安装入口/管理 UI 可能变化。**本仓库没有在真实 profile 中执行过这些步骤，也没有修改任何现有 profile。** 请先备份 profile，或先在独立测试环境按 DSH 官方插件安装说明操作。

1. 构建并打包：

   ```bash
   npm ci
   npm run check
   npm pack
   ```

   得到 `dsh-obsidian-todo-0.1.0.tgz`。
2. 让包成为 DSH profile 可解析的依赖。例如在 profile 目录用 npm 安装本地 tgz（具体 profile 路径与依赖安装方式以所用 DSH 版本为准；本机旧版第三方插件的常见形态是包进入 `<dsh-home>/bundles/` 并作为 profile 依赖/bundle 条目）：

   ```bash
   npm install --save "<绝对路径>/dsh-obsidian-todo-0.1.0.tgz"
   ```

3. 在 profile 的 bundle 列表（`dsh.profile.bundles` 或该版本等价的启用列表）里加入 `dsh-obsidian-todo`。DSH 的 bundle 加载器会读取包内 `dsh.bundle.patch` 指向的 `cordis.patch.yml`，把 Host 插件行插入 loader 树；`dsh.client` 声明会被 `dsh-client-modules` 识别并提供 `./client`。
4. 修改**已安装包**的 `cordis.patch.yml`（或通过你部署环境的配置覆盖机制）填写 `vaultPath` / `notePath`。不要把真实路径写回本仓库。也可以不改文件，改为在启动 DSH 的环境里设置 `DSH_OBSIDIAN_TODO_FILE`。
5. 首次使用先运行 `dsh-todo init --file <同一路径>` 创建笔记，或在 Obsidian 中已有符合格式的笔记。
6. 重新加载插件或重启 DSH（这是在你自己的环境里；本仓库的自动化测试从未重启 DSH）。打开右侧栏，应看到「待办」页或 guide 卡片「我的待办」；侧栏底部应有「待办」入口。

如果你使用的 DSH 版本有官方插件管理命令/界面，按它的流程安装本地包即可；本包没有自定义安装器或脚本去改写 profile。

## 重载、停用与卸载

- Host 路由通过 `ctx.effect` 注册，插件卸载/重载时返回的 disposer 会释放路由，不会留下重复前缀。
- 客户端 `ctx.effect` 注册 tab 类型、pane 内容与 footer slot；卸载时相应释放，样式节点也随 effect 清理。
- 停用/卸载后，待办 Markdown 不受影响；`.dsh-todo-backups/` 是本地备份，可按自己的保留策略删除。
- 卸载步骤取决于 DSH 的插件管理方式；核心是移除 profile 依赖/启用条目并重载。本仓库不提供自动卸载脚本。

## 故障排查

| 现象 | 排查方向 |
|---|---|
| 面板显示「先把待办笔记接上」 | 503 `NOT_CONFIGURED`：`config.notePath`/`vaultPath` 或环境变量未生效；确认改的是已安装 bundle 的配置并已重载 |
| 面板显示「待办笔记还不存在」 | 配置路径没有文件；运行 `dsh-todo init --file <同一路径>`；确认 DSH 进程有权限访问该路径 |
| 显示「同步失败」网络错误 | 插件 Host 未激活、`webServer` 不可用、bundle 未加载或版本不兼容；查看 DSH 日志中 `[dsh-obsidian-todo]` |
| 文件格式错误 422 | 笔记带 BOM/CRLF 或归档标记损坏；先用编辑器另存为 UTF-8 无 BOM + LF，核对归档标记 |
| 保存时提示外部更新 | Obsidian 修改了同一文件；面板已载入最新快照，草稿仍在，确认后再次保存 |
| 勾选/编辑无反应且提示修复 ID | 笔记里有缺失/重复 block id；点击「修复 ID」或运行 `dsh-todo sync --file ...` |
| 插件未出现在侧栏 | 检查 profile bundle 列表、Client bundle 是否已构建（`lib/client.js`）、`dsh.client.inject` 依赖的官方包在 0.3 是否存在；用浏览器开发者工具看 `__ModuleLoader__` 加载错误 |

## 人工验收清单

以下是在真实 DSH 中完成首次 live 验证时应记录的清单（当前均未勾选）：

- [ ] 0.3.0-rc.5 桌面版加载包后 Host 日志显示 api ready 且无异常
- [ ] 右侧栏可打开「待办」，footer 入口有效
- [ ] 浅色/深色主题下排版、日期控件、textarea 正常
- [ ] 快速添加 → Obsidian 打开笔记看到新任务与详情
- [ ] 展开编辑标题/详情/日期/优先级 → 文件仅目标任务块变化
- [ ] 勾选/恢复完成 → `✅` 日期正确
- [ ] 删除 → 确认 → 归档 → 撤销恢复
- [ ] 在 Obsidian 外部修改笔记 → 面板数秒内同步或保存时冲突恢复
- [ ] Obsidian 中手写无 ID 任务 → 面板提示并修复 ID
- [ ] 未登录/错误凭据/非法 Origin 时 `/dsh-obsidian-todo/list` 被 WebServer 拒绝（401/403/503）
- [ ] 卸载后路由与侧栏入口消失，笔记保持完好
