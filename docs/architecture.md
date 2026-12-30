# 架构说明

本文说明 `dsh-obsidian-todo` 的模块边界、数据流、并发与失败语义，以及哪些结论经过实际运行、哪些只经过源码核对。

## 目录

- [目标与约束](#目标与约束)
- [模块分层](#模块分层)
- [一次写入的完整流程](#一次写入的完整流程)
- [读取与今日视图](#读取与今日视图)
- [DSH 两端](#dsh-两端)
- [失败模式与边界](#失败模式与边界)
- [验证矩阵](#验证矩阵)

## 目标与约束

1. **单一事实源**：一篇独立 Obsidian Markdown 笔记；不创建本地待办 JSON，不用 SQLite。
2. **Obsidian 可独立使用**：不装任何插件也能读、勾、改；格式只用标准 Markdown 语法与有限 emoji 元数据。
3. **局部改写**：修改一条任务时不重排、不格式化其他任务和用户文字；只有目标块允许规范化。
4. **宁可拒绝，不可静默破坏**：BOM、CRLF、非法 UTF-8 直接拒绝；冲突直接返回 `CONFLICT`；没有备份就不写。
5. **核心不依赖 DSH**：`src/core/*`、`src/projections.js`、`src/cli/*` 只用 Node 标准库。
6. **DSH 侧是薄适配器**：Host 不实现鉴权、不另存任务；Client 不直接读文件系统。

## 模块分层

```mermaid
flowchart TB
    subgraph Obsidian["Obsidian（外部拥有数据）"]
        NOTE["独立总待办 Markdown<br/>SSOT"]
        DIARY["日记 Markdown<br/>仅投影标记区"]
    end
    subgraph Core["核心库：零运行时依赖"]
        MD["markdown.js<br/>parse / serialize / 归档标记"]
        DOC["document.js<br/>纯文本块操作"]
        TODAY["today.js<br/>今日视图与排序"]
        PROJ["projections.js<br/>wikilink 投影 / 区间 upsert"]
        STORE["store.js<br/>CAS / 锁 / 原子写 / 备份链 / watch"]
    end
    subgraph Surfaces["入口"]
        CLI["cli/index.js"]
        API["host/api.js<br/>HTTP JSON 适配器"]
        HOST["host/index.js<br/>Cordis 插件"]
        UI["client/index.tsx<br/>React 面板 + footer 入口"]
    end
    NOTE <--> STORE
    STORE --> DOC --> MD
    STORE --> TODAY
    DOC --> TODAY
    TODAY --> PROJ
    CLI --> STORE
    CLI --> TODAY
    CLI --> PROJ
    HOST --> API
    API --> STORE
    API --> MD
    UI -->|"same-origin fetch<br/>/dsh-obsidian-todo/*"| HOST
    DIARY -. "routine 自行选择何时调用 upsert" .-> PROJ
```

### 各模块职责

| 文件 | 职责 | 不负责 |
|---|---|---|
| `src/core/errors.js` | 稳定错误码 `TodoError` | HTTP 状态映射 |
| `src/core/dates.js` | 严格日历日期与 UTC 日历运算 | 时区/提醒 |
| `src/core/ids.js` | block id 格式、生成与碰撞重试 | 文件内唯一性判定（由文档层传入 `isTaken`） |
| `src/core/markdown.js` | 行解析、元数据提取、规范化序列化、归档标记校验、文本不变量 | 磁盘 I/O |
| `src/core/document.js` | 纯文本 `add/update/toggle/archive/ensureIds` | 锁、备份、文件写入 |
| `src/core/today.js` | 某日视图筛选与排序 | 日期区间任意查询 |
| `src/core/paths.js` | 规范实际路径、识别目录联接和库边界 | 用户配置和 UI |
| `src/binding.js` | CLI / Host 共用绑定计划、校验和配置提交 | 任务持久化规则 |
| `src/core/store.js` | 读取、CAS、锁、原子写、备份、撤销、watch | 展示与 HTTP |
| `src/projections.js` | 生成/替换 wikilink 投影块（纯函数） | 自动写日记 |
| `src/host/api.js` | 路由、JSON 解析、校验、错误映射、快照脱敏 | 登录/来源鉴权（交给 DSH WebServer） |
| `src/host/index.js` | Cordis 插件注册与配置解析 | 启停 DSH |
| `src/client/*` | 右侧栏 React UI、同源 API 调用、状态同步 | 直接写文件、自定义鉴权 |
| `src/cli/index.js` | 参数解析、人类/JSON 输出、demo | DSH 进程 |

## 一次写入的完整流程

所有文件级写操作（`addTodoFile`、`updateTodoFile`、`toggleTodoFile`、`archiveTodoFile`、`ensureTodoIdsFile`、`undoTodoFile`）都走同一个顺序：

```mermaid
sequenceDiagram
    participant Caller as CLI / HTTP API
    participant Q as 进程内队列 per path
    participant L as 跨进程 lock 文件
    participant F as 待办文件
    participant B as 备份目录
    participant T as 临时文件

    Caller->>Q: mutateTodoFile(absPath, mutator, options)
    Q->>Q: 等待同一路径的前一个操作结束
    Q->>L: open(lock, 'wx')，写 pid/时间
    Q->>F: 读取整文件 + stat → 解码 + 解析
    Q->>Q: 若提供 baseRevision 且 ≠ sha256(bytes) → CONFLICT
    Q->>Q: 生成候选文本，完整解析并比较目标任务的字段和归档位置
    alt 文本未变化
        Q->>L: 释放锁
        Q-->>Caller: changed=false（不写文件、不建备份）
    else 文本变化
        Q->>F: 计算 afterHash = sha256(new UTF-8 bytes)
        Q->>B: 写备份（原字节）名为 ts-rand-beforeHash-afterHash.md + fsync
        Q->>T: open wx + write + fsync + close
        Q->>T: hooks.beforeRename（可选，失败注入点）
        Q->>F: 复核磁盘 revision（每次重试都复核），冲突则中止\n        Q->>F: rename(temp, target)
        Q->>B: 按 retention 清理最旧备份
        Q->>L: unlink lock
        Q-->>Caller: changed=true + 新 revision + 备份路径
    end
```

失败时的行为：

- 锁等待超过 `lockTimeoutMs`（默认 3000）→ `LOCK_TIMEOUT`，不读不写。
- `baseRevision` 不匹配 → `CONFLICT`，不创建备份/临时文件。
- 校验失败或 mutator 抛错 → 原文件与备份目录均不变。
- 备份写入失败 → 操作失败，原文件不变。
- 临时文件写入或 `rename` 失败 → 删除临时文件与刚创建的备份，释放锁，原文件不变（`IO_ERROR`）。
- Windows 上并发读者短暂占用目标文件导致 `rename` 报 `EPERM/EBUSY/EACCES` 时，按 15ms 递增退避重试最多 8 次；持续失败才走上面的失败清理路径。
- 成功 `rename` 后清理旧备份失败被吞掉；不会把已完成的写入误报为失败。

### 备份链与撤销

备份文件名形如：

```text
1790000000000-a1b2c3d4-<before sha256>-<after sha256>.md
```

`undoTodoFile` 在同一把锁内只检查最新备份。备份时间序号同时参考目录中已有记录，避免 CLI 和 Host 在同一毫秒内写入时随机打乱顺序。

1. 没有备份 → `UNDO_UNAVAILABLE`。最新备份的 `afterHash` 不等于当前内容哈希 → `CONFLICT`，不跨过它向前搜索。
2. 面板撤销还须匹配归档时返回的 `undoId`（由源文件路径与该次备份名生成的非路径标识）。两个操作即使写后内容相同，也不能互相撤销。保留份数为 0 时不发可用标识。
3. 校验备份字节的 `beforeHash` 和文档格式，替换前再次检查当前版本，成功后才消费该备份。通用的 `undo --last` 可连续逐步回退；默认、自定义目录均按笔记分区；根目录中的旧版平铺备份不参与新链。

临时文件同步后以及每次 Windows 重试前，重新读取目标字节并比对版本。外部写入者不参与锁，复核和文件系统替换不是一个原子条件操作；仍不承诺跨应用事务。校验失败不覆盖磁盘上后来写入的内容。

### 分区、锁与只读状态

笔记身份按文件系统实际路径确定，文件尚未创建时解析最近的已有父目录。自定义 `backupDir` 是根目录；快照按完整源路径摘要隔离。锁和进程内队列跟随源笔记，不随根目录改变。替换前核对锁的持有者；旧持有者不会主动释放已变更归属的锁。文件系统不是跨进程事务，长时间阻塞、外部替换和机器崩溃仍需谨慎处理。

设置绑定时先记录配置版本，确认后再持有短期写锁，检查用户配置是否在等待期间变化。成功才更新当前 API 的绑定代次、文件和策略。用户配置保存绝对备份根目录，不把 profile 的覆盖写进用户文件。

`inspectTodoBackups` 与 `GET /backups` 不调用自动修复，不写锁或快照；只读状态可能在并发写入期间过时。实际撤销仍须锁内重新确认。热换绑、同名笔记区分、保留策略、旧版备份和 CLI 兼容说明见 [备份分区与检查](dsh-plugin.md#备份分区与检查)。

## 读取与今日视图

`readTodoFile` 一次打开文件句柄，读取字节并 `stat`，然后：

1. `decodeTodoBytes`：拒绝 BOM、非法 UTF-8、CR、NUL；
2. `parseDocument`：拆行、识别归档区、解析活动与归档任务、生成问题列表（缺失/重复 ID）；
3. 返回 `revision = sha256(bytes)`、`mtimeMs`、`size`、公开任务列表与诊断信息。

`getTodayView(source, date)` 接受原始文本、解析结果或任务数组：

- 只保留**未完成**任务；
- 条件：`scheduled <= date` **或** `due <= date`；
- 逾期判定：有 `due` 时看 `due < date`；没有 `due` 时才把 `scheduled < date` 视为逾期；
- 排序：逾期在前，再按「`due` 否则 `scheduled`」升序，再按优先级（highest → low），最后按 id；
- 返回 clone，不泄漏解析器的行号字段。

完整规则与测试覆盖见 [data-format.md](data-format.md) 和 `tests/today.test.js`。

## DSH 两端

### Host

`src/host/index.js` 是一个纯 ESM Cordis 插件：

```js
export const name = 'dsh-obsidian-todo'
export const inject = ['webServer']
export function apply(ctx, config) {
  // 先读 ~/.dsh/obsidian-todo.json（可用 DSH_OBSIDIAN_TODO_CONFIG 改路径），
  // 再用非空的 bundle 字段逐键覆盖，最后由 resolveTodoConfig 选唯一笔记
  const resolved = resolveTodoConfig(mergeExplicitConfig(readUserConfig(), config), process.env)
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/dsh-obsidian-todo',
    auth: 'required',
    handler: createTodoApi({ ... }),
  }), 'dsh-obsidian-todo: api route')
}
```

**关于鉴权的重要事实（本机 0.3.0-rc.5 源码核对）**：

- 旧版资料中的 `connection.requestRejection(req)` 已在 0.2.2-rc.2 的 Connection/Token 迁移中删除；安装包内的升级指南明确写着改用 `admit`，路由由 WebServer 统一准入。
- 在 0.3.0-rc.5 的 `@deepseek-ai/dsh-host-webserver` 中，`WebRoute` 的 `auth` 默认是 `'required'`。请求进入 handler 前，WebServer 触发 `webserver/authorize`，由 Connection 监听器检查 Host/Origin fence，并调用已注册的认证 provider；`required` 且无人作出允许决定时返回 503，被拒绝返回 401/403。
- 因此本插件显式声明 `auth: 'required'`，不保存、不读取、不转发任何 Cookie/token，也不重复实现一套鉴权。Host handler 不接收“文件路径”参数；文件只能来自插件配置/用户配置/环境变量。
- 本结论来自对 `dsh-host-webserver` 0.3.0-rc.5 的 `src/index.ts`、`dsh-client-connection` 的 `src/rpc-host.ts` 及 `docs/upgrade-guide/v0.2.2-rc.2/connection-page-peer/guide.zh.md` 的只读检查。2026-12-28 在 live DSH 0.4.0-rc.1 上做过未登录探测：不存在的路由返回 404，`/dsh-obsidian-todo/health` 返回 401（路由已注册并被准入拦截）；**没有用登录态请求逐项复核 0.4.0-rc.1 的 API 响应**。

`createTodoApi` 只做：

- 前缀白名单动作路由（`/health`、`/list`、`/backups`、`/setup`、`/create`、`/update`、`/toggle`、`/delete`、`/undo`、`/sync`）；
- JSON 请求体限制（默认 256 KiB）、类型/字段校验与错误映射；
- 调用核心文件函数，返回脱敏快照（不含绝对路径、文件正文、备份路径）；
- 错误详情去掉本地路径字段。

### Client

`src/client/index.tsx` 注册两类官方扩展点（均依据 0.3.0-rc.5 的 `dsh-client-ui-sidebar-right`、`dsh-client-ui-sidebar` 与 `dsh-client-ui-schedule` 源码）：

1. **右侧栏页**：
   - `ctx.sidebarRightTabs.register({ id: 'dsh-obsidian-todo/panel', kind: 'obsidianTodo', priority: 'extension', title, guide })`
   - `ctx.slots.register({ name: 'sidebar.right.pane.tab', key: 'dsh-obsidian-todo/panel' }, TodoPanel)`
2. **全局入口**：
   - `ctx.slots.register({ name: 'sidebar.footer.action', id: 'dsh-obsidian-todo', order: 80, label: '待办' }, Footer)`
   - 点击调用 `ctx.sidebarRight.openTab('obsidianTodo')`，打开或聚焦右侧栏页。

客户端服务注入声明 `inject = ['slots', 'sidebarRightTabs', 'sidebarRight']`；`package.json` 的 `dsh.client.inject` 声明加载顺序依赖的三个官方包（slots、sidebar、sidebar-right）。React 通过共享模块表的 `require('react')` / `require('react/jsx-runtime')` 获得，不随 bundle 打包第二份 React。

- 面板可见、未编辑、未忙时约每 4 秒拉取列表，并在重新聚焦时刷新。进入编辑、写入或选笔记时使以前的读取结果失效。`GET /list` 在 Host 开启自动补号后可能写盘；只读盘点请使用核心只读接口或 `sync --check`。
- 每个 Host 绑定有独立的 `bindingId`，每次成功换绑或重新启动均更新。进入请求时固定文件、备份目录和绑定标识；校验请求体后再核对绑定。选笔记和已进入存储层的写入互斥，取消不改变标识。配置已写但刷新失败时，旧列表停用。
- `editor.ts` 保存编辑开始时的字段和版本。冲突时，对每个字段比较「原始 / 本地 / 笔记」：本地没改就采用笔记，只有本地改就保留，两边改成相同值无需再写，改成不同值则由用户选择。核对后再次保存仍受版本保护。绑定变化、任务消失或不在当前视图时，草稿留在原行供复制，禁止向别的目标提交。
- 任务写请求的内容版本 `baseRevision`、目标版本 `bindingId`、归档快捷撤销的 `undoId` 各有用途，均不代替宿主鉴权。协议及兼容性见 [写操作共同规则](dsh-plugin.md#写操作共同规则)。

## 失败模式与边界

| 场景 | 行为 | 说明 |
|---|---|---|
| 文件被 Obsidian 修改后再从面板保存 | 409 `CONFLICT`；面板刷新快照并保留草稿 | 只重试已修改的字段；同字段冲突需逐项确认 |
| Obsidian 在“最终读取校验”后、`rename` 前写入 | 理论窗口内可能 last-writer-wins | 文件系统没有跨进程事务；锁只协调本项目写入者。窗口通常为毫秒级，已用 CAS 尽力缩小 |
| 进程在 `rename` 后、备份清理前崩溃 | 新文件已生效；旧备份可能多留一份 | 不影响正确性；下次写入按 retention 清理 |
| 进程在锁文件创建后崩溃 | 锁默认超过 30 秒才检查是否遗留；活跃进程或权限不足时保留，复核文件身份后才清理 | PID 复用可能导致保守等待。仅面向本机单用户；不同设备不共享进程表 |
| 文件是 CRLF/BOM | 422 / CLI `UNSUPPORTED_*` | 明确拒绝，不强行重写整个 vault 文件 |
| 任务缺少/重复 block id | 列表照常返回，`issues` 标注；不可按该 id 定位/编辑；`/sync` 或 `sync` 仅重写受影响任务行 | 首条重复 id 保留，其余分配新 id；缺失的分配新 id |
| 归档标记不成对/顺序错误 | `MALFORMED_DOCUMENT` | 不会猜测归档区边界 |
| 指针/表损坏、备份校验失败 | `IO_ERROR` / `UNDO_UNAVAILABLE` / `CONFLICT` | 不覆盖当前文件 |
| 文件不存在 | `/health` 200 且 `exists:false`；`/list` 与写操作 404 | 面板显示初始化指引；`POST /create` 不会隐式创建文件，需先 `init` |
| 未配置笔记路径 | `/health` 200 且 `configured:false`；列表和任务写入 503 `NOT_CONFIGURED` | 插件保持加载，面板可通过 `/setup` 选择笔记 |
| 外部删掉整个笔记 | 面板轮询发现 `NOT_FOUND` 后显示初始化/缺失页；不会自动重建覆盖 | `init` 由用户显式运行 |

## 候选版检查

- `src/core/regions.js` 为任务、归档、日记投影提供同一套受保护行号，不重排原文。`autoAssignIds: false` 可关闭 DSH profile 的列表自动补号。ID 修复先通过 `sync --dry-run` 检查，保留自定义锚点。
- `src/diary-sync.js` 在日记锁内备份，并校验待办来源、日记修订、锁归属及写后内容。不能把预览结果当作未来写入的授权或持久事务。
- `npm run check` 同时检查 NodeNext 使用方、SDK/Host 运行时与声明导出集合、打包清单和相对链接；`npm run test:browser` 另在真实浏览器临时配置中检查面板行为。原生选窗和 DSH 注册生命周期仍须隔离实测。

## 验证矩阵

下表保留旧版本的验证背景，不是本地候选版的远程 CI 或发布回执。

`tests/backups.test.js` 和 `tests/binding.test.js` 另覆盖分区、保留与配置冲突。`tests/panel-reliability.test.js`（构建产物的交互逻辑、受控时序和真实回环 HTTP）、`tests/reliability.test.js`（写前拒绝、备份及故障注入），并扩充 Host、配置测试。面板测试替代了挂载和 Hook 环境，不等同于真实 DSH UI。下表中的实机记录保留其历史版本范围。

| 范围 | 验证方式 | 结果 |
|---|---|---|
| 核心 Markdown/文档/日期/ID/今日视图/投影 | `tests/*.test.js` 直接用 Node 断言 | 已运行通过 |
| 文件并发、CAS、撤销链、原子写失败注入、watch、锁超时、编码拒绝 | `tests/store.test.js` 临时目录真实文件系统 | 已运行通过（Windows 本机） |
| CLI 全命令、退出码、JSON/人类输出、demo、watch 子进程 | `tests/cli.test.js` 真实 spawn | 已运行通过（Windows 本机） |
| Host HTTP 全路由、错误映射、请求限制、配置解析、插件注册 | `tests/host.test.js` 本地回环 `http.createServer` + 假 Cordis ctx | 已运行通过（未经过 DSH 登录态） |
| 客户端 bundle 构建与模块加载导出 | `scripts/build-client.mjs`、`tsc --noEmit`、`tests/client-build.test.js` VM 加载 | 已运行通过（该单项只做 VM 加载；浏览器 mock 渲染见下行） |
| 客户端组件交互（本地 mock 浏览器页） | 真实 `lib/client.js` + 真实 Host API + 演示数据，在本地 Chromium 中自动化：快速添加、展开编辑、勾选、移除确认、撤销、外部新增无 ID、修复 ID、浅/深 token 截图 | 已运行通过（脚本为本地 `.scratch` 冒烟，未纳入 CI；**不是 DSH live 壳**） |
| 用户配置/setup CLI：创建/改绑/相对路径/默认笔记/非法输入不落配置 | `tests/user-config.test.js` 临时目录 + 真实 CLI spawn | 已运行通过（Windows 本机） |
| Host 配置优先级：空占位不覆盖用户配置、非空 bundle 字段覆盖、环境变量回退/被 notePath 覆盖 | `tests/host.test.js` 隔离 `DSH_OBSIDIAN_TODO_CONFIG` + 临时配置 | 已运行通过 |
| GitHub Actions 矩阵 | `.github/workflows/ci.yml` | 已运行通过（2026-12-28，Ubuntu/Windows × Node 22/24 四个 job 全部 success） |
| live DSH 安装、重载、右侧栏验收 | Windows 11 + DSH Desktop 0.3.0-rc.5 | 已验收（2026-12-26 至 12-28：真实笔记读写、勾选、撤销、外部同步、自动补 ID、日记投影） |
| DSH 0.4.0-rc.1 升级后加载 | 本机 live 未登录探测 + 安装包源码复核 + 运行中 UI 观察 | Host 路由已注册并受准入保护（health 401 / 未知路由 404）；侧栏「待办」入口可见；未逐项重跑面板读写 |
| `dsh plugin add` 安装路径 | 隔离 `DSH_HOME` 运行 DSH 0.4.0-rc.1 自带 `dsh plugin --profile demo add <tgz>` + `--dump-config` | 依赖写入、bundles 自动登记、合成配置出现 `# == dsh-obsidian-todo` 层 |
| Linux/macOS 桌面端、DSH 0.4.0 正式版及以后 | — | **未验证** |
