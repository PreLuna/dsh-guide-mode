# `.guide/` 项目记忆

> 当前契约：preset 1.4.8（仓库版本；本机 desktop 仍为 1.4.7，重装后生效），项目 schema 2、九工具，见 [当前规则](../docs/GUIDE-STATE.md)。下面的四工具/旧授权说明保留为历史，不覆盖当前行为。迁移原文保存在本地 migrations/；W5 已于 2026-11-29 由用户确认验收通过，项目记录为 done；未做 guide_verify 汇总，不记 verified。

这个目录存放**本项目**的长期记忆，跨指导线程/主会话共享；不是插件的内部存储。

## 文件

| 文件 | 作用 | 建议 |
|---|---|---|
| `PROJECT.md` | 项目简报：人读摘要 + `guide-state` JSON 块 | 进 git（待定，见 U4） |

**没有** `LOG.md`、`history/` 或自动备份；旧文档里提到的这些能力没有实现。

`PROJECT.md` 的 JSON 块是机器真相；上半部分中文由 `renderDocument` 根据 JSON 生成。**只改中文、不改 JSON 的修改无效。**

## 写入规则

实际写入由 `guide_brief` / `guide_next` / `guide_prepare` / `guide_update` 完成，规则在 `guide-preset/store.js`：

1. 读取 `PROJECT.md`，解析 `guide-state`，拿 `version`；
2. 只改本操作负责的字段；数组按 `id` 合并；
3. `version + 1`，更新 `updatedAt` / `updatedBy`；
4. 用 `fs.writeText(..., { kind: "replaceIfVersion" })` 写回；
5. 写回时发现版本已被别人改，重读最新版做一次三向合并，再写；
6. 语义冲突保留在 `conflicts[]`；受影响的工作项标 `needs-review`。

详细字段、合并规则和工具契约见 [项目简报与工具契约](../docs/GUIDE-STATE.md)。

## 谁写

- **指导会话**：通过 4 个工具写；
- **主会话**：**没有这 4 个工具**；只能读 `PROJECT.md`，或在用户明确要求下手改。不要假装调用 `guide_*` 写状态。
- **用户**：可以读、可以改；改 JSON 时请同步改中文摘要，或让指导会话重写。

## 依据与新鲜度

- `basis.writerKind`：`guide`（指导子会话）/ `main`（主会话）/ `manual`（人工或会话外手工创建）。
- `basis.stale`：证据可能过期（文件 hash 变化、用户说情况变了）；`true` 时先 `guide_brief refresh`。
- `basis.coverage`：文件与本线程的覆盖关系（`current` / `state-behind-thread` / `thread-behind-state` / `unknown`），只提示，不阻止读取；`state-behind-thread` 时 `guide_next` 会拒绝推荐。
- 证据 `kind: "confirmation"` 表示用户确认/评审；`ref` 写确认了什么，`at` 必填。用 `confirmation` 判 `verified` 时，`verification.method` 写 `"user confirmation"`。
- `hash` 只用于稳定产物；规格/报告这类会持续修订的文档可以只写 `ref`，不 pin hash。
- V1 不读父会话后续轮次；新开指导线程 = 刷新。

## Git

- 建议 `PROJECT.md` 进 git；是否进 git 仍待定（U4）。
- 不写敏感信息（token、截图、个人路径细节）。
- AI 不自动 `git commit`。

## 初始化

`guide_brief(init)` 在文件不存在时创建草案（version 1，预置 W1）。当前 `PROJECT.md` 由主会话手工维护（`main:manual`）；指导会话用工具写。不要用它做测试夹具。
