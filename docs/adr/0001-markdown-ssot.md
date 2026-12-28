# ADR-0001：独立 Obsidian Markdown 待办笔记作为唯一事实源

- 状态：Accepted
- 日期：2026-12-26
- 决策者：项目维护者（chenyumo33）

## 背景

用户要在 DeepSeek Harness（DSH）右侧栏看到一个个人待办窗口：每条有标题、可展开的详情、时间，数据与 Obsidian vault 链接；独立总待办笔记可见，日记里也能看到。待办是个人事务，不是 AI 任务看板。用户同时要求项目工程化、达到可发布 GitHub 的质量，且不能破坏真实 vault，尤其是每晚会被例行脚本重写的日记。

已有的 DSH 待办类插件都把任务存在自己的 JSON/本地存储中，没有以 Obsidian vault 为事实源的先例；用户的 vault 现有社区插件里也没有 Tasks/Dataview。

## 决策

1. **唯一事实源（SSOT）是一篇独立的 Markdown 总待办笔记。** DSH Host 直接读写它，CLI 直接读写它；不建立本地待办 JSON/SQLite，也不把任务状态存进插件或浏览器。
2. **格式使用 Tasks 风格 emoji + 行尾稳定 block id + 缩进详情。** 核心只依赖标准 Markdown 语法；Obsidian Tasks 是可选增强，不是运行前提。
3. **字符/字节安全优先于“自动修复”。** UTF-8 无 BOM、LF 是硬前提；BOM/CRLF/非法 UTF-8 被明确拒绝而非静默规范化。已有非规范任务块在不被修改时保持原始字节。
4. **写入必须可回溯。** 所有成功写入前把原字节存入同目录隐藏备份链；用 SHA-256 `baseRevision` 做 compare-and-swap，冲突拒绝覆盖；`undo` 只恢复当前哈希与备份 `afterHash` 匹配的最近一步。
5. **日记只做投影，不复制 checkbox。** 提供纯函数 `renderWikilinkProjection` + `upsertProjectionBlock`，用 `dsh-todo:projection:start/end` 标记管理区间；自动写日记不在本版本范围内，尤其不能触碰每晚被例行脚本整文件重写的真实日记。
6. **DSH 侧是薄适配器。** Host 路由挂在 DSH 自带的 `WebServer` 上，使用 `auth: 'required'` 的官方准入；Client 是右侧栏 tab 面板 + footer 全局入口。不复制私有插件代码，不改 profile，不在测试中触碰 live DSH。
7. **未知内容尽量保留。** 未知 emoji/自由文本留在标题中；不在 MVP 中解释 recurrence 等未结构化语义；但安全相关格式错误明确报错。

## 后果

### 正面

- 用户在 Obsidian 中随时可读、可勾、可改；删掉 DSH 插件或本项目后数据仍完整可读。
- 三处（笔记、DSH 面板、CLI）永远指向同一份数据，没有同步两份待办的漂移。
- 日记例行如果遵守标记区契约，就能用纯输出替换旧复选框列表；不遵守时本项目不会冒险自动写它。
- 写入安全模型可测试：局部字节 diff、CAS、原子写失败注入、并发、备份链撤销都有自动化测试。

### 代价与限制

- 单文件写锁只能协调本项目写入者；对 Obsidian 的外部无锁写入只能靠修订号检测缩小竞态窗口，无法做到跨进程事务。
- 任务语法是自定的最小子集：不支持 recurrence/tags，不解析围栏代码块里的伪任务，嵌套 checkbox 不独立。
- 日期只有 YYYY-MM-DD，无时刻/时区/提醒。
- DSH Client 的 live 装载验收在 0.3.0 周期完成（2026-12-26 至 12-28，Windows 11 + DSH Desktop 0.3.0-rc.5）；2026-12-28 升级到 0.4.0-rc.1 后复核了加载（Host 路由已注册、侧栏「待办」入口可见），未逐项重跑面板读写。Linux/macOS 桌面端仍未验证，具体 rc 版本的 profile 安装入口可能不同。
- 备份目录会复制旧待办内容，需要按敏感数据对待。

## 被否定的备选方案

| 方案 | 否定理由 |
|---|---|
| 插件自存 JSON，再单向导出 Markdown | 立刻产生两份事实源；用户日记/手工修改与插件状态会分叉，违背“数据要链接到 Obsidian vault”的核心诉求 |
| 直接把 checkbox 复制进每日日记 | 产生第二份待办；日记每晚被重写会重复/丢失；需要完全依赖例行脚本自律 |
| 把“今日汇总”单独作为新笔记写入 | 同样复制状态；还引入新文件权限与冲突面；本版本先用不改真实 vault 的只读投影 helper |
| 直接编辑真实 vault/日记来“先跑起来” | 用户明确未授权改真实 vault；且日记 nightly 重写机制会覆盖，风险大于收益 |
| 依赖 Obsidian Tasks/Dataview 才能工作 | 用户当前 vault 没有这些插件；核心必须零依赖可读可勾；Tasks 仅作可选增强 |
| SQLite/双写同步 | 引入原生依赖与双向冲突合并复杂度；对个人待办收益低 |

## 相关文档

- [数据格式与同步语义](../data-format.md)
- [架构说明](../architecture.md)
- [DSH 插件接入说明](../dsh-plugin.md)
- [日记集成说明](../diary-integration.md)
