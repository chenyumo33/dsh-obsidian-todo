# dsh-obsidian-todo

[![CI](https://github.com/chenyumo33/dsh-obsidian-todo/actions/workflows/ci.yml/badge.svg)](https://github.com/chenyumo33/dsh-obsidian-todo/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](https://nodejs.org/)

把**个人待办**放在一条独立、可读的 Obsidian Markdown 笔记里，用 DeepSeek Harness（DSH）右侧栏随时查看和勾选；CLI 与核心库让同一份数据脱离 DSH 也能完整使用。

这不是 AI 任务看板，不保存第二份待办 JSON，也不要求安装 Obsidian 插件才能读写。Obsidian 负责长期拥有数据，DSH 只是一扇轻量的窗口。

## 目录

- [它解决什么](#它解决什么)
- [功能](#功能)
- [架构](#架构)
- [快速开始](#快速开始)
- [配置：指向你的 Obsidian 笔记](#配置指向你的-obsidian-笔记)
- [接入 Obsidian](#接入-obsidian)
- [在 DSH 里加载](#在-dsh-里加载)
- [界面说明](#界面说明)
- [界面预览](#界面预览)
- [数据格式](#数据格式)
- [同步、冲突与备份](#同步冲突与备份)
- [CLI 速查](#cli-速查)
- [HTTP API 速查](#http-api-速查)
- [日记投影](#日记投影)
- [隐私与安全](#隐私与安全)
- [测试、构建与质量门](#测试构建与质量门)
- [已知限制与未验证项](#已知限制与未验证项)
- [Roadmap](#roadmap)
- [贡献与许可](#贡献与许可)

## 它解决什么

个人待办散在日记里时，很容易出现三份状态：任务笔记一份、日记里复制一份、AI 或面板里再存一份。随后就是「昨天勾了、今天又出现」「日记被例行任务整段重写」。

本项目采用一个很窄的约束：

1. **唯一事实源（SSOT）** 是一篇独立 Markdown 总待办笔记，Obsidian 可以直接打开、阅读、勾选、编辑。
2. **DSH 待办面板** 和 **CLI** 只是这份笔记的前端，不缓存另一份待办数据。
3. **日记** 只放指向任务的 wikilink 投影，不复制 checkbox，不保存状态。

## 功能

| 部分 | 能力 |
|---|---|
| 核心库 | 解析/序列化 Tasks 风格 Markdown；标题、缩进详情、计划/截止/完成日期、优先级、稳定 block id；归档；修复缺失/重复 ID；今日视图；纯函数投影 helper |
| 存储层 | 只改目标块的字节级编辑；SHA-256 修订号 CAS；进程内队列 + 跨进程锁；临时文件 + fsync + rename 原子写；备份链逐步撤销；轮询 watch |
| CLI | `init / list / show / add / edit / done / undo / remove / sync / project / watch / demo`；`--json` 与人类可读输出；任意 `--file`；另有 `dsh-todo-sync-diary` 安全投影到日记、`dsh-todo-setup` 绑定任意 Obsidian 笔记 |
| DSH Host | Cordis bundle 插件；同源 `/dsh-obsidian-todo` HTTP 路由；经 DSH `WebServer` 的 `auth: 'required'` 准入；启动时读取用户级 `~/.dsh/obsidian-todo.json`（空占位不覆盖用户配置），也可用 `vaultPath` / `notePath` 显式配置 |
| DSH Client | 右侧栏 `sidebar.right.pane.tab` 面板 + `sidebar.footer.action` 全局入口；快速添加、列表、展开编辑详情与日期/优先级、勾选、删除确认与撤销、同步状态、外部冲突恢复 |
| 工程化 | Node 内置测试、TSX 类型检查、esbuild 客户端产物、GitHub Actions（Ubuntu/Windows × Node 22/24）、MIT、文档与 ADR |

稳定性设计的关键取舍见 [ADR-0001](docs/adr/0001-markdown-ssot.md)，完整设计见 [架构说明](docs/architecture.md)。

## 架构

```mermaid
flowchart LR
    V["Obsidian Vault<br/>独立总待办笔记（唯一事实源）"]
    D["日记里的 wikilink 投影<br/>（无 checkbox，不存状态）"]
    C["核心库<br/>Markdown + CAS + 原子写 + 备份链"]
    CLI["CLI<br/>dsh-todo"]
    H["DSH Host 插件<br/>/dsh-obsidian-todo"]
    UI["DSH 右侧栏面板<br/>+ sidebar.footer.action"]

    V <-->|直接读写同一文件| C
    C --> CLI
    CLI -. 仅输出 markdown；不直接写日记 .-> D
    C <-->|同源 HTTP / 本地回环| H
    H <-->|JSON + baseRevision| UI
    D -.->|点链接回到原始任务块| V
    O["Obsidian 编辑器"] <-->|外部修改| V
```

Host 与 Client 只交换同一份笔记的快照与写操作，没有本地任务数据库。所有数据流详见 [docs/architecture.md](docs/architecture.md)。

## 快速开始

要求 Node.js ≥ 22（核心库、CLI 与测试不依赖 DSH；Windows / Linux / macOS 均可运行）。

```bash
git clone https://github.com/chenyumo33/dsh-obsidian-todo.git
cd dsh-obsidian-todo
npm ci
npm run check          # 重新构建客户端、类型检查、跑全部测试

node src/cli/index.js demo          # 在 ./dsh-todo-demo 生成一套可直接试用的示例库
node src/cli/index.js list --today --file "./dsh-todo-demo/待办.md"
```

> 不想每次都敲 `node src/cli/index.js`？运行一次 `npm link`（或 `npm install -g .`）后即可直接用 `dsh-todo`、`dsh-todo-setup`、`dsh-todo-sync-diary`。不 link 也不影响任何功能：下文命令都能用 `node src/cli/...` 直接执行。

`demo` 只在空目录中创建示例，不触碰任何真实 vault。它会生成：

- `待办.md`：四条任务（一条逾期、两条今天、一条以后），带详情、计划/截止日期和优先级；
- `日记-示例.md`：包含今日 wikilink 投影的示例日记，用来演示「日记不复制 checkbox」。

不安装依赖也可以直接运行 CLI（核心零运行时依赖）：

```bash
node src/cli/index.js --help
node src/cli/index.js init --file notes/我的待办.md
node src/cli/index.js add "写周报" --file notes/我的待办.md --detail "整理本周进展" --due 2026-01-03 --priority high
node src/cli/index.js list --today --file notes/我的待办.md --date 2026-01-03
node src/cli/index.js done <id> --file notes/我的待办.md
```

`npm run check` 当前会运行 **94 条测试**（核心解析、块改写、ID/日期、今日视图、投影、日记同步、自动补 ID、用户配置/setup CLI 含非法输入校验、Host 配置优先级、文件并发/冲突/原子写失败/watch、CLI、Host HTTP、客户端产物）。

## 配置：指向你的 Obsidian 笔记

插件不把任何人的 vault 路径写进仓库；**每个使用者用一条命令绑定自己的笔记**。配置存在用户主目录，不在 GitHub、不在 npm 包里，也不会被下一次更新覆盖。

### 推荐：用户级配置文件

在仓库目录（或解压后的包目录）里执行——不管 `dsh-todo-setup` 有没有全局命令，`node src/cli/setup.js` 都能直接跑：

```bash
# 绑定库里已有的一篇笔记（相对 vault 根目录）
node src/cli/setup.js --vault "<你的 Obsidian 库根目录>" --note "待办/我的待办.md"

# 还没有待办笔记：--init 会创建它（已有笔记不会被覆盖）
node src/cli/setup.js --vault "<你的 Obsidian 库根目录>" --note "待办/我的待办.md" --init

# 只给 vault 目录：默认绑定库内的 DSH待办.md（没有就加 --init 创建）
node src/cli/setup.js --vault "<你的 Obsidian 库根目录>" --init

# 直接给某一篇笔记的路径（相对路径按当前目录解析后存为绝对路径）
node src/cli/setup.js --file "<绝对路径>/待办/我的待办.md" --init

# 查看当前绑定（不改任何文件）
node src/cli/setup.js --show
```

已经 `npm link` 或 `npm install -g` 装过命令的话，把 `node src/cli/setup.js` 换成 `dsh-todo-setup` 即可；在安装过 tgz 的 profile 目录里也可以直接 `node node_modules/dsh-obsidian-todo/src/cli/setup.js ...`。

它写入：

```text
~/.dsh/obsidian-todo.json      （Windows：C:\Users\<你>\.dsh\obsidian-todo.json）
```

示例内容（`--vault` + `--note` 模式）：

```json
{
  "vaultPath": "D:/Notes/MyVault",
  "notePath": "待办/我的待办.md"
}
```

`--file` 模式只写 `notePath`（绝对路径）并移除 `vaultPath`：

```json
{
  "notePath": "D:/Notes/MyVault/待办/我的待办.md"
}
```

字段含义：

| 字段 | 含义 |
|---|---|
| `vaultPath` | Obsidian 库根目录（绝对路径）。只有它时，笔记 = `vaultPath` + `defaultNoteName`（默认 `DSH待办.md`） |
| `notePath` | 待办笔记路径：相对 `vaultPath`，或绝对路径（`--file` 模式存绝对路径） |
| `defaultNoteName` | 可选，`vaultPath` 回退时使用的文件名，默认 `DSH待办.md` |

`dsh-todo-setup` 的校验规则（任何一步失败都**不会**写入或改动已有配置）：

- `--vault` 必须是已存在的目录；相对 `--note` 必须位于该库内，且目标笔记必须已存在（除非加 `--init`）；
- `--init` 在笔记不存在时创建初始待办（含缺失的上级目录）；笔记已存在时**不覆盖**，直接绑定；
- 目标笔记必须能按本项目格式读取（UTF-8 无 BOM、LF；见[数据格式](#数据格式)），否则拒绝绑定；
- `--vault` 与 `--file` 只能二选一；`--vault` 单独使用时会把笔记重置为该库的默认笔记（`DSH待办.md`），不会沿用上一次别的库的 `notePath`。

**生效时机**：Host 只在启动时读取配置，所以运行 `dsh-todo-setup` 后要**重启 DSH**（重新打开桌面端，或重启加载该 profile 的进程）。之后在 Obsidian 里改同一篇笔记会在 4 秒内同步到面板。

**改绑**：重新运行 `dsh-todo-setup ...` 指向新笔记（或用 `--file` 换模式），再重启 DSH。想换回"库里默认笔记"就只传 `--vault`（必要时加 `--init`）。`--show` 会打印配置文件路径、已保存字段、生效笔记以及该文件当前是否存在。

### 其他方式与优先级

- 环境变量 `DSH_OBSIDIAN_TODO_FILE=<笔记路径>`：仅在 `notePath` 为空时生效；有 `vaultPath` 时相对路径相对库根解析，否则相对 DSH 进程 cwd。设置了它且 `notePath` 为空时，它优先于 `vaultPath` + 默认文件名。
- 高级部署：在 **profile 自己的 `cordis.patch.yml`**（不是包里那份文件）里按 `id` 覆盖 `dsh-obsidian-todo` 行的 `config` 字段。
- 合并顺序：Host 先读用户级配置，再逐键合并 bundle/profile 里的**非空**显式字段（空字符串、`null`、空白字符串忽略，因此仓库自带的空占位不会抹掉用户配置）；然后按 **`notePath` > `DSH_OBSIDIAN_TODO_FILE` > `vaultPath` + `defaultNoteName`** 选择唯一笔记。用户配置里 `notePath` 非空时，环境变量不会覆盖它。仓库自带 [cordis.patch.yml](cordis.patch.yml) 只有空占位路径，因此**正常安装后没有额外配置时插件会加载但不绑定文件（显示配置指引），不会误读写别人的笔记**。
- 用户配置文件路径可用 `DSH_OBSIDIAN_TODO_CONFIG=<json路径>` 覆盖（多环境或测试用）；`dsh-todo-setup` 与 Host 都读同一个变量。

### 从 GitHub 安装到 DSH 的完整顺序

下面以 **DSH Desktop 0.4.0-rc.1 / Windows 11** 实测的 CLI 行为为准。`dsh plugin ... add` 是在隔离的 `DSH_HOME` 下用 `--profile demo` 实测的（依赖写入、`dsh.profile.bundles` 自动追加、`dsh --profile demo --dump-config` 出现 `# == dsh-obsidian-todo` 层），**没有在真实 `desktop` profile 上重装**；0.3.0-rc.5 的手工装法与验收记录见 [docs/dsh-plugin.md](docs/dsh-plugin.md)。Linux/macOS 桌面端未实机验证。

```bash
git clone https://github.com/chenyumo33/dsh-obsidian-todo.git
cd dsh-obsidian-todo
npm ci
npm run check
npm pack                       # 得到 dsh-obsidian-todo-0.3.0.tgz
```

1. 确认 `dsh` 命令可用。DSH Desktop 自带 CLI 启动器 `<DSH 安装目录>\resources\runtime\cli\bin\dsh.cmd`（例如 `C:\Program Files\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd`；不在 PATH 里就直接用完整路径）。`dsh plugin --help` 应提示它把参数转发给 profile 目录里的 pnpm。
2. 把 tgz 装进桌面端使用的 profile（默认名 `desktop`）：

   ```powershell
   dsh plugin --profile desktop add "<绝对路径>\dsh-obsidian-todo-0.3.0.tgz"
   ```

   该命令将包管理转发给 pnpm，并在包声明了 `dsh.bundle` 时自动把 `dsh-obsidian-todo` 追加到 `dsh.profile.bundles`。建议先退出 DSH Desktop 再装；装完重新启动。
3. 写入用户级绑定（不需要改仓库或包内任何文件）：

   ```bash
   node src/cli/setup.js --vault "<你的 Obsidian 库根目录>" --note "待办/我的待办.md" --init
   ```

   它会创建/校验笔记并写入 `~/.dsh/obsidian-todo.json`；也可以换成 `--file "<绝对路径>.md" --init` 或只给 `--vault`（默认 `DSH待办.md`）。
4. 重启 DSH Desktop，打开右侧栏的「待办」页，或点侧栏底部的「待办」入口。在 Obsidian 里直接改同一篇笔记，4 秒内自动同步；手写 `- [ ] 标题` 没有 block id 也会由 Host 自动补。
5. 换笔记：重复第 3 步指向新笔记，再重启 DSH。

> 没有 `dsh plugin` 命令的旧版本（如 Windows 上的 0.3.0-rc.5）按 [docs/dsh-plugin.md](docs/dsh-plugin.md) 的手工步骤把包加入 profile 的依赖与 bundle 列表即可；装好后同样用第 3–5 步配置，完全不需要改包内文件。

## 接入 Obsidian

1. 在 Obsidian 库中选一个位置作为总待办，例如 `我的待办.md`。它使用 UTF-8 无 BOM、LF 换行。
2. 用 CLI 初始化（不会覆盖已有文件）：

   ```bash
   node src/cli/index.js init --file "<你的 Obsidian 库路径>/我的待办.md"
   ```

   （已 `npm link` 的话可简写为 `dsh-todo init ...`。）也可以在已有笔记里直接写 `- [ ] 标题 ^td-YYYYMMDD-xxxxxx` 任务行；缺少 ID 的条目会在面板轮询 `/list` 时自动补号，也可用 `node src/cli/index.js sync --file ...` 一次性修复。
3. 用 `node src/cli/setup.js --vault "<库根>" --note "我的待办.md"` 把它绑定给 DSH，见 [配置](#配置指向你的-obsidian-笔记)。
4. 用 Obsidian 打开检查：任务显示成普通复选框，缩进详情正常，归档区在文末。

**Obsidian Tasks 是可选依赖，不是运行前提。** 核心格式使用 Tasks 风格的 emoji 元数据，所以装了 Tasks 插件会获得更强的查询/渲染体验；没装时就是可读可勾的普通 Markdown 任务。安装与配置 Tasks 的方式请以该插件官方说明为准。

日记集成方式见 [日记投影](#日记投影)。v0.2.0 起可用 `dsh-todo-sync-diary` 主动把总待办投影进日记：默认 dry-run，`--write` 才写，只替换 `dsh-todo:projection` 标记区，写前备份+写后校验，绝不整文件重写。接入步骤见 [docs/diary-integration.md](docs/diary-integration.md)。

## 在 DSH 里加载

源码中的 Host/Client 半按 DSH **0.3.0-rc.5** 的公开扩展接口编写，并在 **0.4.0-rc.1** 上复核了加载路径：

- Host：`ctx.webServer.register({ kind: 'prefix', path, auth: 'required', handler })`，由 DSH 的 `webserver/authorize` 完成来源校验与登录校验；
- Client：`ctx.sidebarRightTabs.register(...)` + `ctx.slots.register({ name: 'sidebar.right.pane.tab', key })`，以及 `sidebar.footer.action` 入口。

> **验证范围（2026-12-28）**
>
> - **DSH Desktop 0.3.0-rc.5 / Windows 11**：完整 live 验收——装入、重启加载、右侧栏真实 Obsidian 笔记读写、勾选、撤销、外部改动数秒同步、手写任务自动补 ID、日记 wikilink 投影均有实际运行证据。
> - **DSH Desktop 0.4.0-rc.1 / Windows 11**：升级后实测插件仍被加载——未登录访问 `/dsh-obsidian-todo/health` 返回 401，而同一时刻不存在的路由返回 404（说明 Host 路由已注册且被 WebServer 准入拦截）；侧栏底部出现插件注册的「待办」入口；安装包内 `dsh-host-webserver` 的 `register(route)`、`dsh-client-ui-sidebar-right` 的 `sidebarRightTabs` 与 `dsh-client-ui-sidebar` 的 `sidebar.footer.action` 仍在。**没有在 0.4.0-rc.1 上逐项重跑面板读写交互。**
> - **兼容范围**：`engines.dsh` 为 `>=0.3.0-rc.5 <0.4.0`。按 DSH 的 `includePrerelease` 语义，它接受 0.4.0 预发布版（当前安装的 0.4.0-rc.1 满足），但拒绝 0.4.0 正式版及之后版本（未验证，会被 DSH 安装/启动检查拒绝）。Linux/macOS 桌面端未实机验证；核心库/CLI 的自动测试在 CI 中覆盖 Ubuntu 与 Windows、Node 22/24（GitHub Actions 已于 2026-12-28 实际运行通过，四个 job 全部 success）。自动测试当前共 **94 条**。
> - 不同 DSH 小版本的 profile 安装入口可能不同；[docs/dsh-plugin.md](docs/dsh-plugin.md) 提供接入步骤、手工兜底与排障。

从 GitHub 安装的完整命令见上文 [从 GitHub 安装到 DSH 的完整顺序](#从-github-安装到-dsh-的完整顺序)。摘要：

```bash
npm ci
npm run check
npm pack                     # 生成 dsh-obsidian-todo-0.3.0.tgz，用于本地安装
dsh plugin --profile desktop add "<绝对路径>/dsh-obsidian-todo-0.3.0.tgz"
node src/cli/setup.js --vault "<你的 Obsidian 库路径>" --note "待办/我的待办.md" --init
# 重启 DSH，打开右侧栏的「待办」，或点击侧栏底部的「待办」入口
```

没有配置笔记路径时，插件仍能加载，但只有 `/health` 可用；面板会显示配置指引。

## 界面说明

右侧栏面板提供：

- **快速添加**：输入标题回车保存；可选截止日期与优先级。
- **三种视图**：「全部」「今日」「已完成」，带数量与空状态。
- **任务卡片**：勾选框、标题、详情单行预览、计划/截止/完成日期标签、逾期天数、优先级。
- **展开编辑**：点击标题展开，编辑标题、多行详情、计划日期、截止日期、优先级；详情以缩进形式写回任务行下方。
- **移除（归档）**：行尾 `×` 或编辑区「移除…」，需要二次确认；移入归档后提示条提供「撤销」。
- **同步状态**：右上角显示「已同步 HH:MM」/「同步中」/「同步失败」并支持手动刷新；每 4 秒轮询外部变化。
- **外部冲突**：保存/勾选时若文件已被 Obsidian 改动，自动载入最新版本并提示；编辑中的草稿保留，可再次保存。
- **自动补 ID**：Obsidian 里新建但没有 block id 的任务，DSH host 轮询 `/list` 时自动原子补号，只改受影响的任务行，无需手动点击；并发编辑冲突时下一轮自动重试。原「修复 ID」按钮保留为兜底。
- **主题**：优先使用 `--dsw-alias-*` 设计 token，带浅色回退值；适配窄右侧栏与键盘焦点。

### 界面预览

以下图片是用**仓库内真实构建产物 `lib/client.js` + 真实 Host API**，在本地 Chromium 的 mock 页面（不是 DSH 壳）里运行并自动交互后截取的，用于展示组件外观与验证基本流程。**它们不是 DSH live 截图**；DSH 壳内（0.3.0-rc.5）已做过人工功能验收，但仓库没有随附 DSH 壳内截图。

| 浅色主题 | 深色主题 token |
|---|---|
| ![浅色主题待办面板](docs/assets/panel-light.png) | ![深色主题待办面板](docs/assets/panel-dark.png) |

![展开编辑详情、日期与优先级](docs/assets/panel-light-editor.png)

## 数据格式

完整语法见 [docs/data-format.md](docs/data-format.md)。最小示例：

```markdown
# 我的待办

- [ ] 写周报 ⏫ ⏳ 2026-01-31 📅 2026-02-02 ^td-20260131-abc123
  整理本周完成事项。
  - 数据来自项目周报

- [x] 买牛奶 🔼 ✅ 2026-01-31 ^td-20260131-def456
```

要点：

- 顶层 `- [ ]` / `- [x]` / `- [X]` 是任务；缩进续行（普通段落或子 bullet）是详情，MVP 不把嵌套 checkbox 当独立任务。
- 日期只接受有效 `YYYY-MM-DD`（无时刻）：`⏳` 计划、`📅` 截止、`🛫` 开始、`➕` 创建、`✅` 完成、`❌` 取消。
- 优先级：🔺 最高 `highest`、⏫ 高 `high`、🔼 中 `medium`、🔽 低 `low`。
- 行尾 `^td-YYYYMMDD-xxxxxx` 是稳定 block id（6 位小写 base36 随机后缀，生成时检查碰撞）。
- 未知 emoji/自由文本保留在标题里；元数据顺序任意；非法日期字面量留在标题中，不变成字段。
- 归档区由一对 `<!-- dsh-todo:archive:start -->` / `<!-- dsh-todo:archive:end -->` 标记界定，活动视图不加载归档任务。
- 文件必须是 UTF-8 无 BOM、LF 换行。BOM、CRLF/CR、NUL、非法 UTF-8 会被明确拒绝，不静默规范化，以免破坏未触碰的字节。

## 同步、冲突与备份

- **锁**：同一文件在进程内按路径排队；跨进程用备份目录里的独占 `lock` 文件（默认最多等 3 秒，30 秒视为陈旧锁）。
- **CAS**：每次读取返回 `revision`（文件字节的 SHA-256）。写操作可带 `baseRevision`，不匹配时返回 `CONFLICT`，不覆盖任何内容。DSH 面板的所有写操作都携带它。
- **原子写**：先写同目录临时文件、`fsync`、再 `rename`，避免读到半截文件；保留原文件权限位。Windows 上并发读者短暂占用目标文件导致的 `EPERM/EBUSY/EACCES` 会按短退避重试 8 次，持续失败仍返回 `IO_ERROR` 并保留原文件。
- **只改目标块**：更新只替换目标任务行/详情块；新增在插入点添加字节；其他任务、标题、归档、说明文字保持原样。
- **备份链**：每次成功写入前，把原字节保存到待办文件旁的 `.dsh-todo-backups/<文件名>-<路径哈希>/`，文件名记录写入前后哈希。默认保留最近 20 份。
- **撤销**：`undo` 只能恢复「当前文件哈希等于某次备份的 afterHash」的最新操作，所以外部修改之后不会拿旧备份覆盖新内容；连续撤销沿备份链逐步后退。
- **尾部换行**：新增/归档保持原文件「末尾有无 `\n`」的策略；编辑只替换目标块，自然保留。
- **watch**：`watchTodoFile` 采用轮询（默认 750 ms），只在内容哈希变化时报告 `changed/created/removed/error`，同内容 touch 不误报。
- **外部写入的边界**：Obsidian 不参与本项目的锁；读写窗口内若 Obsidian 在我们最后一次读取之后、rename 之前又写入，存在极小的 last-writer-wins 窗口。这是本地文件方案的已知边界，见 [架构说明](docs/architecture.md#失败模式与边界)。

## CLI 速查

| 命令 | 作用 |
|---|---|
| `init --file <path>` | 新建待办笔记；已有文件时报错不覆盖 |
| `list [--all] [--today] [--date YYYY-MM-DD]` | 列表；`--all` 包含归档；`--today` 今日视图（含 `status/overdueDays/counts`） |
| `show <id>` | 查看完整字段与详情，支持归档任务 |
| `add <标题...> [--title <标题>] [--detail <文本>] [--detail-file <文件>] [--scheduled <日期>] [--due <日期>] [--priority highest\|high\|medium\|low]` | 添加任务；还会接受 `--start/--created/--completed` |
| `edit <id> [--title ...] [--detail ...] [--detail-file ...] [--clear-detail] [--scheduled ...] [--due ...] [--priority ...]` | 修改字段；日期/优先级用 `none` 清除 |
| `done <id>` | 标记完成并写入 `✅ 今天` |
| `undo <id>` | 把该任务恢复为未完成（清除 `✅`） |
| `undo [--last]` | 不带 id（或 `--last`）撤销上一次文件写操作，包括移除归档 |
| `remove <id>` | 软删除：移入文末归档区；之后可用 `undo` 恢复 |
| `sync [--check]` | 修复任务行缺失/重复 block id；`--check` 只检查，有问题时退出码 1 |
| `dsh-todo-setup --vault <库根> [--note <相对路径>] [--init]` / `--file <路径> [--init]` / `--show` | 写入或查看用户级绑定（`~/.dsh/obsidian-todo.json`）；见[配置](#配置指向你的-obsidian-笔记) |
| `project [--note <笔记名>] [--date YYYY-MM-DD]` | 输出带投影标记的今日 wikilink 块；**只写 stdout，不写日记** |
| `dsh-todo-sync-diary --file <总待办> --diary <日记> --note <链接笔记名> --date YYYY-MM-DD [--write]` | 把总待办投影进日记；默认 dry-run；`--write` 才写（写前备份、标记区替换、读回校验） |
| `watch [--interval <ms>]` | 轮询监视，JSON 模式输出 NDJSON 事件，Ctrl+C 退出 |
| `demo [--dir <空目录>]` | 生成自包含示例库，不碰真实 vault |

全局：`--file/-f <path>` 或环境变量 `DSH_OBSIDIAN_TODO_FILE`；`--json` 输出机器可读 JSON；`--help`、`--version`。

退出码：`0` 成功；`1` 运行/校验/未找到/冲突等错误（`sync --check` 发现 ID 问题也是 1）；`2` 用法错误。

## HTTP API 速查

前缀 `/dsh-obsidian-todo`，JSON，同源。除 `/health` 与 `/list` 外均为 `POST`，且写操作必须携带字符串 `baseRevision`。

| 方法与路径 | 请求体 | 说明 |
|---|---|---|
| `GET /health` | — | 配置/文件存在/可读状态；不返回绝对路径 |
| `GET /list` | — | `{ok, revision, mtimeMs, size, noteName, tasks, archivedCount, issues, duplicateIds, counts}` |
| `POST /create` | `{baseRevision, title, detail?, scheduled?, due?, priority?, ...}` | 新建任务 |
| `POST /update` | `{id, baseRevision, patch: {title?, detail?, scheduled?, due?, priority?}}` | 修改任务 |
| `POST /toggle` | `{id, baseRevision, completed?}` | 设置/切换完成 |
| `POST /delete` | `{id, baseRevision}` | 移入归档；返回新快照 |
| `POST /undo` | `{baseRevision}` | 撤销最近一次符合条件的写入（链式） |
| `POST /sync` | `{baseRevision}` | 修复缺失/重复 block id，返回 `assignments` |

错误统一为 `{ok:false, error:{code, message, details?}}`。常见 HTTP 映射：400 校验、404 文件或任务不存在、409 冲突/重复 ID/无法撤销、422 编码或归档标记错误、423 取锁超时、503 未配置。详细示例与鉴权说明见 [docs/dsh-plugin.md](docs/dsh-plugin.md)。

## 日记投影

日记只做投影：`renderWikilinkProjection` 把某日视图渲染成带固定标记的 wikilink 列表，**不含 checkbox**：

```markdown
<!-- dsh-todo:projection:start -->
### 今日待办 · 2026-01-31

- [[我的待办#^td-20260130-a1b2c3|交本周实验报告]] · 逾期 1 天 · 最高 · 截止 2026-01-30
<!-- dsh-todo:projection:end -->
```

`upsertProjectionBlock(diaryText, block)` 是纯函数：已有标记时只替换标记区，其他字节不变；没有时追加。纯函数本身不写文件；要写入真实日记必须显式运行 `dsh-todo-sync-diary ... --write`（默认 dry-run，只打印不写；写前备份、替换标记区、写后校验），项目不会在后台自动写日记。若要把日记例行脚本接上，必须让例行任务尊重投影标记区，而不是整文件覆盖；步骤和核对清单见 [docs/diary-integration.md](docs/diary-integration.md)。

## 隐私与安全

- 默认只在本机运行；不联网、不遥测、不需要账号。
- 仓库与示例不含真实待办、真实 vault 路径、学号、电话、token 或 cookie；没有把任何个人绝对路径写进源码或默认配置。
- Host 路由默认 `auth: 'required'`，靠 DSH 自带的来源/登录校验，不自行处理凭据；不接受客户端传入文件路径。
- 备份目录包含旧版待办原文，属于本地隐私数据；请像保护 vault 一样保护它。
- 不要把未加鉴权的 `createTodoApi()` 直接暴露到网络。详见 [SECURITY.md](SECURITY.md)。

## 测试、构建与质量门

```bash
npm ci
npm run build       # esbuild 生成 lib/client.js
npm run typecheck   # tsc --noEmit -p tsconfig.client.json
npm test            # node --test "tests/*.test.js"
npm run check       # 以上三步依次执行
```

测试使用 `os.tmpdir()` 下的临时目录并在结束后清理；不读写真实 vault，不安装到 live DSH，不重启 DSH（live 安装与验收是单独的手工步骤，见上文验证范围）。CI 在 Ubuntu 与 Windows 上分别用 Node 22、24 执行安装、构建、`git diff --exit-code -- lib/client.js`、类型检查、测试与 `npm pack --dry-run`。GitHub Actions 已于 2026-12-28 实际运行通过（四个 job 全部 success）；本地 Windows（Node 24）也已通过 `npm run check`。

## 已知限制与未验证项

- **DSH 版本与平台验证边界**：Windows 11 + DSH Desktop 0.3.0-rc.5 已完整验收；0.4.0-rc.1 已实测加载（Host 路由已注册、侧栏「待办」入口可见），未逐项重跑面板读写交互；Linux/macOS 桌面端、DSH 0.4.0 正式版及以后版本未验证（`engines.dsh` 也会拒绝 0.4.0 正式版及以后版本）。
- **单任务文件、单用户**：一个配置只指向一个待办笔记；不合并多库，不做账号系统。
- **日期无时刻**：沿用 YYYY-MM-DD；不处理时区/提醒；提醒请用 DSH 自己的 schedule 能力。
- **详情模型简单**：详情是任务行下的缩进文本；嵌套 checkbox 不单独解析；任务正文里的代码块若包含顶层 `- [ ]` 行会被当作任务（MVP 不解析围栏代码）。
- **保留的未知元数据**：Tasks 的 recurrence（🔁）等未识别 emoji 会留在标题文本中，不会被结构化编辑；如果 Tasks 插件对它有特殊语义，标题里剩余部分可能影响体验。
- **归档区由标记管理**：不要手工移动/删除标记行中的任何一个；归档后的任务不参与活动视图，`undo` 恢复依赖备份链仍存在。
- **外部写入竞态**：Obsidian 的无锁写入与我们的 CAS 检查之间存在极小窗口（见架构文档）。
- **备份不是无限的**：默认只保留 20 份；重要 vault 请另用 Obsidian Sync/Git 等常规备份。
- **可选 Tasks 查询块未实现**：当前只提供零依赖、确定性的 wikilink 投影 helper；不声称兼容某个特定版本的 Tasks 查询语法。
- **Windows 文件语义**：rename 替换在 Windows 上受其他程序持有句柄影响；失败会保留原文件并清理临时文件，但 UI 只显示错误，不自动重试。
- **Client 端无独立单元测试**：客户端逻辑在 `src/client/logic.ts` 中，核心等价算法有完整测试，TSX 通过类型检查与 bundle 加载测试；未在真实 DOM 中做端到端交互测试。

## Roadmap

- 在 DSH 0.4.0-rc.1 及后续版本逐项回归面板读写交互，补充 Linux/macOS 桌面端验收与版本矩阵；
- 可选「隐藏已完成」「按优先级/截止排序切换」「搜索」；
- 按需增加 Obsidian Tasks 查询块模板（先核对目标 Tasks 版本语法）；
- 客户端组件级测试（jsdom + Testing Library）与可访问性检查；
- 更多冲突场景的模糊测试与跨进程并发压力测试；
- 可选的只读导出（JSON/Markdown 报表），但仍不引入第二份事实源。

## 贡献与许可

欢迎 issue 与 PR。开始前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [SECURITY.md](SECURITY.md)。提交前请至少运行 `npm run check`。

本项目采用 [MIT License](LICENSE)。作者：`chenyumo33`。
