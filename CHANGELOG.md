# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的结构，版本号遵循 SemVer。

## [Unreleased]

## [0.3.0] - 2026-12-28

- 新增 `dsh-todo-setup`：一键把插件绑定到指定 Obsidian 库/笔记，写入仅当前用户可见的 `~/.dsh/obsidian-todo.json`（可用 `DSH_OBSIDIAN_TODO_CONFIG` 改位置），支持 `--vault` + `--note`、`--file`、`--init`、`--show`；目标文件不存在时可直接初始化。重新运行即可改绑，不修改仓库、不把个人路径提交到 GitHub。
- DSH host 启动时读取用户配置；仓库/bundle 的 `cordis.patch.yml` 留空占位，显式非空配置仍优先，环境变量 `DSH_OBSIDIAN_TODO_FILE` 仍可覆盖（按已有解析优先级）。包更新/re-pack/reinstall 不再丢用户绑定。
- 文档新增公开使用/配置指引；测试增至 89。

## [0.2.1] - 2026-12-28

- DSH host `/list` 自动修复 ID：轮询发现 Obsidian 手写任务缺少/重复 block id 时，自动调用 `ensureTodoIdsFile` 以 CAS revision 原子补号并返回更新后的列表；不再需要手动点「修复 ID」。并发 Obsidian 编辑胜出时本轮返回最新文件状态，下一轮自动重试。正式 host 入口启用 `autoAssignIds:true`；测试/旧嵌入默认 false 保持旧语义。

## [0.2.0] - 2026-12-26

- 新增 `dsh-todo-sync-diary`（`src/cli/sync-diary.js`）：把总待办的今日/逾期任务投影进真实日记，默认 dry-run；`--write` 才写。写前按日记路径时间戳备份、CAS 防并发覆盖、原子写、写后读回校验；已有 marker 只替换标记区，无 marker 时可锚定 `## 今日待办` 标题下方插入。
- 新增纯函数 `insertProjectionUnderHeading` 与 `syncDiaryProjection` 并从包根导出。
- 新增 `tests/diary-sync.test.js` 6 条：插入位置/保留原文、dry-run 不改文件、写盘备份/幂等、改标题后替换不影响修改区、坏标记 fail-closed、路径校验；全套 **85/85**。
- 真实日记首次接入：2026-12-26 日记 `## 今日待办` 已写入唯一投影区（维普任务 wikilink），迁移了两条总待办里的 literal 重复项；保留生活例行/自护 literal。
- 晚间例行 prompt 增补第 7.1 步：plan 写盘成功后调用本工具刷新投影；模板与 `schedule.json` 已更新（激活需宿主重启）。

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
- **未在 live DSH profile 装载验证**：本版本未修改真实 profile，未重启 DSH，也没有真实右侧栏截图。DSH 侧依据本机 0.3.0-rc.5 安装包中的公开扩展接口实现，详见 [docs/dsh-plugin.md](docs/dsh-plugin.md)。
- 客户端组件已在本机 Chromium 的 mock 页面中用真实 bundle + Host API 做过自动化交互冒烟（添加、编辑、勾选、移除/撤销、ID 修复、浅/深主题预览），预览图见 [docs/assets](docs/assets/)；这不等同于 DSH 壳内验收。

### Fixed

- 关闭 `watchTodoFile` 后，不再把已经发出的轮询结果回调给调用方。
- Windows 上并发读者短暂占用目标文件导致 `rename` 报 `EPERM/EBUSY/EACCES` 时按递增退避重试，持续失败仍保留原文件并清理临时文件。

[Unreleased]: https://github.com/chenyumo33/dsh-obsidian-todo/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/chenyumo33/dsh-obsidian-todo/releases/tag/v0.1.0
