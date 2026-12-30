# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的结构，版本号遵循 SemVer。

## [Unreleased]

### 0.4.0-beta.1 · 本地候选，尚未发布

- 与旧面板的写入参数不兼容：请同时更新 Host 和客户端。插件版本不等于 DSH 版本；明确列入 Desktop `0.4.0-rc.1`，未扩至正式 `0.4.0`。
- ID：忽略文档头属性、代码围栏和独立多行注释，保留自定义锚点；只改 ID 后缀。新增 `sync --dry-run`，profile 的 `autoAssignIds: false` 可关闭轮询修复。
- 投影：拒绝重复 ID、同源文件与歧义标题，跳过示例。日记独立锁、原文备份校验、重试前复核来源和目标，读回不一致保留备份。锁过期先检查进程和文件身份。
- 面板：修正主操作按钮对比度、窄栏日期布局和键盘切换；断连或响应格式不全时保留有效列表，提示重试或核对状态。
- SDK 与交付：补齐根导出、日记类型、Host 与客户端入口类型。打包贡献及安全指南；CI 新增 NodeNext 使用方、Chrome 行为、运行时导出与实际包内链接检查。

### 本候选同时包含的未发布改动

- 换绑与备份：Host 与命令行共用校验、初始化和配置提交过程。限制绑定目标为 .md，校验实际目录归属，图形新建遵循提示文件名。选窗期间配置有变化时停止提交。面板用短标识区分同名笔记，绑定已成功但读取失败时保留目标提示。
- 备份隔离：自定义 `backupDir` 改为根目录。每篇笔记使用独立分区；锁跟随源笔记，不随备份根目录变化。**旧版平铺备份不自动迁移、消费或清理**。原默认目录规则保留。默认 patch 不再强制覆盖用户保留份数。
- 备份管理：新增只读面板「备份状态」、`GET /backups`、`dsh-todo backups --bound [--history]` 和核心库 `inspectTodoBackups`。可通过 setup 设置根目录与保留数，未增加自动恢复、删除或后台任务。

- 数据可靠性：快捷撤销绑定原归档操作与写后版本；通用撤销只检查最新备份，不再跳过较新的记录。对已经切换的笔记，即使内容完全相同，也拒绝旧请求。
- 面板编辑基于打开时的快照，只发改动字段。外部改动按字段合并，同字段冲突须明确选择；任务消失时保留可复制的只读草稿。延迟响应不再覆盖编辑或换绑后的列表。
- 写盘前检查候选文档、字段往返和保留标记；替换及每次重试前复核磁盘版本。锁、备份、临时文件写入失败时清理本次新建的残留。更正以 `~` 开头的普通文件名及热换绑时 profile 备份目录的解析。
- 接口兼容性：可换绑 Host 的任务写请求新增必填 `bindingId`，快捷撤销还要带原归档的 `undoId`。客户端与 Host 需成对更新；固定文件的嵌入式调用仍可使用原接口。详见 [HTTP 接口](docs/dsh-plugin.md#写操作共同规则)。

- 待办面板内图形绑定：未配置/找不到笔记时显示「选择 Obsidian 笔记…」，已连接时副标题显示「更换笔记…」；点击后宿主运行同一个系统对话框（`src/cli/setup-gui.ps1`，逻辑抽到 `src/cli/gui-picker.js`），校验并写入 `~/.dsh/obsidian-todo.json`，然后在当前 Host 进程里立即切换到新笔记（`POST /dsh-obsidian-todo/setup`，不需要重启 DSH；如果 profile 的 bundle 配置里显式固定了路径则拒绝并提示）。引入该功能时自动测试共 95 条。
- 新增 Windows 图形选择：`dsh-todo-setup --gui` 弹出系统文件夹/文件对话框（先选 Obsidian 库根目录，再选库里已有 `.md`；取消选文件可选择在库内新建 `DSH待办.md`；取消不改配置）。实现：`src/cli/setup.js` 调 `src/cli/setup-gui.ps1`（PowerShell 5.1 STA、UTF-8 BOM/CRLF、只输出一行 JSON），选择结果仍走原有校验流程。

## [0.3.0] - 2026-12-28

- 新增 `dsh-todo-setup`：一键把插件绑定到指定 Obsidian 库/笔记，写入仅当前用户可见的 `~/.dsh/obsidian-todo.json`（可用 `DSH_OBSIDIAN_TODO_CONFIG` 改位置），支持 `--vault` + `--note`、`--file`、`--init`、`--show`；目标文件不存在时可直接初始化。重新运行即可改绑，不修改仓库、不把个人路径提交到 GitHub。
- DSH host 启动时读取用户配置；仓库/bundle 的 `cordis.patch.yml` 留空占位，显式非空字段仍逐键覆盖用户配置，环境变量 `DSH_OBSIDIAN_TODO_FILE` 按解析优先级回退。包更新/re-pack/reinstall 不再丢用户绑定。
- 收紧 `dsh-todo-setup` 的输入校验：`--vault` 必须是已存在目录；目标笔记必须已存在或由 `--init` 创建；`--init` 对已存在笔记不覆盖且不报错；只给 `--vault` 时重置为库内默认笔记 `DSH待办.md`；拒绝 `--vault`/`--file` 同用、空值、越出 vault 的 `--note`、编码不受支持的笔记。任何失败都不写入/不改动已有用户配置。`--show` 增加生效文件是否存在、环境变量的显示。测试增至 **94**（新增 setup CLI 与 Host 配置优先级用例）。
- 文档补齐公开发布信息：DSH Desktop 0.4.0-rc.1 加载实测（Host 路由已注册、侧栏「待办」入口可见）、`dsh plugin --profile desktop add <tgz>` 安装步骤（在隔离 `DSH_HOME` 实测自动登记 bundle）、0.3.0-rc.5 完整验收范围与未验证边界；删除过时的「未在 live DSH 装载 / 未人工验收」声明与个人环境描述，示例路径统一为占位符。
- 仓库已发布为公开 GitHub 仓库 `chenyumo33/dsh-obsidian-todo`；GitHub Actions 在 Ubuntu/Windows × Node 22/24 四个组合上实际运行通过（2026-12-28）。

## [0.2.1] - 2026-12-28

- DSH host `/list` 自动修复 ID：轮询发现 Obsidian 手写任务缺少/重复 block id 时，自动调用 `ensureTodoIdsFile` 以 CAS revision 原子补号并返回更新后的列表；不再需要手动点「修复 ID」。并发 Obsidian 编辑胜出时本轮返回最新文件状态，下一轮自动重试。正式 host 入口启用 `autoAssignIds:true`；测试/旧嵌入默认 false 保持旧语义。

## [0.2.0] - 2026-12-26

- 新增 `dsh-todo-sync-diary`（`src/cli/sync-diary.js`）：把总待办的今日/逾期任务投影进真实日记，默认 dry-run；`--write` 才写。写前按日记路径时间戳备份、CAS 防并发覆盖、原子写、写后读回校验；已有 marker 只替换标记区，无 marker 时可锚定 `## 今日待办` 标题下方插入。
- 新增纯函数 `insertProjectionUnderHeading` 与 `syncDiaryProjection` 并从包根导出。
- 新增 `tests/diary-sync.test.js` 6 条：插入位置/保留原文、dry-run 不改文件、写盘备份/幂等、改标题后替换不影响修改区、坏标记 fail-closed、路径校验；全套 **85/85**。
- 维护者已在本机真实日记接入唯一投影区（具体内容与路径不随仓库公开）；仓库测试只用临时目录。
- 晚间例行接入方式见 `docs/diary-integration.md`；工具本身不修改任何例行脚本。

## [0.1.0] - 2026-12-26

首个可运行、可测试的工程版本。

### Added

- 纯 Node ESM 核心库：独立待办 Markdown 的解析、规范化序列化、块级局部改写、稳定 block id、归档区、今日视图和 wikilink 日记投影。
- 文件存储层：SHA-256 修订号 compare-and-swap、进程内队列 + 跨进程锁、临时文件 + fsync + rename 原子写、同目录隐藏备份链与逐步撤销、轮询 watch。
- 编码边界：拒绝 UTF-8 BOM、非法 UTF-8、CRLF/CR、NUL 和孤立代理项，不做静默规范化。
- CLI `dsh-todo`：`init/list/show/add/edit/done/undo/remove/sync/project/watch/demo`，支持 `--file`、`DSH_OBSIDIAN_TODO_FILE`、`--json` 和人类可读输出。
- DSH Host 半：Cordis bundle 插件，经 `ctx.webServer.register` 注册同源 `/dsh-obsidian-todo` 路由；使用 DSH 0.3 的 `auth: 'required'` 路由准入，不重复实现鉴权。
- DSH Client 半：`sidebar.right.pane.tab` 右侧栏待办面板与 `sidebar.footer.action` 全局入口；TSX 源码、主题 token CSS、构建产物 `lib/client.js`。
- 测试：核心解析/序列化、文档操作、路径与日期、投影、文件并发/冲突/原子写失败/备份链/watch、CLI 集成、Host HTTP、构建产物加载共 79 条 Node 内置测试。
- 文档：README、架构、数据格式、DSH 插件说明、ADR、日记集成、贡献指南、安全说明、CI（Ubuntu + Windows × Node 22 + 24）。

### Verification status

- 核心库、CLI、Host HTTP 适配器和客户端 bundle 构建：已在本机实际运行测试。
- **0.1.0 当时未在 live DSH profile 装载验证**（历史状态；0.3.0 周期已在 Windows 11 + DSH Desktop 0.3.0-rc.5 完成真实安装与右侧栏验收，0.4.0-rc.1 完成加载复核，详见 [docs/dsh-plugin.md](docs/dsh-plugin.md)）。
- 客户端组件已在本机 Chromium 的 mock 页面中用真实 bundle + Host API 做过自动化交互冒烟（添加、编辑、勾选、移除/撤销、ID 修复、浅/深主题预览），预览图见 [docs/assets](docs/assets/)；这不等同于 DSH 壳内截图。

### Fixed

- 关闭 `watchTodoFile` 后，不再把已经发出的轮询结果回调给调用方。
- Windows 上并发读者短暂占用目标文件导致 `rename` 报 `EPERM/EBUSY/EACCES` 时按递增退避重试，持续失败仍保留原文件并清理临时文件。

[Unreleased]: https://github.com/chenyumo33/dsh-obsidian-todo/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/chenyumo33/dsh-obsidian-todo/releases/tag/v0.3.0
[0.2.1]: https://github.com/chenyumo33/dsh-obsidian-todo/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/chenyumo33/dsh-obsidian-todo/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/chenyumo33/dsh-obsidian-todo/releases/tag/v0.1.0
