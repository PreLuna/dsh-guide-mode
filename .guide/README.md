# `.guide/` 项目记忆

这个目录存放**本项目**的长期记忆，跨指导线程/主会话共享；不是插件的内部存储。

## 文件

| 文件 | 作用 | 建议 |
|---|---|---|
| `PROJECT.md` | 项目简报：人读摘要 + `guide-state` JSON 块 | 进 git（待定，见 U4） |
| `LOG.md` | append-only 变更记录（可选） | 不进 git |
| `history/` | 旧版本备份（可选） | 不进 git |

`PROJECT.md` 的 JSON 块是机器真相；上半部分中文由写入者根据 JSON 生成。**只改中文、不改 JSON 的修改无效**。

## 写入规则（多写者）

1. 先读 `PROJECT.md`，解析 `guide-state`，拿 `version`。
2. 只改本会话负责的字段；数组按 `id` 合并。
3. `version + 1`，更新 `updatedAt` / `updatedBy`。
4. 用 fs 的 `replaceIfVersion` 写入；失败就重读、重放，最多 3 次。
5. 语义冲突（如 `currentFocus` / `next` 同时被改）：后写覆盖，并在 `conflicts[]` 记一条；影响用户决策时先问。
6. 写入后重新生成中文摘要；不要手改摘要就完事。

详细字段、校验、工具契约见 [V1 规格](../docs/GUIDE-PROJECT-TEMPLATE.md)。

## 谁写

- **指导会话**：通过 `guide_brief` / `guide_next` / `guide_prepare` / `guide_update` 写。
- **主会话**：加载 `guide` skill 后按同一协议写；没有 skill 时只追加 `LOG.md`，不要直接覆盖 `PROJECT.md`。
- **用户**：可以读、可以改；改 JSON 时请同步改中文摘要，或让指导/主会话重写。

## 依据与新鲜度

- `basis.writerKind`：`guide`（指导子会话）/ `main`（主会话）/ `manual`（人工或会话外手工创建）。
- `basis.stale`：证据可能过期（文件 hash 变化、用户说情况变了）；`true` 时先 `guide_brief refresh`。
- `basis.coverage`：文件与本线程的覆盖关系（`current` / `state-behind-thread` / `thread-behind-state` / `unknown`），只提示，不阻止推荐。
- 证据 `kind: "confirmation"` 表示用户确认/评审；`ref` 写确认了什么，`at` 必填。用 `confirmation` 判 `verified` 时，`verification.method` 写 `"user confirmation"`。
- `hash` 只用于稳定产物；规格/报告这类会持续修订的文档可以只写 `ref`，不 pin hash。
- V1 不读父会话后续轮次；新开指导线程 = 刷新。

## Git

- 建议 `PROJECT.md`、`README.md` 进 git；`LOG.md`、`history/` 忽略。
- 是否进 git 仍待定（U4）；AI 不自动 `git commit`。
- 不写敏感信息（token、截图、个人路径细节）。

## 初始化

当前 `PROJECT.md` 由主会话手工创建（`updatedBy: main:manual`）。以后由 `guide_brief init` 生成时，会同时写本文件。
