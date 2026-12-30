# dsh-obsidian-todo

[![CI](https://github.com/chenyumo33/dsh-obsidian-todo/actions/workflows/ci.yml/badge.svg)](https://github.com/chenyumo33/dsh-obsidian-todo/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](https://nodejs.org/)

把个人待办放在一篇独立、可读的 Obsidian Markdown 笔记里，用 DeepSeek Harness（DSH）右侧栏查看和勾选；CLI 和核心库不依赖 DSH，也能读写同一份数据。

任务只保存在这篇 Markdown 中。绑定配置另存为本机 JSON，备份按笔记隔离。插件不要求额外安装 Obsidian 插件；面板通过 DSH 的同源接口工作，不向外部发送任务或遥测。

**当前源码：`0.4.0-beta.1` 候选版**，不是已发布的新标签。下图是临时示例库中的候选面板，非真实笔记或 DSH 桌面截图。

| 浅色 | 深色 |
|---|---|
| ![浅色主题待办面板](docs/assets/panel-light.png) | ![深色主题待办面板](docs/assets/panel-dark.png) |

## 能做什么

- DSH 右侧栏的「待办」面板能快速添加任务，按全部 / 今日 / 已完成筛选，点开改详情、计划与截止日期、优先级，也能勾选、归档和撤销。面板可见且未编辑时约每 4 秒尝试同步；保存遇到冲突时保留草稿，按字段核对差异。
- 在 Obsidian 中写 `- [ ] 标题`。Host 默认在刷新时补齐缺失 ID，重复项保留第一条。代码围栏、文件头属性和自定义锚点受保护；也可以关闭自动补号。
- 命令行是 `dsh-todo`：`init / list / show / add / edit / done / undo / remove / sync / backups / project / watch / demo`，支持 `--json`，可以指向任意 `--file`。
- 写入只改目标任务块，用 SHA-256 revision 做 CAS 冲突检测，原子写加跨进程锁，写之前留备份，能一步步撤销。
- `dsh-todo-sync-diary` 只把今日待办的 wikilink 投影写进日记的标记区，不复制 checkbox，默认 dry-run。
- 绑定笔记：待办面板没配置时直接点「选择 Obsidian 笔记…」，已连接后副标题里有「更换笔记…」，弹窗选 Obsidian 库和笔记，选完立即生效、不用重启 DSH；命令行也支持 `dsh-todo-setup` / `--gui`。绑定存在用户主目录，更新或重装包都不会丢。

## 安装：先选版本，再绑定

Node.js ≥ 22。面板需要 DSH Desktop；图形选择器仅适用于 Windows。插件版本与 DSH 版本是两套编号，不能互换。首次尝试请用临时库，**不要把总待办路径填成日记路径**。

| 要用哪一版 | 来源与差别 |
|---|---|
| 已发布标签 `v0.3.0` | `github:chenyumo33/dsh-obsidian-todo#v0.3.0`，用 CLI 绑定。没有 `--gui`、面板换绑、备份状态或本候选版的写入保护。 |
| GitHub 主线 | 不写 `#标签` 时跟随远端默认分支；以实际提交为准。本地改动在推送前不在主线上。 |
| 本地候选版 | 从这份源码构建的 `dsh-obsidian-todo-0.4.0-beta.1.tgz`，同时包含对应的 Host 和面板。不要混用不同版本的两个入口。 |

**安装与首次加载**（以下是操作说明，不会自动执行）：

1. 先退出 DSH Desktop，保留当前配置与旧包。支持 `dsh plugin` 的版本用下方三条命令中的**一条**。若 `dsh` 不在 PATH，Windows 可用安装目录下的 `resources\runtime\cli\bin\dsh.cmd`。旧版手工接入见[接入说明](docs/dsh-plugin.md#在-dsh-中安装)。
2. 使用本地源码时先运行 `npm ci`、`npm run check`、`npm pack`。已有核验过的 tgz 就直接用该文件；不必重复构建。
3. 安装后启动 DSH，打开右侧栏「待办」或侧栏底部入口。初次加载需要完整启动或重启，不等同于已加载时的热切换。

```powershell
# 三选一，路径换成自己的候选包路径
dsh plugin --profile desktop add "<本地候选包绝对路径.tgz>"
dsh plugin --profile desktop add "github:chenyumo33/dsh-obsidian-todo#v0.3.0"
dsh plugin --profile desktop add github:chenyumo33/dsh-obsidian-todo
```

**已加载后换绑**：用面板的「选择 Obsidian 笔记…」或「更换笔记…」可立即生效。独立 CLI（包括 `--gui`）只更新用户配置，已运行的 Host 需要重启。若 profile 内固定了笔记路径，请先核对覆盖项。

**只想检查旧笔记？** 先别打开面板。默认 `GET /list` 可能自动写入 ID。下面两条候选版命令只读，不创建锁、备份或新文件：

```powershell
node src/cli/index.js sync --check --file "<测试笔记.md>" --json
node src/cli/index.js sync --dry-run --file "<测试笔记.md>" --json
```

`--check` 在有问题时退出码为 1；`--dry-run` 列出拟修改的行号和示例 ID，正式修复会重新生成 ID。`protected: true` 表示保留已有锚点，请人工核对原有链接。若希望以后也只手动修复，在 **profile** 的插件配置中设 `autoAssignIds: false` 后重启。此项只关闭读取时的自动补号，不禁用主动编辑。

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

- 运行独立的 `dsh-todo-setup` 后，重启 DSH 才会重新读取配置。在已加载新版的面板里换绑则立即生效。
- setup 会先检查输入：`--vault` 得是已存在的目录，相对 `--note` 不能跑出库外，目标笔记必须能读、而且存在（除非加 `--init` 创建），`--vault` 和 `--file` 只能给一个。哪一步没过都不会写配置，原来那份保持原样。
- 解析顺序：先看 profile 里的非空 bundle 字段，再看用户配置的 `notePath`；`notePath` 为空才轮到环境变量 `DSH_OBSIDIAN_TODO_FILE`，最后是 `vaultPath` + `defaultNoteName`。仓库里的 [cordis.patch.yml](cordis.patch.yml) 是空占位，所以没配置时插件照样加载，只是不绑任何笔记。用户配置路径可以用 `DSH_OBSIDIAN_TODO_CONFIG` 换。更多见 [docs/dsh-plugin.md](docs/dsh-plugin.md#配置)。

## 换绑与备份（候选版）

面板显示笔记名和 10 位短标识。两篇同名笔记看标识区分，改标题不会改变标识，换到另一路径则可能改变。切换后若暂时读不到内容，会显示「已绑定 · 待读取」；重试即可，不要把旧任务再添加一遍。图形窗口确认新建时固定使用它提示的 `DSH待办.md`，已有同名文件只校验、不覆盖。独立 CLI 的 `--default-note` 只调整命令行按库绑定时的默认名。

点「备份状态」按需检查最近一份备份是否完整、是否仍匹配当前笔记。检查本身不补 ID、不写文件、不恢复数据。要逐份检查，用下方命令（只读，无须启动桌面）：

```powershell
node src/cli/setup.js --show
node src/cli/index.js backups --bound --history
```

- `--bound` 明确使用 setup 保存的用户绑定和备份策略，不会自动读取 DSH 的 profile 覆盖。仍可使用 `--file` 独立指定笔记；两者不能混用。通过 `--file` 单独操作时，如有自定义策略，请同时传 `--backup-dir` 和 `--backup-retention`。
- 已绑定后可用 `node src/cli/setup.js --backup-dir "<备份根目录>" --backup-retention 30` 设置策略。`--default-backups` 恢复默认位置及默认 20 份。设置本身不清理文件；0 表示下次成功写入后不保留该笔记的操作备份。显式 profile 覆盖优先。
- **自定义目录现在是根目录**，每篇笔记独立保留、清理和撤销。旧版直接放在根目录的备份可能来自不同文件，不自动认领、移动或删除。默认位置的原有链仍可用。更换目录或重命名笔记不会迁移旧链。详见 [备份分区与检查](docs/dsh-plugin.md#备份分区与检查)。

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

（`npm link` 后可直接用 `dsh-todo`。）完整命令见 `node src/cli/index.js --help`；[笔记格式](docs/data-format.md)另列。

## 界面说明

「全部」列出全部未完成任务；「今日」含逾期；「已完成」不含已归档。焦点在标签页上时，用左右方向键循环切换，Home / End 跳到首尾。点标题可编辑，行尾 × 将任务移到归档区。面板里有三条数据保护规则：

- **归档撤销只针对那一次归档。** 笔记发生其他写入（包括 CLI 新增、自动补 ID）或更换绑定后，原快捷撤销失效。`dsh-todo undo --last` 则是按文件回退最新一步，不是按任务找旧归档。
- **只提交你改过的字段。** 例如你改标题、Obsidian 改详情，面板会保留你的标题并带入新详情，核对后再保存。同一字段两边都改了，需要逐项选「采用笔记值」或「保留我的修改」。找不到原任务或绑定已变时，先复制只读草稿，再点「取消」重读。草稿只在当前面板内存中，不是持久化备份。
- **先验内容再写盘。** 详情里的独立归档标记行、会改变字段含义的输入会被拒绝。修正草稿后可以继续保存。[数据格式](docs/data-format.md)和[接口兼容说明](docs/dsh-plugin.md#写操作共同规则)有具体约束。

## 验证范围与限制

- `npm run check` 检查构建、TypeScript 使用方、回归测试、导出和包内链接。`npm run test:browser` 另用本机 Chrome 和临时配置测试面板。CI 徽章对应远端，不代表未推送的候选包。
- 历史基线：Windows 11 上的 DSH Desktop `0.3.0-rc.5` 曾做过完整流程，`0.4.0-rc.1` 旧版有加载记录。候选版须按[实机清单](docs/dsh-plugin.md#人工验收清单)重新核验，不能用旧结果代替。
- `engines.dsh` 为 `>=0.3.0-rc.5 <0.4.0 || 0.4.0-rc.1`。预发布版单独列出；未承诺其他 `0.4` 预发布版或正式版。Linux/macOS 的 Desktop 尚未验收。
- 单笔记、单用户；日期只到天，没有时刻和提醒；Obsidian 不参与这把锁，最后一次内容复核与系统原子替换之间仍有一个外部写入窗口；备份默认留 20 份。更多边界见 [docs/architecture.md](docs/architecture.md#失败模式与边界)。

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
