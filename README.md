# dsh-obsidian-todo

[![CI](https://github.com/chenyumo33/dsh-obsidian-todo/actions/workflows/ci.yml/badge.svg)](https://github.com/chenyumo33/dsh-obsidian-todo/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](https://nodejs.org/)

把**个人待办**放在一篇独立、可读的 Obsidian Markdown 笔记里，在 DeepSeek Harness（DSH）右侧栏随时查看和勾选；CLI 与核心库让同一份数据脱离 DSH 也能用。

**唯一事实源就是那篇 Markdown**：不保存第二份待办 JSON，不需要安装 Obsidian 插件，不联网、不遥测。

| 浅色 | 深色 |
|---|---|
| ![浅色主题待办面板](docs/assets/panel-light.png) | ![深色主题待办面板](docs/assets/panel-dark.png) |

（截图来自本地 Chromium mock 页面：真实客户端产物 + 真实 Host API，**不是 DSH 壳内截图**。）

## 能做什么

- **DSH 右侧栏「待办」面板**：快速添加；全部 / 今日 / 已完成三种视图；展开编辑详情、计划与截止日期、优先级；勾选、归档与撤销；每 4 秒同步 Obsidian 里的外部修改；冲突时保留草稿。
- **自动补 ID**：在 Obsidian 里直接写 `- [ ] 标题`，缺少的稳定 block id 会由 Host 自动补上（重复 ID 也会修复，保留首条）。
- **CLI `dsh-todo`**：`init / list / show / add / edit / done / undo / remove / sync / project / watch / demo`，支持 `--json` 与任意 `--file`。
- **写作安全**：只改目标任务块；SHA-256 revision 做 CAS 冲突检测；原子写 + 跨进程锁；写前备份链与逐步撤销。
- **日记投影**：`dsh-todo-sync-diary` 只把今日待办的 wikilink 投影写进日记的标记区，不复制 checkbox，默认 dry-run。
- **用户级绑定**：`dsh-todo-setup` 把插件指向你库里的任意一篇笔记；绑定保存在用户主目录，更新/重装包不会丢。

## 安装（从 GitHub 到右侧栏）

要求：Node.js ≥ 22，DSH Desktop。**Windows 11 + DSH Desktop 0.3.0-rc.5 已完整实机验收；0.4.0-rc.1 已实测加载**（未逐项重跑面板交互）。Linux/macOS 桌面端未实测。

```powershell
git clone https://github.com/chenyumo33/dsh-obsidian-todo.git
cd dsh-obsidian-todo
npm ci
npm run check
npm pack                      # 生成 dsh-obsidian-todo-0.3.0.tgz

# 1) 装进桌面端使用的 profile（默认名 desktop）
dsh plugin --profile desktop add "<绝对路径>\dsh-obsidian-todo-0.3.0.tgz"

# 2) 绑定你的 Obsidian 笔记（目标不存在就加 --init 创建）
node src/cli/setup.js --vault "<Obsidian 库根目录>" --note "待办/我的待办.md" --init
node src/cli/setup.js --show

# 3) 重启 DSH Desktop，打开右侧栏「待办」或侧栏底部的「待办」入口
```

- `dsh` 不在 PATH？用 DSH 安装目录下的 `resources\runtime\cli\bin\dsh.cmd`。
- 没有 `dsh plugin` 的旧版本（如 0.3.0-rc.5）按 [docs/dsh-plugin.md](docs/dsh-plugin.md) 的手工步骤安装，装好后同样执行第 2–3 步。

## 绑定你的 Obsidian 笔记

配置只写在用户主目录，不在仓库、不在 npm 包里：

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
- 常用命令（在仓库目录执行；`npm link` 后可用短命令 `dsh-todo-setup`，不 link 用 `node src/cli/setup.js` 同样能跑）：

  ```bash
  # 绑定已有笔记
  node src/cli/setup.js --vault "<库根>" --note "待办/我的待办.md"
  # 没有这篇笔记：--init 创建初始待办（已有笔记不覆盖）
  node src/cli/setup.js --vault "<库根>" --note "待办/我的待办.md" --init
  # 只给 vault：默认库内 DSH待办.md
  node src/cli/setup.js --vault "<库根>" --init
  # 直接给单篇笔记（相对路径按当前目录解析，存为绝对路径）
  node src/cli/setup.js --file "<绝对路径>/待办/我的待办.md" --init
  # 查看当前绑定（不写任何文件）
  node src/cli/setup.js --show
  ```

- **生效与改绑**：Host 启动时读取配置，所以运行 setup 后要**重启 DSH**；之后 Obsidian 改同一篇笔记会在 4 秒内同步到面板。要换笔记就重跑 setup 指向新笔记，再重启。
- **校验**：`--vault` 必须是已存在目录；相对 `--note` 必须留在库内；目标笔记必须可读，且存在（或由 `--init` 创建）；`--vault` 与 `--file` 只能二选一。任何一步失败都不会写入或改动已有配置。
- **优先级**：profile 里的非空 bundle 字段 > 用户配置 `notePath` > 环境变量 `DSH_OBSIDIAN_TODO_FILE`（仅 `notePath` 为空时）> `vaultPath` + `defaultNoteName`。仓库自带的 [cordis.patch.yml](cordis.patch.yml) 是空占位，所以没配置时插件会加载但不绑定笔记。用户配置路径可用 `DSH_OBSIDIAN_TODO_CONFIG` 覆盖。更多见 [docs/dsh-plugin.md](docs/dsh-plugin.md#配置)。

## 在 Obsidian 里

- 待办笔记使用 **UTF-8 无 BOM、LF**；任务格式是 Tasks 风格 emoji 元数据 + 行尾稳定 block id：

  ```markdown
  # 我的待办

  - [ ] 写周报 ⏫ ⏳ 2026-01-31 📅 2026-02-02 ^td-20260131-abc123
    整理本周完成事项。
  - [x] 买牛奶 🔼 ✅ 2026-01-31 ^td-20260131-def456
  ```

- Obsidian Tasks 插件是可选增强，不是运行前提。
- 想先看效果：`node src/cli/index.js demo` 会在 `./dsh-todo-demo` 生成一套自包含示例库（不碰真实 vault）。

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

右侧栏面板：快速添加（标题、截止日期、优先级）；全部 / 今日 / 已完成视图；任务卡片（详情预览、计划/截止/完成日期、逾期天数、优先级）；点击标题展开编辑；归档确认与撤销；同步状态与手动刷新；外部冲突恢复；自动补 ID。界面图见页面顶部。

## 验证范围与限制

- **94 条自动测试**全部通过；GitHub Actions（Ubuntu/Windows × Node 22/24）4 个 job 全绿（2026-12-28）。
- Windows 11 + DSH Desktop 0.3.0-rc.5：完整 live 验收；0.4.0-rc.1：加载复核通过（Host 路由已注册、侧栏「待办」入口可见），未逐项重跑面板读写。
- Linux/macOS 桌面端未实测；DSH 0.4.0 正式版及以后不在 `engines.dsh`（`>=0.3.0-rc.5 <0.4.0`）支持范围内。
- 单笔记、单用户；日期只到天，无时刻/提醒；Obsidian 不参与本项目的锁，外部写入与 CAS 检查之间存在极小的 last-writer-wins 窗口；备份默认保留 20 份。更多边界见 [docs/architecture.md](docs/architecture.md#失败模式与边界)。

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
