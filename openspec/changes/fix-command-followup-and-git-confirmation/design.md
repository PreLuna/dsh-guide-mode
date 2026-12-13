# Design

## Context

W3 的验收记录与提交（`10781c8`）已存在。W3 之后，用户发送 `/guide-mode execute W3 提交当前工作区改动`，命令成功授权但没有模型回合；任务留在 next-turn 队列。用户随后发送“先展示 git status/diff，确认后再提交”，消息被插到旧任务之后；宿主先消费旧任务，模型只看到“提交当前工作区改动”，在同一回合执行 `git add -A; git commit` 并提交了 35 个文件。用户直到下一回合才看到“已经提交”。

完整事件序号和 Git 证据可用 `git show d504b4a:docs/archive/WORK-LOG-W1-W8.md` 查看。当前投递路径见[命令处理流程](../../../docs/ARCHITECTURE.md)。

## Goals / Non-Goals

**Goals:**

- `plan`/`execute` 的附带任务在同一模型回合送达，命令不再留下 next-turn 任务。
- 用户的新消息不会被旧命令任务抢占；失败/无任务/其它命令行为不变。
- git 写操作有明确的“预览 → 等待确认 → 执行”规则，默认不做 `git add -A`。
- 文档说明命令记录与工具调用的区别，W3 验收不被改写。

**Non-Goals:**

- 不实现 shell 命令的逐条安全解析，不把 git 提交变成新的授权层级（软规范优先）。
- 不改变 `execute` 授权的含义、不新增宿主字段、不新增模型可填的授权参数。
- 不在本变更里决定 `10781c8` 保留还是 `reset --soft`（U3 单独决定）。

## Decisions

### D1 命令附带任务在同一回合 enter，而不是 next-turn 排队

`registerComposerCommand` 识别 `/guide-mode` 单行命令后，解析 `plan|execute` 的尾随任务。命令成功且存在任务时返回：

```js
{ kind: 'enter', messages: [createUserMessage({ content: [{ type: 'text', text: task }], source: { kind: 'user' } })] }
```

模型在这一回合直接看到任务，授权已由命令处理函数写入运行态。失败仍返回 `reject`，不启动模型。选择它而不是继续用 `agent.followup` 的原因：真实宿主只把 followup 放入 next-turn 队列，不会自己启动回合；这正是“卡住”和旧任务抢占的根源。

### D2 用 composer 标记跳过处理函数的 followup，避免重复任务

`registerComposerCommand` 和 `registerGuideCommand` 同在 `commands.js`。用模块级 `WeakSet` 标记正在由 composer 执行的 agent：处理函数看到标记时跳过 `agent.followup`，并返回“授权已生效，任务在同一回合继续”的反馈；函数返回后立即移除标记。这样：

- 不需要把任务从命令行剥离（命令反馈仍显示完整命令）；
- 不会留下 next-turn 任务；
- 原生命令路径（不经 composer）保持原有行为。

`createUserMessage` 通过现有 `mountGuide` 的 `services.createUserMessage` 注入，测试可替换；生产环境回退到动态导入 `@deepseek-ai/dsh-llm`。

### D3 命令反馈与执行事实一致

处理函数在 composer 路径下不再声称“附带任务已作为本会话的新消息提交”，而是说明任务在同一回合继续。命令仍记录 `command/run` / `command/done`；模型看到的用户消息只有任务正文，不包含命令语法。运行态 grant 由处理函数在返回前写入，进入模型时状态块已显示 `execute`。

### D4 git 写确认先做软规范，硬门禁另立任务

插件明确不解析 shell 内容（见 [PERMISSIONS](../../../docs/PERMISSIONS.md)）。在 persona 与 guide 技能正文加入硬性行为要求：

- 先展示 `git status --short`、`git diff --stat`、拟提交文件清单、提交信息；
- 等待用户下一条消息明确确认；
- 不在同一回合“先看后提交”；默认不用 `git add -A`；`push` 单独确认。

选择软规范而不是立即加 `/guide-mode confirm-git` 的原因：新命令增加摩擦，而且 shell 字符串匹配仍有绕过面；先修正消息投递，让模型确实看到用户的确认要求，再用软规范约束行为。若用户要求硬门禁，另立任务设计。

### D5 测试要覆盖真实投递顺序

`command-feedback.test.mjs` 目前只断言 `followups` 数组。新增测试至少覆盖：

- `plan/execute + task`：命令只调用一次，返回 `enter`，任务消息文本正确，`agent.followup` 不被调用；
- 无任务：仍 `reject`；
- 命令结果 `error`：`reject`，无 `enter`；
- `add/setup/undo/accept`：行为不变；
- 顺序：命令后紧接 `step/start`/`user/message`，没有 next-turn 残留；用户新消息不会被旧任务替换。

真实宿主行为无法在 unit test 中完全模拟，W4 验收时需要一次隔离/真实会话复现记录。

## Risks / Trade-offs

- [composer 标记失效导致重复任务] → 标记在 `finally` 中移除；测试覆盖成功/失败；处理函数只在标记存在时跳过 followup。
- [`createUserMessage` 在测试/冷启动不可用] → 沿用 `services.createUserMessage` 注入与动态导入回退；失败时返回 `reject` 并记录警告，不吞掉命令结果。
- [git 软规范仍可能被模型违反] → 这是模型行为层约束；W4 验收用 review 检查 persona/技能文本与真实会话；硬门禁作为后续独立项。
- [修改代码使 W3 源码快照过期] → W3 已验收记录保留；W4 单独验收；不伪造 W3 的 verify 回执。
- [当前提交范围混合] → U3 单独决定保留或软回退重提；W3 验收不受 `.git` 影响。

## Migration Plan

1. 先改 composer 与测试，再改 persona/技能规则与文档；
2. 全仓测试 + `engine:check` / `build:check` / `repo:check` / `git diff --check`；
3. W4 在指导会话里由用户授权 plan/execute，`guide_check` 记录测试，`guide_verify` 验收；
4. W3 的验证记录不修改、不重新签发；W4 完成后单独提交。

## Open Questions

- U3：`10781c8` 保留还是 `git reset --soft HEAD^` 后重新提交？这是工作区基线决定，不影响修复代码。
- 是否在 W4 之后追加 `/guide-mode confirm-git` 硬门禁？本变更先不做。
