# 技能三档清单（W3）

> 状态：2026-11-26 定稿候选
> 权威：`ctx.skills` 的实际合并目录 + skills-manager 的停用状态。本文是**指导层默认策略**，不替代技能自己的正文，也不替代用户的任务授权。
> 相关：[V1 规格](GUIDE-PROJECT-TEMPLATE.md) 第 6 节、[指导流程](GUIDE-FLOW.md)。

## 1. 分档规则

| 档 | 谁启动 | 指导层行为 |
|---|---|---|
| `auto` | 指导可直接加载 | 只代表“允许自动加载”；有副作用仍检查工作项 `authorization` 的 `write/execute` |
| `consent` | 用户同意后加载 | 技能级同意，范围明确为 `once`（本次）或 `standing`（以后这类手动技能通过指导入口加载）；任务授权不能替代 |
| `user` | 用户 `/name` 启动 | 指导只准备 `/name + 具体需求`；高影响清单优先于 frontmatter 的 `modelInvocable` |
| 不可用 | — | `ctx.skills` 没有、被 skills-manager 停用、或 `model/user` 都不可调用 |

清单优先级：**指导层清单 > 技能 frontmatter**；可用性优先级：**实际目录 > 清单**。

## 2. 定稿清单

### auto

| 技能 | 依据 |
|---|---|
| `code-review` | 只读审查，模型可调用 |
| `codebase-design` | 设计词汇/模块接口，模型可调用 |
| `diagnosing-bugs` | 诊断循环，模型可调用 |
| `domain-modeling` | 术语/ADR，模型可调用 |
| `grilling` | 提问压力测试，模型可调用 |
| `research` | 事实检索，模型可调用 |
| `tdd` | 测试驱动开发，模型可调用 |
| `verification-before-completion` | 完成前验证，模型可调用 |

> `writing-plans` 不在此档：本机 skills-manager 当前停用；即使 frontmatter 允许，也不得推荐。

### consent

| 技能 | 说明 |
|---|---|
| `ask-matt` | 交互式求助 |
| `grill-me` | 无仓库的澄清访谈 |
| `retro` | 复盘 |
| `to-questionnaire` | 生成问卷 |
| `wait-what` | 解释/对齐；表达服从指导层 |

### user

| 技能 | 说明 |
|---|---|
| `to-spec` | 写规格 |
| `to-tickets` | 拆工单 |
| `wayfinder` | 大范围寻路 |
| `handoff` | 交接 |
| `triage` | 分诊 |
| `setup-matt-pocock-skills` | 配置 tracker |
| `implement` | 实现 |
| `implement-spec` | 按 spec 并行实现 |
| `improve-codebase-architecture` | 架构改进 |
| `grill-with-docs` | 有仓库的澄清 + 文档 |

### 待审视 / 当前停用

| 技能 | 状态 |
|---|---|
| `brainstorming` | 当前停用，不推荐 |
| `executing-plans` | 当前停用，不推荐 |
| `subagent-driven-development` | 当前停用，不推荐 |
| `receiving-code-review` | 当前停用，不推荐 |
| `systematic-debugging` | 当前停用，用 `diagnosing-bugs` 代替 |
| `test-driven-development` | 当前停用，用 `tdd` 代替 |
| `writing-plans` | 当前停用，不推荐 |
| `teach` | 可用但暂不进入三档；需要时按 `user` 处理 |

## 3. 执行边界

- `auto` 只解决“能不能加载”，不解决“能不能写/执行”。
- `consent` 只解决“这个技能是否加载”，不是“这项工作是否授权”。
- `user` 技能即使 `modelInvocable=true`，只要在 `user` 清单里就仍由用户启动；如果技能自身不允许用户启动，才降级为 `auto` 并标 review。
- 用户发送 `/name` 后先记 `requested`；确认加载成功才记 `loaded`；失败记 `failed`。
- 不在清单里的技能不会被静默当成“已经审核过”；仍以 `ctx.skills` 的实际目录和 frontmatter 的 `model/user` 权限为准，`guide_prepare` 的 `review` 会提示未审核。`auto`/`consent`/`user` 清单只覆盖本文列出的技能。

## 4. 变更记录

| 日期 | 变更 |
|---|---|
| 2026-11-26 | W3 定稿候选：移除当前停用的 `writing-plans`；加入 `codebase-design`；明确停用替代和 consent 范围 |
