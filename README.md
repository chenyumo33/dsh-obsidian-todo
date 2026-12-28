# dsh-obsidian-todo

[![CI](https://github.com/chenyumo33/dsh-obsidian-todo/actions/workflows/ci.yml/badge.svg)](https://github.com/chenyumo33/dsh-obsidian-todo/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](https://nodejs.org/)

把个人待办放在一篇独立、可读的 Obsidian Markdown 笔记里，用 DeepSeek Harness（DSH）右侧栏查看和勾选；CLI 和核心库不依赖 DSH，也能读写同一份数据。

数据只有一份，就是那篇 Markdown。插件不另存 JSON，也不要求你装 Obsidian 插件；不联网，也不做遥测。

| 浅色 | 深色 |
|---|---|
| ![浅色主题待办面板](docs/assets/panel-light.png) | ![深色主题待办面板](docs/assets/panel-dark.png) |

## 能做什么

- DSH 右侧栏的「待办」面板能快速添加任务，按全部 / 今日 / 已完成筛选，点开改详情、计划与截止日期、优先级，也能勾选、归档和撤销。Obsidian 里改了同一篇笔记，面板 4 秒内跟上；保存时撞上外部修改会保留草稿。
- 在 Obsidian 里直接写 `- [ ] 标题` 就行，缺的 block id 由 Host 自动补；重复的 id 也会修，保留第一条。
- 命令行是 `dsh-todo`：`init / list / show / add / edit / done / undo / remove / sync / project / watch / demo`，支持 `--json`，可以指向任意 `--file`。
- 写入只改目标任务块，用 SHA-256 revision 做 CAS 冲突检测，原子写加跨进程锁，写之前留备份，能一步步撤销。
- `dsh-todo-sync-diary` 只把今日待办的 wikilink 投影写进日记的标记区，不复制 checkbox，默认 dry-run。
- 绑定笔记：待办面板没配置时直接点「选择 Obsidian 笔记…」，已连接后副标题里有「更换笔记…」，弹窗选 Obsidian 库和笔记，选完立即生效、不用重启 DSH；命令行也支持 `dsh-todo-setup` / `--gui`。绑定存在用户主目录，更新或重装包都不会丢。

## 安装（从 GitHub 到右侧栏）

要求 Node.js ≥ 22 和 DSH Desktop。Windows 11 + DSH Desktop 0.3.0-rc.5 跑过完整流程；0.4.0-rc.1 只验证了能加载，面板交互没有逐项重测。Linux/macOS 桌面端没测过。

两步（PowerShell）：

```powershell
# 1) 从 GitHub 装进桌面端 profile（自动登记 bundle，不需要 clone / npm pack）
dsh plugin --profile desktop add github:chenyumo33/dsh-obsidian-todo

# 2) 绑定你的 Obsidian 笔记（笔记不存在就加 --init 创建）
dsh plugin --profile desktop exec dsh-todo-setup --vault "<你的 Obsidian 库根目录>" --note "待办/我的待办.md" --init
dsh plugin --profile desktop exec dsh-todo-setup --show

# 3) 重启 DSH Desktop，打开右侧栏「待办」或侧栏底部的「待办」入口
```

- `dsh` 不在 PATH？把上面几行开头的 `dsh` 换成 DSH 安装目录下的 `resources\runtime\cli\bin\dsh.cmd`。
- 不想敲路径？装完重启 DSH 后，直接在右侧栏待办面板里点「选择 Obsidian 笔记…」即可；命令行版是 `dsh plugin --profile desktop exec dsh-todo-setup --gui`（同一个对话框）。取消不动任何配置。
- 想固定版本：`github:chenyumo33/dsh-obsidian-todo#v0.3.0`。
- 离线/开发：`git clone` 后 `npm ci && npm run check && npm pack`，再 `dsh plugin --profile desktop add "<tgz 路径>"`，绑定命令换成 `node src/cli/setup.js ...`。没有 `dsh plugin` 的旧版本（如 0.3.0-rc.5）和手工装法见 [docs/dsh-plugin.md](docs/dsh-plugin.md)。

## 绑定你的 Obsidian 笔记

装好插件后（见上一节），最省事的是在 DSH 右侧栏待办面板里点「选择 Obsidian 笔记…」/「更换笔记…」，选完立即生效。也可以用命令行 `dsh plugin --profile desktop exec dsh-todo-setup ...` 或 `--gui`。配置存在用户主目录里，仓库和 npm 包都不带它：

```text
~/.dsh/obsidian-todo.json      （Windows：C:\Users\<你>\.dsh\obsidian-todo.json）
```

```json
{
  "vaultPath": "D:/Notes/MyVault",
  "notePath": "待办/我的待办.md"
}
```

- `vaultPath`：Obsidian 库根目录（绝对路径）；`notePath`：库内相对路径，或绝对路径；只有 `vaultPath` 时默认使用库内 `DSH待办.md`。
- 常用命令：

  ```powershell
  # Windows 图形选择：先选库目录，再选已有笔记；取消选文件可新建库内 DSH待办.md
  dsh plugin --profile desktop exec dsh-todo-setup --gui
  # 绑定已有笔记
  dsh plugin --profile desktop exec dsh-todo-setup --vault "<库根>" --note "待办/我的待办.md"
  # 没有这篇笔记：--init 创建初始待办（已有笔记不覆盖）
  dsh plugin --profile desktop exec dsh-todo-setup --vault "<库根>" --note "待办/我的待办.md" --init
  # 更省事：只给 vault 默认用库内 DSH待办.md；只有一篇笔记时直接给 --file
  dsh plugin --profile desktop exec dsh-todo-setup --vault "<库根>" --init
  dsh plugin --profile desktop exec dsh-todo-setup --file "<笔记绝对路径>" --init
  # 查看当前绑定（不写任何文件）
  dsh plugin --profile desktop exec dsh-todo-setup --show
  ```

  在仓库目录里或 `npm link` 过，也可以直接 `node src/cli/setup.js ...` / `dsh-todo-setup ...`，参数相同。

- Host 只在启动时读配置，所以跑完 setup 要重启 DSH。之后在 Obsidian 里改同一篇笔记，面板 4 秒内就能看到；换笔记就重跑 setup 指向新文件，再重启一次。
- setup 会先检查输入：`--vault` 得是已存在的目录，相对 `--note` 不能跑出库外，目标笔记必须能读、而且存在（除非加 `--init` 创建），`--vault` 和 `--file` 只能给一个。哪一步没过都不会写配置，原来那份保持原样。
- 解析顺序：先看 profile 里的非空 bundle 字段，再看用户配置的 `notePath`；`notePath` 为空才轮到环境变量 `DSH_OBSIDIAN_TODO_FILE`，最后是 `vaultPath` + `defaultNoteName`。仓库里的 [cordis.patch.yml](cordis.patch.yml) 是空占位，所以没配置时插件照样加载，只是不绑任何笔记。用户配置路径可以用 `DSH_OBSIDIAN_TODO_CONFIG` 换。更多见 [docs/dsh-plugin.md](docs/dsh-plugin.md#配置)。

## 在 Obsidian 里

- 待办笔记必须是 UTF-8 无 BOM、LF 换行；任务行用 Tasks 风格的 emoji 元数据，行尾带稳定 block id：

  ```markdown
  # 我的待办

  - [ ] 写周报 ⏫ ⏳ 2026-01-31 📅 2026-02-02 ^td-20260131-abc123
    整理本周完成事项。
  - [x] 买牛奶 🔼 ✅ 2026-01-31 ^td-20260131-def456
  ```

- 装了 Obsidian Tasks 插件体验会更好，不装也能用。
- 想先看看效果，跑一下 `node src/cli/index.js demo`：它会在 `./dsh-todo-demo` 生成一套示例库，不会碰你的真实 vault。

## CLI 速查

```bash
node src/cli/index.js init --file <路径>
node src/cli/index.js add "写周报" --file <路径> --detail "整理本周进展" --due 2026-02-02 --priority high
node src/cli/index.js list --today --file <路径>
node src/cli/index.js done <id> --file <路径>
node src/cli/index.js undo --last --file <路径>
node src/cli/index.js --help
```

（`npm link` 后可直接用 `dsh-todo`。）完整语法见 [docs/data-format.md](docs/data-format.md)。

## 界面说明

面板上面是添加框，填标题、截止日期和优先级；中间切「全部 / 今日 / 已完成」；下面是任务卡片，带详情预览、计划/截止/完成日期、逾期天数和优先级。点标题展开就能改，行尾 × 归档，删错了可以撤销。右上角显示同步状态，也能手动刷新；保存时遇到外部修改会重新载入最新版本并保留草稿；缺 block id 的任务会自动补号。界面图见页面顶部。

## 验证范围与限制

- 自动测试 95 条全过；GitHub Actions 的 Ubuntu/Windows × Node 22/24 四个 job 也全绿（2026-12-28）。
- Windows 11 + DSH Desktop 0.3.0-rc.5 跑过完整流程；0.4.0-rc.1 加载复核通过（Host 路由已注册、侧栏能看到「待办」入口），面板读写没有逐项重跑。
- Linux/macOS 桌面端没测过；DSH 0.4.0 正式版及以后不在 `engines.dsh` 支持范围内（`>=0.3.0-rc.5 <0.4.0`）。
- 单笔记、单用户；日期只到天，没有时刻和提醒；Obsidian 不参与这把锁，外部写入和 CAS 检查之间有一个很小的 last-writer-wins 窗口；备份默认留 20 份。更多边界见 [docs/architecture.md](docs/architecture.md#失败模式与边界)。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/architecture.md](docs/architecture.md) | 架构、写入流程、失败模式与边界 |
| [docs/data-format.md](docs/data-format.md) | Markdown 语法与字段 |
| [docs/dsh-plugin.md](docs/dsh-plugin.md) | DSH 安装/配置、HTTP API、故障排查 |
| [docs/diary-integration.md](docs/diary-integration.md) | 日记 wikilink 投影接入 |
| [docs/adr/0001-markdown-ssot.md](docs/adr/0001-markdown-ssot.md) | 设计决策（为什么是 Markdown 唯一事实源） |
| [CHANGELOG.md](CHANGELOG.md) | 版本记录 |
| [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) | 贡献指南与安全说明 |

## 许可

[MIT](LICENSE) © chenyumo33
