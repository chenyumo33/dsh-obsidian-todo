# DSH 插件接入说明（Host + Client）

这里说明插件的扩展点、配置和安装方式。当前插件 **0.4.0-beta.1 是候选包**，不等于 GitHub 标签、默认分支或同号的 Desktop。`v0.3.0` 请用 CLI；下文的图形换绑、读取策略、备份状态与写入契约以同版 Host 和面板为准。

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
    "./host": { "types": "./src/host/index.d.ts", "default": "./src/host/index.js" },
    "./client": { "types": "./src/client/loader.d.ts", "default": "./lib/client.js" },
    "./package.json": "./package.json",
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
  "engines": { "node": ">=22", "dsh": ">=0.3.0-rc.5 <0.4.0 || 0.4.0-rc.1" }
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

**先决定是否自动补号。** DSH 的面板默认在列表刷新时修复可处理的 ID。需要只读盘点时，先用 `dsh-todo sync --check --file "<测试笔记.md>"` 或 `sync --dry-run`。还可以在 profile 内对同一插件的 config 设置布尔值 `autoAssignIds: false`，重启后列表不写 ID，手动「修复 ID」仍可用。此开关只控制自动修复，不会锁住用户主动编辑。自定义锚点一律保留。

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

如果三者为空 → `configured: false`，插件仍加载，`/health` 返回 `configured:false`，列表、备份与任务写接口返回 503 `NOT_CONFIGURED`，`POST /setup` 仍可进行首次绑定。

| 配置键 | 默认 | 说明 |
|---|---|---|
| `vaultPath` | `''` | Obsidian 库根目录；支持 `~` 展开；相对路径相对 DSH 进程 cwd |
| `notePath` | `''` | 待办笔记路径；绝对或相对 `vaultPath`（无 vaultPath 时相对 cwd） |
| `defaultNoteName` | `DSH待办.md` | 命令行默认名，必须是库内的相对 .md 路径；图形新建使用窗口显示的固定名称 |
| `backupDir` | 空（自动） | 自定义根目录下按源路径独立分区。空则沿用笔记同级 `.dsh-todo-backups/<文件名>-<路径哈希>/` |
| `backupRetention` | `20` | 当前笔记保留最近 N 份，取 0–1000 的整数；`0` 不提供新的快捷撤销 |
| `maxBodyBytes` | `262144` | POST JSON 体积上限（字节）；≥1024 才生效 |

> 下调保留数只影响下一次成功写入后的本笔记分区，不会立即删除备份。即便设为 0，写入时也会先制作备份，再在成功后清理。清理是尽力而为；遇到文件被占用或权限问题，以磁盘实际数量为准。

`cordis.patch.yml` 默认：

```yaml
- insert:
    - id: dsh-obsidian-todo
      name: dsh-obsidian-todo
      config:
        vaultPath: ''
        notePath: ''
```

高级部署才需要动 `config`：非空显式值覆盖用户配置。普通使用只需 `dsh-todo-setup`；不要把真实路径提交回本项目。

## 备份分区与检查

### 目标与配置提交

- CLI 和 Host 共用 `src/binding.js`。绑定目标必须为 .md（大小写不限），不得选中托管备份快照。相对笔记与默认名要留在库内；校验现有父目录会解析目录联接。单独选择库外文件可明确使用 `--file`。空配置、损坏 JSON、目录及文件类型错误不推断成新的待办。
- CLI 只指定 `--vault` 时使用已设置的 `--default-note`，否则回到 `DSH待办.md`。Windows 窗口确认新建时，**只使用提示中的 DSH待办.md**；CLI 自定义默认名保留但不会改写这次选择。取消文件选择后再选「否」或「取消」，绑定不变。
- 选择前记录配置版本；确认时短暂持有配置专用锁，重新比对原字节。另一窗口已经保存时返回冲突，不用过期选择覆盖配置。只在提交阶段校验或初始化目标，不在等待用户操作时持锁。首次配置以同目录临时文件和排他硬链接发布；文件系统不支持时会报错，不降级覆盖。配置和笔记是两个文件，不承诺跨文件事务。
- `noteKey` 是按实际路径生成的 10 位短标识，只用于目视区分同名笔记，不是身份凭据。`bindingId` 是每次绑定的独立代次，重启后也变化。`revision` 则来自内容。显示相同短标识不代表请求可以跨代提交。
- 节点在切换时连同备份根目录、保留数和请求体上限一起更新。CLI 不读取 desktop profile；显式 profile 设置优先。使用独立 CLI 修改用户配置后已加载的 Host 要重新加载，才会读到新配置。

### 本地命令

```powershell
# 先只读查看；--json 可供脚本读取
node src/cli/setup.js --show --json
node src/cli/index.js backups --bound --history --json

# 示例：设置已绑定笔记以后写入时的策略，也可与 --vault/--file 一起指定
node src/cli/setup.js --backup-dir "<自定义根目录>" --backup-retention 30
node src/cli/setup.js --default-backups

# 不使用用户配置的单次检查
node src/cli/index.js backups --file "<笔记路径.md>" --backup-dir "<自定义根目录>" --history
```

`--bound` 仅以保存的用户绑定为目标，未绑定时拒绝，不会落到另一篇环境变量笔记。它和 `--file` 互斥。独立命令的 `--backup-dir` 和 `--backup-retention` 可作单次覆盖，不写用户配置。日常若要让 CLI 与面板管理同一条备份链，应核对笔记短标识、目录及保留策略；有 profile 覆盖时在 CLI 显式匹配。`--default-backups` 和自定义备份参数互斥。

- 默认仍为 `.dsh-todo-backups/<安全文件名>-<8 位路径摘要>/`。自定义根目录下为 `note-<完整路径摘要>/`。每个源文件的锁仍在笔记旁的默认分区，自定义模式也需要这里可写；等待写入的不同进程不会因为备份根目录不同而各拿一把锁。
- `--history` 只检查选中分区，按新到旧逐份校验文件字节和文档结构，输出备份文件名、时间、长度与校验状态，不打印正文。未使用 `--history` 时只校验最新版。`--show` 仅说明用户配置，不是 DSH 运行态探测。
- 自定义根目录中 M2 前平铺的备份没有可靠的源标识，只计入 `legacyCount`，不自动撤销或清理。不要按内容相同推断它属于哪一篇笔记。旧备份、换目录前的分区或移动笔记前的历史均留在原处；不自动拷贝。请先将待核备份复制到新位置阅读，比对后再决定如何处理。
- 如果源文件丢失，可以按原路径运行 `backups --history` 检查仍在的分区。备份是**写入前**的快照，不保证含丢失前最后一次修改。只读检查不会重建原件。

## HTTP 接口

全部位于 DSH 同源前缀 `/dsh-obsidian-todo`，JSON UTF-8；响应带 `cache-control: no-store`、`x-content-type-options: nosniff`。客户端用相对 URL `fetch('/dsh-obsidian-todo/...', { credentials: 'same-origin' })`，不硬编码主机/端口。

### `GET /health`

正常请求返回 200；`bindingId` 是当前 Host 实例的绑定标识，不是文件路径：

```json
{
  "ok": true,
  "name": "dsh-obsidian-todo",
  "version": "0.3.0",
  "configured": true,
  "exists": true,
  "healthy": true,
  "bindingId": "<binding>",
  "noteKey": "123456789a",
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
  "bindingId": "<binding>",
  "noteKey": "123456789a",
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

`tasks` 是活动区的全部任务（含已完成），归档任务不返回详情，只给 `archivedCount`。`issues` 报告缺失/重复 id。`revision` 是后续写操作的 `baseRevision`。DSH Host 默认开启自动补号，列表读取可能写入缺失或重复 ID。已有自定义块 ID 的行标记为 `protected: true`，不会被自动修复。

### `GET /backups`

只读当前绑定的备份状态；不调用 `/list`、不补号、不创建目录、不清理、不恢复。查询参数不能选择其他文件，也不能打开完整历史。HTTP 仅返回：

```json
{
  "ok": true, "bindingId": "<binding>", "noteKey": "123456789a", "revision": "<sha256 hex>",
  "backups": {
    "storage": "custom", "retention": 20, "count": 2, "legacyCount": 0,
    "latestAt": "2026-12-29T09:20:00.000Z", "status": "ready"
  }
}
```

`storage` 为 `default` 或 `custom`。`latestAt` 为 ISO 时间，空分区返回 `null`。`status` 为 `empty`（无记录）、`ready`（最新备份可读且写后版本匹配）、`diverged`（笔记后来已变）、`damaged`（最新备份不可读、校验或解析失败）或 `missing`（源笔记缺失，`revision` 为 `null`）。这是一次读取时的状态，不代替撤销时的版本和操作检查。旧请求返回太晚时，面板按绑定和请求代次丢弃它。读取失败不会修改任务或收起草稿。

### 写操作共同规则

- `POST`，`Content-Type: application/json`；body 必须是 JSON 对象，≤ `maxBodyBytes`。
- `/create`、`/update`、`/toggle`、`/delete`、`/sync`、`/undo` 使用同一快照的 `baseRevision`（取 `revision`）和 `bindingId`。前者识别内容，后者识别绑定。不要将旧编辑稿和新轮询的版本拼在一起。`/setup` 是选笔记接口，规则单列。
- **兼容性：** 配置了 `setup` 回调的 Host 必须带 `bindingId`，撤销还须携带对应的 `undoId`；固定文件的嵌入调用不发送 `bindingId` 时仍支持旧写接口和通用撤销。新面板遇到不返回绑定标识的旧 Host 会停用写入。请同时更新两端。
- 过期版本、旧绑定或选窗期间的写入 → 409 `CONFLICT`。`details.reason` 为 `binding` 时应丢弃旧写请求，先重新读取；为 `selecting` 时等待选窗结束。不要仅换新版本号就原样重发旧表单。
- 成功响应都返回新快照及 `changed`、`task`：

  ```json
  {
    "ok": true, "changed": true, "task": { "...": "..." },
    "bindingId": "<binding>", "noteKey": "123456789a", "revision": "<new sha256>", "mtimeMs": 1790000000000, "size": 1290,
    "noteName": "我的待办", "tasks": [], "archivedCount": 0,
    "issues": [], "duplicateIds": [], "counts": { "total": 0, "open": 0, "completed": 0 }
  }
  ```

### `POST /create`

```json
{
  "bindingId": "<binding>",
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
  "bindingId": "<binding>",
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
{ "id": "td-20260131-abc123", "bindingId": "<binding>", "baseRevision": "<revision>", "completed": true }
```

省略 `completed` 时翻转当前状态。设置 true 时若原未完成且无 `done`，写入本地今天；设置 false 时清空 `done`（除非显式另传，HTTP 接口不接受额外 `done` 参数，使用 `/update` 可显式控制）。

### `POST /delete`

```json
{ "id": "td-20260131-abc123", "bindingId": "<binding>", "baseRevision": "<revision>" }
```

软删除：移入归档区并标记完成。响应中 `task.archived === true`、`tasks` 不再含该任务。请保存这次响应的 `bindingId`、`revision` 和 `undoId`。若禁用备份保留，`undoId` 为 `null`，不应展示撤销按钮。

### `POST /undo`

```json
{
  "bindingId": "<原 delete 响应的 bindingId>",
  "baseRevision": "<原 delete 响应的 revision>",
  "undoId": "<原 delete 响应的 undoId>"
}
```

面板撤销只允许回退原归档。任何一项不再匹配时都不得改用最新快照重试。只检查备份链栈顶；成功后消费该备份，并返回恢复后的快照及 `undoneFrom`（归档写后的版本）。客户端还会确认原任务 ID 确实已回到活动区。

外部修改之后可能返回 409 `CONFLICT`；没有备份返回 409 `UNDO_UNAVAILABLE`。

### `POST /sync`

```json
{ "bindingId": "<binding>", "baseRevision": "<revision>" }
```

为缺失/重复 id 的任务分配新 id（首条重复保留），仅重写受影响的任务行。响应额外带 `assignments: [{line, oldId, newId, archived}]`。

### `POST /setup`

```json
{}
```

首次绑定发送 `{}`，已绑定时可传 `{"bindingId":"<binding>"}` 防止旧窗口换绑。使用 JSON 对象，仍遵守请求体大小限制。并发选择或写入进行中返回 409。成功换绑会生成新标识；取消保留原标识。选择成功但列表读取失败时，不应继续操作旧列表。

在面板里点「选择 Obsidian 笔记…」/「更换笔记…」时调用：宿主运行 `src/cli/setup-gui.ps1` 弹出系统对话框（Windows），校验选择并写入 `~/.dsh/obsidian-todo.json`，然后当前 Host 实例立即切换到新笔记，**不需要重启 DSH**。响应：

```json
{ "ok": true, "cancelled": false, "configured": true, "noteName": "我的待办", "bindingId": "<new binding>", "noteKey": "123456789a" }
```

取消时返回 `{ "ok": true, "cancelled": true, ... }` 且状态不变。没有 `setup` 回调的嵌入/测试调用方会得到 503 `NOT_CONFIGURED`；如果 profile 的 bundle 配置里显式写了 `vaultPath` / `notePath`，返回 400 并提示先清空 profile 覆盖（命令行改绑）。不返回任何绝对路径。若绑定已经保存但列表读取失败，面板标为「已绑定 · 待读取」，不沿用上一份列表；如果响应丢失、尚无法确认绑定，则先停用旧列表并请求重新读取。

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
- `backups.tsx`：按需查询当前分区状态，切换或任务变化时使旧检查失效；
- `editor.ts`：版本与草稿基线、按字段生成 patch、冲突比较与选择；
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

> **安装入口与证据边界**：`add github:...` 取得远端主线，不会自动包含本地候选改动。固定 `#v0.3.0` 使用旧版 CLI 绑定。本候选请选本地 tgz；初装或更新后重启加载；已运行的候选面板内可以热换绑，独立 CLI 换绑则仍须重启。
>
> **旧版安装记录，并非候选版验收**：DSH Desktop 0.4.0-rc.1 自带 `dsh plugin` 命令，2026-12-28 在隔离的 `DSH_HOME` 里实测 `dsh plugin --profile demo add github:chenyumo33/dsh-obsidian-todo` 与 `add <tgz>` 都会自动登记 bundle，`--dump-config` 输出中出现 `# == dsh-obsidian-todo` 层；`exec dsh-todo-setup ...` 也能直接绑定笔记。Windows 11 + DSH Desktop 0.3.0-rc.5 则按早期手工方式装入 `desktop` profile 并完成 live 验收。本包的 `dsh` 声明（`dsh.bundle.patch` 指向 `cordis.patch.yml`，`dsh.client` 指向 `lib/client.js`）在各条路径下相同。

### 最省事：从 GitHub 直接装（0.4.0-rc.1 隔离 `DSH_HOME` 实测）

1. 找到 `dsh` 命令：DSH Desktop 自带启动器 `<DSH 安装目录>\resources\runtime\cli\bin\dsh.cmd`（Windows；不在 PATH 就用完整路径）。`dsh plugin --help` 会说明它把剩余参数转发给 profile 目录里的 pnpm。
2. 建议先退出 DSH Desktop，然后两条命令完成安装与绑定（想固定版本用 `github:chenyumo33/dsh-obsidian-todo#v0.3.0`）：

   ```powershell
   dsh plugin --profile desktop add github:chenyumo33/dsh-obsidian-todo
   dsh plugin --profile desktop exec dsh-todo-setup --vault "<你的库根>" --note "待办/我的待办.md" --init
   dsh plugin --profile desktop exec dsh-todo-setup --show
   ```

   实测：`add github:...` 在隔离的 `demo` profile 里自动写入 `dependencies` 与 `dsh.profile.bundles`（含 `lib/client.js`，无需 clone / npm pack）；`exec dsh-todo-setup --vault ... --note ... --init` 与 `--show` 均 exit 0，生成配置与初始笔记。
3. 重新启动 DSH Desktop。打开右侧栏的「待办」页，或点侧栏底部的「待办」入口；应能看到刚绑定的笔记内容。之后在 Obsidian 里直接改同一篇笔记，面板可见且空闲时约每 4 秒尝试同步；手写 `- [ ] 标题` 缺少的 block id 由 Host 轮询 `/list` 自动补。
4. CLI 改绑：重跑第 2 步的 `exec dsh-todo-setup` 后重启。支持「更换笔记…」的版本也可在已加载的面板直接切换。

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
5. 重新启动 DSH Desktop。打开右侧栏的「待办」页，或点侧栏底部的「待办」入口；应能看到刚绑定的笔记内容。之后在 Obsidian 里直接改同一篇笔记，面板可见且空闲时约每 4 秒尝试同步；手写 `- [ ] 标题` 缺少的 block id 由 Host 轮询 `/list` 自动补。
6. CLI 改绑：重新运行第 4 步后重启。已加载的候选版可直接用面板热换绑。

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
| 保存时提示外部更新 | 面板保留草稿并带入未触碰字段的新值；同字段冲突逐项选择。若任务或绑定改变，先复制只读草稿，再取消重读 |
| 勾选/编辑无反应且提示修复 ID | 先用 `sync --dry-run` 核对再修复；已有自定义块 ID 的行请在原笔记中检查引用，插件不会为其追加第二个 ID |
| 插件未出现在侧栏 | 检查 profile bundle 列表、Client bundle 是否已构建（`lib/client.js`）、`dsh.client.inject` 依赖的官方包在 0.3 是否存在；用浏览器开发者工具看 `__ModuleLoader__` 加载错误 |

## 人工验收清单

每次发布前用**同一候选包**独立记录应用版本、包哈希和结果。测试桌面必须分开设置 Electron 用户数据、`DSH_HOME`、`DSH_OBSIDIAN_TODO_CONFIG`；禁用真实笔记路径覆盖，关闭选择器模拟。只用虚构 A/B 和空库。

1. 确认未绑定卡出现；取消选库，再选 A，核对配置、任务及原文。
2. 取消选文件后拒绝新建，应保留原配置；在空库同意新建，验证默认笔记，已有同名文件不覆盖。
3. A 切 B 后不重启即可操作 B，核对 A 不动；关闭/重开面板再重启隔离实例，仍绑定 B。
4. 外部修改、草稿冲突、归档即撤销、另有写入后撤销失效；核对备份状态、源文件哈希及窄栏布局。
5. 将原生选窗、临时浏览器和自动测试分开标注。任何未执行项都保留待验收，避免把加载成功等同于完整通过。

### 历史记录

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
