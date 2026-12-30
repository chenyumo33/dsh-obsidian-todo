# 日记集成：只做投影，不复制待办

本项目的核心决定之一是：**日记不存任务状态，不复制 checkbox**。日记只显示指向独立总待办笔记的 wikilink 投影；勾选必须回到原始任务块。这个文档说明如何在不破坏每晚日记例行任务的前提下接入投影。

## 目录

- [为什么不能直接往日记追加](#为什么不能直接往日记追加)
- [投影标记契约](#投影标记契约)
- [在例行脚本中接入的建议流程](#在例行脚本中接入的建议流程)
- [手动生成投影](#手动生成投影)
- [核对清单](#核对清单)
- [写入保护与边界](#写入保护与边界)
- [历史与限制](#历史与限制)

## 为什么不能直接往日记追加

项目最初的设计背景（来自维护者在真实 Obsidian 库中遇到的情况；仓库本身不包含任何真实 vault 内容）：

- 日记里的「今日待办」常由夜间例行任务生成/重写为一堆 literal 复选框；
- 同一未完成任务会连续多天以新行重复出现，缺少稳定 ID/owner/status；
- 这类例行任务存在无条件整文件覆盖的风险，直接往日记里追加或重写很容易丢数据。

因此本项目：

- 核心库不自动写日记；`project` 只输出 Markdown 到 stdout；
- 提供纯函数 `upsertProjectionBlock`：只在 `dsh-todo:projection` 标记区内替换，不重写其他内容；
- 真正写日记必须显式运行 `dsh-todo-sync-diary ... --write`（默认 dry-run），由它负责备份、标记区替换、CAS 与读回校验。

## 投影标记契约

投影块由下面的标记包围（均为 HTML 注释，Obsidian 阅读视图不显示）：

```markdown
<!-- dsh-todo:projection:start -->
### 今日待办 · 2026-01-31

- [[我的待办#^td-20260130-a1b2c3|交本周实验报告]] · 逾期 1 天 · 最高 · 截止 2026-01-30
- [[我的待办#^td-20260131-d4e5f6|给妈妈打电话]] · 今天 · 高 · 截止 2026-01-31
<!-- dsh-todo:projection:end -->
```

契约：

1. **唯一性**：一篇日记内恰好一对标记；多个或只有开始/结束一个都视为损坏，`upsertProjectionBlock` 抛 `MALFORMED_DOCUMENT`，不猜范围。
2. **只替换标记区**：`upsertProjectionBlock(diaryText, block)` 从 start 所在行首替换到 end 所在行尾，标记外字节原样保留；块末尾已有的换行策略不变。
3. **没有 checkbox**：投影行只含 wikilink、状态文字、优先级、截止日期；不会出现 `- [ ]`/`- [x]`。
4. **没有状态副本**：每行是 `[[笔记#^block-id|标题]]`，Obsidian 点击跳到笔记里的任务块。任务标题改了、状态变了，投影重新生成即可，不依赖旧状态。
5. **幂等**：同一内容重复 upsert 返回 `unchanged`。

如果日记不是 LF 或带 BOM，`upsertProjectionBlock` 会拒绝（与待办文件相同的文本不变量）。

## 在例行脚本中接入的建议流程

下面是**建议**（本仓库不提供、不修改任何真实例行脚本）：

1. 先备份/版本控制日记与例行脚本；在测试副本上验证。
2. 找到每晚负责生成「今日待办」的脚本/提示词，确认它当前是否整文件覆盖（`WriteAllText`、`Set-Content` 等）。
3. 把「今日待办」的 literal 复选框生成替换为「只读投影」：
   - 方案 A：例行脚本只负责在**不存在**标记区时插入一次固定占位（开始/结束标记 + 空行）；之后由单独的投影更新步骤调用 `dsh-todo project` 获取块，再调用 `upsertProjectionBlock` 写回；
   - 方案 B：例行脚本本身在写入前保留标记区原文，或调用项目的投影 helper 生成内容；
   - 无论哪种，例行脚本都**不得整文件覆盖**、不得重建已存在标记区、不得把未完成任务再从昨天抄成新 checkbox。
4. 在同一个安全写入器里使用：
   - 读取日记（UTF-8 无 BOM、LF）；
   - 运行 `dsh-todo project --file <总待办路径> --note <总待办笔记名> --date <目标日期> --json`，取 `markdown`；
   - 调 `upsertProjectionBlock(diaryText, markdown)`；
   - 比较 `changed`，仅在变化时原子写回（可参考 `src/core/store.js` 的 `atomicWriteFile`，但日记的路径与锁策略由例行脚本负责）；
   - 写前重新读取/校验哈希，避免覆盖用户同时写入的「我的修改区」等。
5. 明确投影日期归属：晚间例行若在跨午夜补跑，应使用该次提醒/任务携带的日期，而不是系统当前日期（这是用户环境已有的日记修复要求；`project --date` 支持显式指定）。
6. 如果 Obsidian Tasks 已安装，也可以只在日记放一个 Tasks 查询块；但查询语法随 Tasks 版本变化，本版本未实现/未测试该模板，默认走确定性的 wikilink 投影。

## 手动生成投影

```bash
# 只打印，不写任何文件
dsh-todo project --file "/path/to/vault/我的待办.md" --note "我的待办" --date 2026-01-31

# JSON 形式便于脚本取 markdown 字段
dsh-todo project --file "/path/to/vault/我的待办.md" --note "我的待办" --date 2026-01-31 --json
```

在 Node 中调用 helper：

```js
import fs from 'node:fs/promises';
import {
  readTodoFile,
  getTodayView,
  renderWikilinkProjection,
  upsertProjectionBlock,
} from 'dsh-obsidian-todo';

const note = await readTodoFile('/path/to/vault/我的待办.md');
const date = '2026-01-31';
const block = renderWikilinkProjection({ noteName: '我的待办', date, source: note.tasks });
const diaryText = await fs.readFile('/path/to/vault/日记.md', 'utf8');
const next = upsertProjectionBlock(diaryText, block);
if (next.changed) {
  // 这里必须由你自己的安全写入流程决定是否/如何落盘；本函数不会写文件。
  console.log('would replace projection region', next.mode);
}
```

## 核对清单

- [ ] 真实日记先备份，并先在一份副本上测试
- [ ] 例行脚本已改为不整文件覆盖，保留标记区
- [ ] 不存在 literal checkbox 复制（搜索 `- [ ]` / `- [x]` 应只在总待办笔记出现）
- [ ] 跨午夜补跑用提醒携带的日期显式传 `--date`
- [ ] 投影块只出现一次（搜索 `dsh-todo:projection:start`）
- [ ] 用户在日记「我的修改区」写的内容未被触碰
- [ ] 任务完成后投影中消失；重新打开任务的撤销操作后恢复链接

## 写入保护与边界

1. 默认只预览。库函数 `syncDiaryProjection` 的 `write` 必须是布尔值；只有 `true` 才写。预览或内容一致时不创建锁、备份或目录。CLI 仍须显式传 `--write`。
2. 总待办和日记必须是独立的普通文件。先检查整份总待办的 ID，归档、已完成、未来任务也参与查重。缺 ID 的行只展示文字；有重复则报 `DUPLICATE_ID`，请用 `sync --check` 核对。
3. 略过属性区、代码围栏和独立多行注释中的标题与标记。优先原位替换一对真实标记；没有标记时插到唯一匹配的标题下。找不到标题则追加，同名标题不唯一、标记错乱或示例区未闭合时拒绝写入。
4. 写入时按日记真实路径加锁，保存原字节并校验备份。在替换前以及每次重试时复核两份文件、绑定路径及锁。若并发修改则中止，不覆盖外部内容；已提交但读回失败时保留原备份。最后一次复核到操作系统替换之间仍有极小窗口，外部编辑器不参与此锁。
5. 日记快照保存在旁边的 `.dsh-todo-backups` 独立子目录，不属于总待办的 `undo` 链，也不按总待办保留份数清理。手工恢复前请再次备份并对照标记外内容。

## 历史与限制

- v0.2.0 新增 `dsh-todo-sync-diary`：默认 dry-run；`--write` 才写，写前时间戳备份到日记旁的 `.dsh-todo-backups`、CAS 防并发、原子写、写后读回校验。
- 已有投影标记只替换 `start..end`；没有标记时可插到 `## 今日待办` 标题下方（`--heading` 可改，传空则追加到文末）。这是唯一会主动写日记的入口，仍需显式 `--write`。
- 维护者已在本地真实库用该 CLI 接入日记投影（具体笔记内容与路径不随仓库公开）；本仓库的代码与自动测试只操作临时目录。
- 自动化测试覆盖：插入位置/保留原文、dry-run 不改文件、写盘备份/幂等、改标题后替换不影响修改区、坏标记 fail-closed、路径校验（`tests/diary-sync.test.js`）。
- 仍未做：Obsidian Tasks 查询块模板；没有常驻后台每分钟同步（投影由显式运行/晚间例行刷新，总待办本身是实时文件读写）；没有让例行自动把新任务写回总待办（总待办由用户/DSH 面板/CLI 维护，例行只读并投影）。
