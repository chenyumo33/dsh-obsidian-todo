# 贡献指南

感谢愿意改进 `dsh-obsidian-todo`。项目优先保证「Obsidian 里的 Markdown 永远是可读、可恢复的唯一事实源」，其次才是面板体验。

## 目录

- [开发环境](#开发环境)
- [提交前检查](#提交前检查)
- [改动边界](#改动边界)
- [代码与提交风格](#代码与提交风格)
- [新增测试的建议](#新增测试的建议)

## 开发环境

- Node.js ≥ 22（CI 覆盖 22 与 24）
- npm（仓库提交了 `package-lock.json`）
- Git

```bash
git clone https://github.com/chenyumo33/dsh-obsidian-todo.git
cd dsh-obsidian-todo
npm ci
npm run check
```

核心库、CLI、Host 插件源码是带 JSDoc 的纯 ESM JavaScript，不需要编译即可运行。只有 `src/client/` 是 TSX，由 `scripts/build-client.mjs` 用 esbuild 生成 `lib/client.js`。

## 提交前检查

```bash
npm run build      # 重新生成 lib/client.js
npm run typecheck  # TSX + NodeNext 实际使用方，含 Host 和侧效应入口
npm test           # Node 内置测试，含编译后面板事件
npm run check:pack # 实际 npm 清单、包内文档链接、声明和运行时导出
npm run check      # 以上四步串行执行
npm run test:browser # 独立 Chrome：检查窄栏、操作按钮对比度、键盘切换
```

浏览器测试使用临时配置和本地页面，不连接桌面服务。如果 Chrome 不在默认位置，设置 `CHROME_PATH` 为已安装的 Chrome 可执行文件。CI 矩阵为 Ubuntu/Windows × Node 22/24。桌面原生窗口另按[隔离清单](docs/dsh-plugin.md#人工验收清单)验收。不要拿日用笔记或日记做回归样本。

提交 `src/client/` 改动时，把重新构建的 `lib/client.js` 一并提交。CI 会在构建后执行 `git diff --exit-code -- lib/client.js`，确保产物与源码一致。

## 改动边界

- **不要**在仓库或测试中写入任何真实 Obsidian 路径、真实日记、学号、电话、token、cookie 或私钥。
- 测试只使用 `os.tmpdir()` 下的临时目录或仓库内 fixture；测试结束后清理临时目录。
- 不要为了让测试通过而放宽编码/冲突/原子写语义。若确实要改变语义，先改文档与 ADR。
- 不要在核心库引入 DSH 依赖；DSH 只能在 `src/host/`、`src/client/` 与 `src/config.js` 中出现。
- 不要在仓库里提交 `node_modules/`、`.dsh-todo-backups/`、`dsh-todo-demo/` 或构建日志。

## 代码与提交风格

- 2 空格缩进、单引号、分号、LF、UTF-8 无 BOM。
- 解释「为什么」的注释优先于复述代码；对外错误统一用 `TodoError(code, message, details)`。
- 提交信息用 Conventional Commits 风格，例如 `fix(core): reject CRLF instead of normalizing silently`。一次提交只做一件事。
- 面向用户的文案以简体中文为主，标识符与错误码用英文。

## 新增测试的建议

测试位于 `tests/*.test.js`，使用 `node:test` 与 `node:assert/strict`。新增功能至少覆盖：

1. 正常路径；
2. 边界输入与错误码；
3. 不应被修改的字节或状态（未参与操作的任务、备份、其他字段）；
4. 文件系统竞态可注入时（`hooks.beforeRename`、`randomBytes`、`now`、`lockTimeoutMs`）的失败路径。

CLI 集成测试通过 `child_process.spawn` 运行真实入口；HTTP 测试通过 `http.createServer(createTodoApi(...))` 起本地回环服务，不依赖 live DSH。
