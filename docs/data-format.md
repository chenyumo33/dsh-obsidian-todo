# 数据格式与同步语义

本文是 `dsh-obsidian-todo` 管理的 Markdown 文件规范，对应核心库 `src/core/markdown.js`、`document.js`、`today.js` 与 `projections.js`。

## 目录

- [设计原则](#设计原则)
- [文件结构](#文件结构)
- [任务行语法](#任务行语法)
- [详情块](#详情块)
- [优先级与日期字段](#优先级与日期字段)
- [稳定 block id](#稳定-block-id)
- [归档区](#归档区)
- [编码与换行策略](#编码与换行策略)
- [页面操作语义](#页面操作语义)
- [今日视图规则](#今日视图规则)
- [日记投影标记](#日记投影标记)
- [已知语法边界](#已知语法边界)

## 设计原则

- 文件是普通 Markdown；解析器**只认领少数顶层模式**，其他标题、段落、说明文字一律不解释。
- 元数据使用 Obsidian Tasks 风格的 emoji，但本项目的核心读写不依赖 Tasks 插件。
- 序列化是规范化的：优先级与日期按固定顺序写回。**只有被修改的目标任务块或新插入块会被规范化**；其他块保持原始字节。
- 无法理解的内容尽量保留在标题文本里（未知 emoji、自由文本、非法日期字面量），不报错丢弃；安全相关的文件格式错误（BOM/CRLF/非法 UTF-8/归档标记不成对）则明确拒绝。

## 文件结构

```markdown
# 我的待办

> 说明文字，解析器忽略。

## 待办

- [ ] 写周报 ⏫ ⏳ 2026-01-31 📅 2026-02-02 ^td-20260131-abc123
  整理本周完成事项。
  - 数据来自项目周报

- [x] 买牛奶 🔼 ✅ 2026-01-31 ^td-20260131-def456
  低脂的。

## 归档

<!-- dsh-todo:archive:start -->
- [x] 已归档任务 ✅ 2026-01-30 ^td-20260130-ghi789
<!-- dsh-todo:archive:end -->
```

`init` 生成的起始文件只包含标题和说明，不含假任务。归档区可以在文件任意位置，但成对标记只能出现一次；本项目的归档操作会把新归档块插到 end 标记之前。

## 任务行语法

只有**行首无空白**且匹配下面模式的 `-` 列表项才是任务：

```text
- [ ] 标题 ... ^td-YYYYMMDD-xxxxxx
- [x] 已完成标题 ... ^id
- [X] 已完成标题 ... ^id
```

规则：

- `[ ]` 未完成；`[x]` / `[X]` 完成。
- `]` 后必须有空格或行结束；`* [ ]`、`+ [ ]`、缩进的 `- [ ]`、`- [?]` 都不是顶层任务（缩进的任务 checkbox 归入上一条任务的详情文本）。
- 标题不能为空（新建/改标题时校验）；源文件里已存在的 `- [ ] ^id` 这类空标题任务仍可被解析，不改标题的完成/归档操作也能处理。
- 标题只允许单行；首尾与连续空白会被规范化为单个空格。
- 已识别的元数据不进入标题；未知 emoji（例如 `🧠`、`🔁`）和普通文本保留在标题中。

## 详情块

任务行下方直到块结束的缩进行属于详情：

- 空行后如果**下一个非空行仍是缩进的**，空行与后续缩进行都属于详情；
- 顶格的普通段落或标题会结束当前任务块；
- 连续的空行若后面不是缩进行，则属于块间分隔，不属于详情；它们不属于任何任务，更新任务时不会被重写；
- 解析时去掉所有非空详情行的公共缩进前缀，统一用 LF 连接；序列化时每个非空详情行加两个空格，空行保持空行。

示例：

```markdown
- [ ] 任务 ^td-20260131-abc123
  第一段

    - 子项（解析后的 detail 为 "第一段\n\n  - 子项"）
```

嵌套 checkbox 是详情文本的一部分，不会被解析为独立任务（MVP 限制）。详情里的反引号代码块不会被围栏识别；如果代码块里出现顶格的 `- [ ]` 行，会被当成新任务（见[已知语法边界](#已知语法边界)）。

## 优先级与日期字段

| 字段 | 写法 | 说明 |
|---|---|---|
| `priority` | `🔺` `highest` / `⏫` `high` / `🔼` `medium` / `🔽` `low` | 规范字段值是英文名；API 也接受 emoji；`null` 表示无 |
| `created` | `➕ YYYY-MM-DD` | Tasks 语义的创建日期 |
| `start` | `🛫 YYYY-MM-DD` | 开始日期 |
| `scheduled` | `⏳ YYYY-MM-DD` | 计划日期 |
| `due` | `📅 YYYY-MM-DD` | 截止日期 |
| `done` | `✅ YYYY-MM-DD` | 完成日期；勾选完成时若缺失自动写入本地今天 |
| `cancelled` | `❌ YYYY-MM-DD` | 取消日期，仅解析/保留/可编辑，不自动生成 |

规则：

- 日期必须是真实存在的日历日，格式严格 `YYYY-MM-DD`；时间、时区、`2026-02-30` 均无效。
- 解析时元数据可以任意顺序出现；允许 emoji 后带可选变体选择符 U+FE0F。
- 已识别元数据会从标题中剥离；同一字段多次出现时**后出现的值生效**，标题保留其余文本。
- 解析时，非法日期的 emoji 组合不识别为字段，作为普通文本留在标题。
- 序列化顺序固定为：标题、优先级、`created`、`start`、`scheduled`、`due`、`done`、`cancelled`、`^id`。
- 标题里不允许出现会被重新解析为优先级或**合法**日期元数据的 emoji 组合；否则 `serializeTask`/`normalizeTitle` 拒绝并提示把日期、优先级放到对应字段（避免写回后再解析发生字段漂移）。

## 稳定 block id

格式：`^td-YYYYMMDD-xxxxxx`

- 前缀 `td-`；日期段是生成时的本地日历日；后缀 6 位小写 base36（`0-9a-z`），来自 `crypto.randomBytes` 每个字节对 36 取模。
- 校验：正则 + 日期段必须是真实日历日；必须位于任务行尾（可有前导空白）。
- 生成：`generateId({ now, isTaken, randomBytes })` 最多尝试 128 次避开碰撞；文件级新增同时检查活动与归档任务的全部 id。
- 缺失 id 的任务仍可列出、展示、在今日视图/投影中按标题提示「缺少 block id」；按 id 的写操作无法定位它。`sync` / `/sync` 为它分配新 id。
- 重复 id：解析报告 `duplicate-id` issue；任何按 id 的查找/修改会抛 `DUPLICATE_ID`，不猜哪一条。`sync` 保留文件中第一次出现的 id，后续重复项分配新 id。修复只重写受影响的任务行，其余字节不变。
- 手工修改 id、移动任务到别的文件/改标题都不会改变 id；行尾锚点链接 `[[笔记#^id]]` 因此保持有效，直到该任务被从归档备份恢复等非常规手段移除。

## 归档区

标记行（允许行首尾空白，但整行 trim 后必须完全相等）：

```html
<!-- dsh-todo:archive:start -->
<!-- dsh-todo:archive:end -->
```

- 必须恰好各一个、start 在 end 之前，否则 `MALFORMED_DOCUMENT`。
- 标记区内的任务只进入 `archivedTasks`，不进入活动 `tasks`、今日视图和日记投影。
- `archiveTaskInText`（`remove` / 面板删除）把任务块标记为完成（若原本未完成，写入 `done = 原有 done ?? 今天`），移入归档区 end 标记之前；活动区中该块及其紧邻的空分隔行被移除。
- 如果没有归档区，会追加：

  ```markdown
  ## 归档

  <!-- dsh-todo:archive:start -->
  - [x] ... ^id
  <!-- dsh-todo:archive:end -->
  ```

- 归档不是物理删除；备份链可撤销最近一次归档。归档任务在 `show` 中可见，不能通过常规 update/toggle/delete 修改（返回 `NOT_FOUND` 并提示在归档区）。

## 编码与换行策略

| 输入 | 行为 |
|---|---|
| UTF-8 无 BOM、仅 LF | 接受 |
| UTF-8 BOM（EF BB BF） | `UNSUPPORTED_ENCODING`，拒绝读写；请先另存为无 BOM |
| CRLF 或孤立 CR | `UNSUPPORTED_LINE_ENDING`，拒绝，不静默转换 |
| 非法 UTF-8 字节序列 | `UNSUPPORTED_ENCODING` |
| NUL 字符 | `UNSUPPORTED_ENCODING` |
| 孤立 UTF-16 代理项（无法编码回 UTF-8） | `UNSUPPORTED_ENCODING` |
| 原文件末尾无换行 | 写后仍无末尾换行（追加块时在块前补分隔换行） |
| 原文件末尾有换行 | 写后仍有末尾换行 |
| 只有 `\n` / 空文件 | 空文件新增后默认无末尾换行；`init` 产生的文件有末尾换行 |

文本规格：UTF-8 无 BOM、LF、末尾换行策略保持。备份保存的是原始字节（在读取已通过编码校验后），撤销会逐字节还原。

## 页面操作语义

| 操作 | 文本变化 | 备份/撤销 |
|---|---|---|
| 新增 | 在归档区标题之前（若有）或文件末尾插入规范块；插入点附近只增加分隔换行 | 是 |
| 更新 | 仅替换目标任务块 `[line, endLine)`；`title/detail/priority/日期` 按 patch 修改；`title` 传空拒绝；日期/优先级 `null/''` 清除 | 文本实际变化时是 |
| 切换完成 | `completed=true` 且原为未完成：`done` 未显式给且当前为 null → 今天；`completed=false` 且 patch 未显式给 `done` → 清空 `done` | 文本实际变化时是 |
| 归档 | 见上节 | 是 |
| 修复 ID | 仅重写缺失/重复 ID 的任务行（规范化该行），不动详情与其他行 | 文本实际变化时是 |
| 无变化更新 | 返回 `changed:false`，不写文件、不建备份、不推进 revision | — |

Patch 允许字段：`title`、`detail`、`completed`、`priority`、`created`、`start`、`scheduled`、`due`、`done`、`cancelled`。未知字段、非对象 patch、非布尔 `completed`、非法日期/优先级都会返回 `VALIDATION_ERROR`。

## 今日视图规则

`getTodayView(source, date)`：

1. 只取活动任务（归档区不参与）且 `completed === false`；
2. 纳入条件：`(scheduled && scheduled <= date) || (due && due <= date)`；
3. 逾期：`due` 存在时 `due < date`；`due` 不存在且 `scheduled < date` 时为逾期；否则为今天；
4. 排序：逾期组在前；组内按 `sortDate = due ?? scheduled ?? null` 升序（null 最后）；再按优先级 `highest < high < medium < low < 无`；最后按 id；
5. 输出 `items`（clone，含 `status`、`overdueDays`、`sortDate`）、`overdue`、`today`、`counts`。

说明：有 `due` 时 `scheduled` 只决定“是否进入今日视图”，不决定是否逾期。例如计划昨天、截止明天的任务今天会出现（已开始），但不算逾期。

## 日记投影标记

```html
<!-- dsh-todo:projection:start -->
### 今日待办 · YYYY-MM-DD

- [[待办笔记#^td-...|标题]] · 今天/逾期 N 天 · 优先级 · 截止 YYYY-MM-DD
<!-- dsh-todo:projection:end -->
```

- 投影只由 wikilink 行组成，不出现 `- [ ]` / `- [x]`，不复制任务状态。
- 标题作为别名时会转义会破坏 wikilink 的字符：`| [ ] # ^` 分别替换为全角 `｜ ［ ］ ＃ ＾`；换行折叠为空格。
- `noteName` 不能为空或包含 `# ^ [ ] |` 与换行；可带文件夹前缀（`Folder/待办`），`.md` 后缀自动去除。
- `upsertProjectionBlock(diaryText, block)`：要求日记文本同样通过 LF/无 BOM/NUL 校验；已有标记区时只替换从 start 行首到 end 行尾的范围（末尾换行保留），没有时在文件末尾追加一个空行分隔；标记不成对/顺序错误抛 `MALFORMED_DOCUMENT`。它是纯函数，不碰磁盘。

## 已知语法边界

- 不解析 Tasks recurrence（`🔁` 等）——它会作为未知 emoji 留在标题里；编辑标题/其他字段并回写时仍留在标题里，但不会生成重复任务，也不会被结构化理解。
- 不解析 tags；若 `#标签` 在标题/详情里只是普通文本（会保留）。
- 不识别 `*`/`+` 任务标记；不识别缩进任务为独立任务。
- 不解析 YAML frontmatter；只有顶层匹配行才被认领，frontmatter 中若出现顶格 `- [ ]` 行会被当作任务。建议独立总待办不使用含 checkbox 的 frontmatter。
- 不解析围栏代码块；代码示例里的顶格 `- [ ]` 会被当作任务。建议总待办只放任务和简短说明。
- 日期仅日期，无时间/重复规则；归档区只由 DSH 管理的标记识别。
- 手动删改 `^id` 会让既有 wikilink 失效，且旧 id 的备份链撤销需以文件哈希匹配为前提。
