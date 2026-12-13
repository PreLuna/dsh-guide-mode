# Proposal

## Why

W3 已验证，但 W3 之后暴露了两个命令/提交流程问题：`/guide-mode plan|execute <工作项> <任务>` 的附带任务只进入 next-turn 队列，不启动模型回合；用户随后发送的新指令可能排在这个旧任务后面，模型因此按过期意图执行并在同一回合直接 `git add -A; git commit`。需要把这两类问题作为 W4 修复，并补上 git 写操作的确认规范与可对照的诊断材料。

## What Changes

- **命令附带任务同回合投递**：`plan`/`execute` 带尾随任务时，命令处理完成后由 composer 命令层把任务作为同一模型回合的输入（`{ kind: 'enter', messages: [...] }`），不再依赖 `agent.followup` 的 next-turn 队列；命令失败仍只显示错误、不进入模型。
- **消除旧任务抢占**：composer 路径不再留下待消费的旧任务，用户下一条消息不会排在它的后面；命令反馈不再声称“另发消息”而实际继续。
- **git 写操作确认规范**：在 guide persona 与 guide 技能正文中加入规则——`git add/commit/push/reset/rebase/tag/merge/cherry-pick` 等写操作必须先展示 `git status`、`git diff --stat`、拟提交文件清单和提交信息，等待用户下一条消息明确确认；默认不使用 `git add -A`；`push` 单独确认。此阶段为软规范，硬门禁另立任务。
- **文档与可观测性**：新增 W4 诊断材料，说明“指导指令记录”只显示宿主命令、git 是工具调用；同步参考、限制、权限文档。
- **不新增宿主协议字段**，不改变 `execute` 授权的含义；当前提交 `10781c8` 的处置作为独立待决项（U3），不在本变更的代码范围内。

## Capabilities

### New Capabilities

- `guide-command-delivery`: 指导会话里宿主命令的附带任务如何进入模型回合、如何避免旧任务抢占新消息，以及 git 写操作的预览与确认规则。

### Modified Capabilities

（无：`skill-fit` 能力不因本变更改变。）

## Impact

- 代码：`guide-preset/commands.js`（composer 命令层与处理函数的 composer 标记）、`guide-preset/index.js`（`createUserMessage` 注入）、possibly `guide-preset/cordis.patch.yml` 与 `guide-preset/skill/SKILL.md` 的 persona/技能规则。
- 测试：`guide-preset/test/command-feedback.test.mjs` 增加同回合投递、失败、无任务、其它命令与顺序用例；必要时新增 `guide-preset/test/command-delivery.test.mjs`。
- 文档：`docs/WORK-LOG.md`（合并后的工作记录）、`docs/REFERENCE.md`、`docs/LIMITS.md`、`docs/PERMISSIONS.md`、`docs/DEVELOPMENT.md`（测试入口数如变化）。
- 运行时接口：不新增 DSH 字段；仍只使用现有 `agent/pre-step`、`ctx.commands.execute`、`createUserMessage` 和会话运行态。
- 项目状态：W3 的已验收记录保持不变；W4 在 `.guide/PROJECT.md` 中单独立项，代码修改会让 W3 的源码快照过期，W4 需要自己的 `guide_verify`。
