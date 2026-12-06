# D01：可续接子会话的 scoped 命令目录

> 类型：Feature / design question。对应原候选 #1。状态：已发布为 [#14971](https://github.com/deepseek-ai/deepseek-harness/discussions/14971)（2026-12-05），open，等待维护者回复；源码核对、隔离 Host 探针和安装版 `0.2.2-rc.5` 的 stock GUI 最小复现已补；固定 commit 的 stock GUI 仍待补。
>
> 阶段说明：本文件是方向确认前的 Discussion 材料，不是 PR 描述。[PR 描述框架](PR-DESCRIPTION-FRAMEWORK.md) 的 Changes / Testing / AI Usage 字段等维护者确认方向、进入实现阶段后再填；现在只借用该框架的证据口径，把“已核对 / 本次复现 / 既有记录 / 待验证假设 / 建议测试”分开。
>
> 发布建议：当前材料可用于内部评审和设计讨论；安装版 `0.2.2-rc.5` 的单平台 GUI 最小复现已补，但这不是固定 commit `0.2.3-alpha.3` 的运行时复现，也不是双平台证据。对外发帖时要把版本边界写在正文里。

## 内部填写区

### 1. 一句话问题

continuable 子会话有普通输入框，也能由 Host 服务列出自己的 scoped 命令，但客户端不会请求其 Host 命令目录；即使请求，通用的 agent-scoped `commands.list` / `commands.execute` RPC 也会以 `session/agent-busy` 拒绝 `origin: subagent` 的会话。客户端自有贡献（如 `/model`）在源码中独立追加，但本次安装版 GUI 的子会话没有出现实际命令菜单，所以不能把它写成“仍会显示”。问题应精确表述为“Host 命令目录不可达”，而不是“所有命令为空”或“所有客户端贡献都已确认”。需要确认这是有意的路由边界，还是应当为 continuable 子会话提供一条可用的命令路径。

### 2. 边界与关系

- 与 [D02](D02-companion-session.md) 的关系：如果 D02 选择“普通 fork 侧会话”并同时给 fork 增加独立 `agentPreset`，子会话不再是 subagent，本议题可能自然消失；当前 `fork` 仍复制源 preset（`packages/api/session-controller/src/commands.ts:295`、`:308`–`:310`），所以不能只凭“改用 side fork”就假设子 preset 命令可用。本议题只在仍走 continuable subagent 路线时需要。
- 本议题只讨论 continuable 子会话自己的 scoped Host 命令；不要求 one-shot / unknown 获得命令面，也不要求子会话获得父会话或其他 Agent 的命令。
- 不把“子会话没有 Host 命令”直接定性为 bug 或回归。Host 命令目录与 `/skill` 在源码上排除 addressed subagent，但 `/model` 明确允许 continuable；本次 GUI 的子会话没有实际菜单，不能把“源码允许”直接写成“已显示”。这更像分层产品边界，不是统一的“subagent 无命令”规则。
- 不改授权模型：命令仍由子 Agent 的 scoped 注册决定，父会话的私有命令不应泄漏；现有沙箱、审批和工具权限不因本议题放宽。

### 3. 查重与渠道

- 建议分类：Ideas；先确认设计方向，不直接提实现 PR。
- 查重关键词：`continuable commands`、`subagent slash command`、`scoped command catalog`、`subagent session command`、`子代理 命令`、`子会话 命令`。
- 2026-12-05 复核：上游 `master` 为 `841f76d3c51966375ebed9b25512ebce4ac02079`（与草案引用的固定 commit 相同）；用 GitHub Discussion 搜索核对上述关键词，未发现同题 Discussion。最近似的是 [#1101](https://github.com/deepseek-ai/deepseek-harness/discussions/1101)（plugin-namespaced slash commands）、[#9401](https://github.com/deepseek-ai/deepseek-harness/discussions/9401)（`skills/change` 不刷新技能列表）和 [#6322](https://github.com/deepseek-ai/deepseek-harness/discussions/6322)（ACP 的命令面板为空），都不是“continuable 子会话自己的 scoped Host 命令”同题；搜索受标题/正文索引和分页限制，发帖前仍需在 Ideas 分类人工再查一次。
- 2026-12-05 渠道核对：上游 `CONTRIBUTING.zh.md` 仍写明暂不接受外部 PR，反馈渠道为 GitHub Discussions；GraphQL 查询返回 `hasDiscussionsEnabled: true`，`Ideas` 分类描述为 “Share ideas for new features”，仓库没有 Discussion 模板。提交主体是 Discussion 主帖的标题 + Markdown 正文，不是 PR 描述。
- 与已有材料的区分：本议题不涉及工具表/工具可见性，也不涉及子代理内部能否执行 shell；只问 scoped Host 命令目录与执行入口。

### 4. 证据台账

> 2026-12-05 修正：原测试表把“已经被命令入口认领”与 `matchEnter` 返回 `undefined` 的未认领路径写在同一行。现拆为“Unclaimed line”和“Claimed line fails after admission”两行；`matchEnter` 的 undefined 只作为未认领证据，不能用来说明已认领后的失败/取消。对应 E7a/E7b。

| ID | 结论 | 类别 | 状态 | 来源 / 取得方式 |
|---|---|---|---|---|
| E1 | 客户端 Host 命令目录加载器对任何带 `subagentAddress` 的会话直接返回 `[]`，且发生在 `remote.commands.list` 之前 | 源码核对（固定 commit + 安装版源码抽取） | 已核对 | [service.ts#L99-L114](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-commands/src/client/service.ts#L99-L114)；2026-12-05 从安装版 `0.2.2-rc.5` 的 `app.asar` 抽取 `dsh-client-ui-commands/src/client/service.ts`，同一早退在 L99：`../../evidence/d01-stock-gui-20261205/installed-0.2.2-rc.5/ui-commands-service.ts` |
| E2 | 只有 `one-shot` / `unknown` 子会话使用只读 composer；`continuable` 使用普通 composer | 源码核对 | 已核对 | [ui-subagent/index.ts#L45-L52](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-subagent/src/client/index.ts#L45-L52)、[#L124-L131](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-subagent/src/client/index.ts#L124-L131) |
| E3a | `/` 的 Host 目录与 `/skill` 对 addressed subagent 早退；`/model` 不是同一排除，`modelSelectable` 明确允许 `continuable` | 源码核对 | 已核对 | [ui-skill/index.ts#L172](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-skill/src/client/index.ts#L172)；[ui-model-selection/directory.ts#L44-L46](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-model-selection/src/client/directory.ts#L44-L46)、[index.ts#L131-L154](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-model-selection/src/client/index.ts#L131-L154) |
| E3b | 客户端 contributions 在 Host 目录之后追加，不检查 `subagentAddress`；源码上 Host 目录为空不等于 contributions 一定为空（`/model` 的 available 对 continuable 为 true）。但本次子会话 GUI 没有菜单，不能把源码追加路径当成实测显示 | 源码核对 | 已核对（源码路径；GUI 未观察到） | [ui-commands/service.ts#L226-L251](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-commands/src/client/service.ts#L226-L251)；[ui-model-selection/index.ts#L131-L137](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-model-selection/src/client/index.ts#L131-L137)；GUI 见 E14 |
| E4 | `commands.list` / `commands.execute` 是 agent-scoped `@Remote` 方法，参数经 Typert 的 `agentId` / `lookup: 'agent'` 解析；客户端 `Session.command(line)` 也复用同一 RPC | 源码核对 | 已核对 | [commands/index.ts#L309-L320](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/interaction/commands/src/index.ts#L309-L320)、[#L360-L368](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/interaction/commands/src/index.ts#L360-L368)；[session.ts#L414-L418](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/client/sessions/session.ts#L414-L418)；生成规则 [core/agent/index.ts#L272-L280](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent/src/index.ts#L272-L280)、[typert/generator/analyzer.ts#L1189-L1195](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/typert/generator/src/analyzer.ts#L1189-L1195) |
| E5 | session-controller 的 `agent` lookup 对 `origin: subagent` 返回 `session/agent-busy`；live 子 Agent、attached 冷会话与 resumed 冷会话都走拒绝路径 | 源码核对 | 已核对 | [agent.ts#L99-L100](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/agent.ts#L99-L100)、[#L128-L134](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/agent.ts#L128-L134)、[#L165-L174](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/agent.ts#L165-L174)、[#L278-L284](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/agent.ts#L278-L284)、[#L307-L308](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/agent.ts#L307-L308) |
| E6 | 隔离 Host（安装版 `0.2.2-rc.5`，非固定 commit 构建）：Host 服务 `commands.list(childAgent)` 含子 preset 命令，父会话列表不含；Gateway 同款分发用父 sessionId 成功，用子 sessionId 的 `list` 与 `execute` 都返回 `session/agent-busy` | 既有记录（本仓库探针产物） | 已核对产物，未重跑（产物时间 2026-12-05 01:13–01:18；未写版本字段） | [probe-result.json](../../evidence/command-catalog-probe/probe-result.json)；脚本 [command-catalog-probe.mjs](../../scripts/validation/command-catalog-probe.mjs)；脚本引用 gateway / service-command-list / subagent-modes 路由；环境见 §5 |
| E7a | 客户端目录对子会话早退，continuable 仍有普通 composer；`matchEnter` 未命中返回 `undefined`，`adjudicate` 也返回 `undefined`，走 default sink，而非直接进入命令执行。这里的“未命中”是**未认领**，不是“已认领后执行失败”。注意：这是 slash source 被触发时的源码路径；本次 GUI 子会话没有菜单，不能据此断言回车一定经过 `matchEnter` | 源码核对 | 已核对 | [service.ts#L344-L346](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-commands/src/client/service.ts#L344-L346)、[input-trigger/controller.ts#L386-L397](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-input-trigger/src/client/controller.ts#L386-L397)、[machine.ts#L172](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-conversation/src/client/input/machine.ts#L172) |
| E7b | 已认领后的失败路径不是同一条：claim 提交失败时保留 claim/草稿并报错；进入 handler 后抛错/取消时 Host 侧 `command/run` + `command/done kind:error`；如果 claim 之后 `command.execute` 仍返回 `undefined`（目录在菜单与回车之间变化），客户端显示 admission error outcome，但不写 `command/run`。不能在测试表里用它冒充未认领路径 | 源码核对 | 已核对（普通会话路径；子会话尚不可达） | [machine.ts#L185-L203](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-conversation/src/client/input/machine.ts#L185-L203)、[commands/index.ts#L332-L343](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/interaction/commands/src/index.ts#L332-L343)、[#L360-L387](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/interaction/commands/src/index.ts#L360-L387)、[facade.ts#L918-L950](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-conversation/src/client/input/facade.ts#L918-L950) |
| E8 | “旧版本曾可用” | 待验证假设 | 未核实 | 无相同配置的版本/地址/命令对照；不能据此写“回归” |
| E9 | 修复后的作用域、执行日志、冷恢复、缓存和失败路径 | 建议测试 | 未执行 | 方向确认后按 §6 / PR 框架补 |
| E10 | 已有 continuable 例外的先例：queue edit 只对 live `origin: subagent` + `mode: continuable` + 子会话自己的日志后缀放行；冷 subagent 仍被 generic lookup 拒绝 | 源码核对 | 已核对 | [commands.ts#L489-L506](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/commands.ts#L489-L506)、[session-controller/index.ts#L479-L481](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/index.ts#L479-L481)、[projection-types.ts#L76-L79](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/subagent/subagent/src/projection-types.ts#L76-L79) |
| E11 | stock `0.2.2-rc.5` GUI 最小 preset：continuable 子会话的 `/example-mode` 回车后成为普通 `user/message`，子会话日志无 `command/run` / `command/done`；子会话 `/` 菜单没有弹出；父会话 `/` 菜单正常。日志证明结果，不证明客户端分支（目录早退 vs trigger 未接线） | 本次复现（安装版 GUI） | 已执行（安装版单平台；固定 commit 未复跑） | `../../evidence/d01-stock-gui-20261205/README.md`、`gui-observations.md`、`child-session-proof.json`、`gui-child-enter-example-mode-2026-12-05.png`、`gui-child-slash-no-menu-2026-12-05.png` |
| E12 | 已有 subagent-scoped 人类操作 RPC：`subagents.prompt` / `interruptByUser` / `selectModelByUser` 以 childSessionId 为目标、不经过 generic agent lookup；客户端子会话动作已按此分流 | 源码核对 | 已核对 | [subagent/index.ts#L490-L532](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/subagent/subagent/src/index.ts#L490-L532)、[#L543-L552](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/subagent/subagent/src/index.ts#L543-L552)、[#L565-L580](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/subagent/subagent/src/index.ts#L565-L580)；[session.ts#L301-L313](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/client/sessions/session.ts#L301-L313)、[#L378-L382](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/client/sessions/session.ts#L378-L382) |
| E13 | 指导仓库自己的状态表把“面板命令控制台”列为未实现；`guide-panel/` 内没有 `commands.list` / `commands.execute` 调用，因此不能把面板入口写成现有 workaround | 既有记录 | 已核对（本仓库） | [UPSTREAM-PRS.md#L28](../UPSTREAM-PRS.md)；`guide-panel/` 检索无匹配 |
| E14 | 父会话 `/` 菜单有 6 个 Host 命令（`compact`、`export`、`feedback`、`goal`、`permission`、`plan`）和客户端 `/file`、`/model`；子会话 `/` 没有任何菜单行（DOM 0 个 option）。源码说 contributions 会追加，但本次 GUI 不能证明子会话仍显示 `/model` | 本次复现（安装版 GUI） | 已执行（安装版单平台；固定 commit 未复跑） | `../../evidence/d01-stock-gui-20261205/gui-parent-menu-2026-12-05.png`、`gui-child-slash-no-menu-2026-12-05.png`、`gui-observations.md` |

### 5. 已核对事实（可直接引用）

**A. 客户端目录在 RPC 之前就短路。** `CommandUiRuntime` 的目录加载器是：

```ts
if (sessions.subagentAddress(sessionId) !== undefined) return []
```

它在检查 retained session 之前、在 `ctx.remote.commands.list(sessionId)` 之前返回空数组。因此子会话的客户端根本不会发出 `commands.list`；Host 命令目录为空不是 Host 返回空，而是客户端没有请求。客户端 contributions 在源码中仍会在目录之后追加；本次父会话 GUI 确实出现 `/file` 与 `/model`，但子会话菜单没有弹出，所以不能反过来断言子会话一定显示 contributions（见 H）。

**B. continuable 子会话有普通 composer。** `ui-subagent` 的 composer selector 只对 `unknown` 和 `one-shot` 返回只读替换；`continuable` 返回 `null`，继续使用普通 composer。所以“输入框不可用”不是本问题的原因；问题是普通 composer 的 **Host 命令源**为空。客户端 contributions 虽在源码中独立追加，但本次子会话 GUI 没有实际菜单，需要把“composer 可输入”与“slash 菜单已接线”分开（见 H）。

**C. 客户端策略是分层的，不是统一排除。** `/skill` 的 candidates 在 `subagentAddress` 非空时返回 `[]`；但 `/model` 的 `modelSelectable(address)` 对 `address.mode === 'continuable'` 返回 true，只拒绝 one-shot/unknown。因此“客户端所有 `/` 来源都排除 subagent”不成立；需要确认的是 Host 命令目录（以及 `/skill`）的排除是否有意，而不是把 `/model` 也写成同一策略。源码上 `/model` 对 continuable 可用；本次子会话没有菜单，未观察到该行。

**D. Host 侧命令注册和作用域是好的。** 在安装版 `0.2.2-rc.5` 的隔离 Host 探针中（非固定 commit 构建），continuable 子会话的 `listDescendants` 模式为 `continuable`；`ctx.commands.list(parentAgent)` 返回 6 个命令，不含 `guide-mode`；`ctx.commands.list(childAgent)` 也返回 6 个命令，包含 `guide-mode`，但**不含**父会话的 `plan`。这说明目录按子 Agent 的有效 preset 组合解析，而不是把父列表原样搬过去。本次最小 preset GUI 复现再次得到同结构：live child 的 `ctx.commands.list` 含 `example-mode`、`export`、`feedback`、`permission`；parent 含 `compact`、`export`、`feedback`、`goal`、`permission`、`plan`，不含 `example-mode`。

**E. 通用 RPC 路由拒绝子会话。** Typert 按已注册的 `agent` lookup 把 `commands.list` / `commands.execute` 的 `agent` 参数生成成 `wire: 'agentId'`、`source: 'lookup'`、`lookup: 'agent'`；仓库内没有检出的生成描述符，结论由 lookup 注册、生成规则与 0.2.2 探针行为共同支持。session-controller 把 `agent` lookup 配置为 `resolveAgent`；`liveAgent()`、attached 冷路径和 `resumeObserved()` 都会对 `hasApiSessionSubagentOwner()`（即 `session.header.origin === 'subagent'`）返回 `session/agent-busy`。因此，即使删掉客户端 E1 的早退，子会话调用 `commands.list` 也会收到 Host 错误，而不是命令列表。

**F. 已有“continuable 例外”的先例。** `SessionCommandController.updateQueue` 在发现 live Agent 是 subagent 时，会读取 `subagent` projection；只有 `mode === 'continuable'` 且 identity 来自子会话自己的日志后缀时才允许修改排队消息，否则返回 `session/agent-busy`（[commands.ts#L498-L506](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/commands.ts#L498-L506)）。这说明“对 continuable 子会话开放一部分人类输入”并非没有先例，但需要逐项定义；不能直接推广到任意 agent-scoped RPC。

**G. 该探针的环境与限制。** Windows 11 专业工作站版 build 26200；安装版 DSH `0.2.2-rc.5` 桌面运行时（非固定 commit 构建）；运行探针脚本的 Node `24.13.0`（宿主 Electron 内置 Node 未记录，既有记录称 24.21.0）；隔离 `DSH_HOME`；确定性 mock model；guide preset 以 link 方式挂载；探针日期 2026-12-05。产物本身没有版本/OS/Node 字段。Gateway 调用使用 `ctx.typertGateway.invoke` + `ctx.connection.browserPeer`，走的是与浏览器相同的 gateway dispatch，但不是 HTTP carrier 的完整往返；不能把它写成“浏览器客户端已复现”。

**H. stock `0.2.2-rc.5` 的安装版 GUI 最小复现（单平台，非固定 commit）。** 2026-12-05 在隔离 `DSH_HOME` 中用安装版桌面运行时的 Web surface 跑了一次最小 preset：父会话用默认 `standard` preset，子会话用 `provider: 'spawn'`、`delivery: 'parent'`、`agentPreset: 'd01-minimal'`，该 preset 只挂 persona 和一个注册 `/example-mode` 的插件；父子都用确定性 `li-deterministic/mock`。结果：

- 子会话 live 时 `ctx.commands.list(childAgent)` = `example-mode`、`export`、`feedback`、`permission`；父会话 = `compact`、`export`、`feedback`、`goal`、`permission`、`plan`，不含 `example-mode`。目录作用域正确。
- 父会话输入 `/` 正常弹出 8 个命令行：6 个 Host 命令加客户端 `/file`、`/model`；`/example-mode` 不在父菜单。
- 子会话输入 `/` **没有弹出菜单**（DOM 中 0 个 `dsh-slash-option`），在子会话 running 和 idle 两种状态下都一样。因此“客户端 contributions 仍会显示”在本次 GUI 没有被观察到；它是源码路径，不能写成已实测。
- 在子会话输入 `/example-mode` 回车：子会话 transcript 出现普通 `user/message`，无命令节点；子会话日志中 `user/message` seq 22 的正文是 `/example-mode`，`command/run` 计数 0，`command/done` 计数 0，随后是普通 assistant 回复。父会话能看到 subagent 完成通知。日志只证明结果；由于子会话 `/` 菜单没有打开，不能把本次回车直接写成 `matchEnter` 未命中，具体客户端分支未在 DevTools 抓取。
- 同款 Gateway dispatch：父 `commands/list` 成功；子 `commands/list` 与 `commands/execute` 都返回 `session/agent-busy`（`reason: use subagent delivery for this child session`）。

**证据边界：** 这是安装版 `0.2.2-rc.5` 的 Web surface、Windows、单平台结果；不是固定 commit `0.2.3-alpha.3` 的运行时复现，也没有在 Desktop 或 DevTools carrier 层重复。最小 preset 是 `../../evidence/d01-stock-gui-20261205/plugin/index.js` + `profile/cordis.patch.yml`；启动与 fixture 是 `host.mjs` + `fixture.mjs`。完整产物、截图和日志在 [evidence/d01-stock-gui-20261205](../../evidence/d01-stock-gui-20261205/README.md)（`README.md`、`gui-observations.md`、`live-child-state.json`、`result.json`、`child-session.v4.jsonl`、`child-session-proof.json` 及三张截图）。

### 6. 待补证据与取得方法

按“发帖前最好 / 只在声称回归时需要 / 方向确认后”分级；源码设计问题可以先于 GUI 复现发布，但必须标注未验证项。

**P0 已补（安装版 `0.2.2-rc.5`，单平台）：stock 客户端 GUI 最小复现（不用完整 guide 插件）**

目的：如果以“实际行为”发帖，用它证明这是客户端/RPC 规则，而不是本插件挂载层造成的副作用。安装版单平台已完成；固定 commit 的 GUI 仍未做，正文必须保留这个版本边界。

1. 建一个最小 preset：插件列表里只放一个小模块，调用 `ctx.commands.register({ name: 'example-mode', description: '...', handler: ... })`；不要挂 guide 的 panel / shield / admission / goal adapter。
2. 建一个普通父会话（默认 preset），再用 `subagents.startActivation` / 对应 provider 建一个 continuable 子会话，`agentPreset` 指向上面的最小 preset。
3. 至少在一个平台（Desktop 或 Web）做一次：打开子会话，输入 `/` 截图菜单；输入 `/example-mode` 回车，记录它是否成为普通消息、子会话日志是否出现 `command/run`。另一个平台可选；单平台最小复现已足够形成 Ideas 材料。
4. 同一命令在父会话做对照（父 preset 也注册一个不同名的命令，或反向验证子 preset 命令不在父菜单）。
5. 保存：OS、DSH 版本/commit、实际使用的平台（Desktop 或 Web）、preset 配置、父子 session id、菜单截图/GIF、回车后的 transcript、子会话日志中 `command/run` / `command/done` 的有无、普通 `user/message` 的有无。
6. 结论写法：只写实际看到的；如果 `/example-mode` 被当成普通消息，要贴出消息和日志证据，不能只凭源码推断。

**已完成记录（2026-12-05，安装版 `0.2.2-rc.5` Web surface）：** 上述 1–6 步已走通，最小 preset 只含 persona + `/example-mode`，父子会话都是确定性模型。父会话 `/` 菜单 8 行（6 个 Host 命令 + `/file` + `/model`）；子会话 `/` 没有菜单；子会话 `/example-mode` 回车后写入普通 `user/message`，日志 `command/run`/`command/done` 均为 0。产物见 `../../evidence/d01-stock-gui-20261205/`。**未满项：** 固定 commit `0.2.3-alpha.3` 的 stock 客户端、Desktop 平台；因此正文只能写“安装版 0.2.2-rc.5 单平台 GUI”，不能写“固定 commit 已复现”或“双平台”。

**P1 发帖前最好：真实客户端 carrier 的调用记录**

- 在 DevTools 里观察：打开 continuable 子会话时，客户端是否**根本没有**发出 `commands.list`（由于 E1 的早退）。这本身是证据。
- 如能强制调用，记录 `ctx.remote.commands.list(childSessionId)` / `execute` 的实际响应；预期仍是 `session/agent-busy`。已有 E6 的 Gateway 同款分发，P1 是补 carrier 层，不是重复 E6。
- 如果不能安全地在 live 客户端注入调用，就在正文里明确写“Gateway 同款分发已核对，浏览器 carrier 未单独抓包”，不要夸大成“客户端 RPC 已复现”。

**P2 只在声称“回归”时需要：旧版本对照矩阵**

需要同一 preset、同一命令、同一地址类型（旧版子会话是否也带 `subagentAddress`）、同一 Desktop/Web、具体 DSH 版本或 commit。只要有一项不同，就不能写成回归；当前草案不声称回归，保持这个口径。

**P3 方向确认后：实现阶段测试（按 PR 框架的 Testing 表填）**

- 作用域：子会话 list 只含子 Agent 的有效命令；父会话列表和 one-shot/unknown 不变；无跨会话泄漏。
- 执行：`command/run` / `command/done` 落在子会话日志；handler 收到的 `invocation.agent` 是子 Agent；executor 不把命令行发给模型，handler 是否产生模型工作因命令而异。
- 未认领：目录不可达或命令名无法解析时，客户端 source 不认领，`matchEnter` 返回 `undefined`，输入机走 default sink 把整行作为普通消息提交。本轮 GUI 的 `/example-mode` 得到同样的未认领结果；由于子会话 `/` 菜单没有打开，具体是目录早退还是 trigger 未接线未在 DevTools 抓取，日志只证明没有 `command/run`。未知 `/xxx` 是否应作为普通消息提交，属于全局输入规则，另行讨论。
- 已认领后失败/取消：命令入口已经返回 claim 之后，权限拒绝、取消、handler 抛错或认领过期应有明确 UI 结果，不回退成普通消息。普通会话已有 claim 失败保留草稿/错误提示的路径（`machine.ts`），Host 侧也有 `command/run` + `command/done kind:error`；子会话路径待实现后测试。
- 生命周期：冷恢复、preset 切换、`commands/change`、多客户端缓存；明确“只在 live/resident 子会话可用”还是“冷会话也能取目录”。
- 并发：同一子会话并发 list/execute；父会话和其他子会话不受影响。

### 7. 不要写 / 不要宣称

- 不写“回归”：没有旧版本同配置对照（E8）。
- 不把“未认领（`matchEnter` 返回 `undefined`，走 default sink）”和“已认领后执行失败”混成同一行；两者的证据、UI 结果和验收都不同（E7a/E7b）。
- 不把 GUI 的普通 `user/message` 结果直接写成“`matchEnter` 未命中”：源码分支和 GUI 结果分开；本次子会话没有菜单，具体客户端分支未抓取（E7a/E11/H）。
- 不写“子会话一定显示客户端 contributions”：源码追加路径与子会话实际菜单接线要分开；本次 0.2.2-rc.5 GUI 没有子会话菜单（H）。
- 不写“GUI 已复现”而不标版本：安装版 `0.2.2-rc.5` 的单平台已完成；固定 commit `0.2.3-alpha.3` 和 Desktop 未复跑。
- 不写“一行客户端修复”：RPC 的 agent lookup 仍会拒绝（E5）。
- 不写“所有子代理都应该有命令”：one-shot/unknown 是显式只读 composer（E2）。
- 不写“客户端的 bug”：Host 目录与 `/skill` 排除 addressed subagent，`/model` 则明确允许 continuable（E3a/E3b/E5），可能是有意分层。
- 不把 guide 插件的绕过层、行为宿主或本仓库的集成记录当成上游独立复现；E6 是隔离探针，E11 是安装版单平台 GUI，固定 commit 的 GUI 还没做。
- 不把 `ctx.typertGateway.invoke` 的进程内调用写成 HTTP/浏览器往返（§5 G）。

## 对外正文草案

### Title

Feature proposal: scoped host commands in continuable subagent conversations

### Summary

> Source baseline: [`841f76d3c51966375ebed9b25512ebce4ac02079`](https://github.com/deepseek-ai/deepseek-harness/tree/841f76d3c51966375ebed9b25512ebce4ac02079) (`0.2.3-alpha.3`). Runtime evidence: installed `0.2.2-rc.5`, build `3f85d888b1297107937d9bd5b853f7e733e179a4`, Windows Web surface and a deterministic mock model. Source inspection and runtime observations have different baselines.

We propose a scoped host-command catalog and execution path for continuable subagent conversations, allowing users to invoke commands registered by the child's own preset through the native composer.

The client excludes addressed subagent sessions before fetching the host catalog. The generic `commands.list` / `commands.execute` RPCs also reject subagent-origin sessions. Supporting this feature therefore requires both a client catalog path and a Host execution route, rather than removing one client condition.

Our preferred implementation is a command-specific subagent route following the existing human-operation RPCs, initially for live continuable children. The use case, evidence and proposed acceptance scope below are offered for consideration and adoption.

### Use case

A user works in a guidance, review or other continuable child conversation and needs a preset-scoped command to change its working mode. The command should execute against that child Agent, without becoming a parent operation or an ordinary message asking the model to interpret it.

The reproduction uses the stock client, a continuable child and one command plugin registering `/example-mode`. The child preset also supplies a basic persona. A test fixture provides the deterministic route, parent/child creation and inspection. No guide plugin, panel, admission adapter or settlement shield is loaded.

### Current behavior and evidence

**Pinned source**

- The [client catalog provider](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-commands/src/client/service.ts#L99-L114) returns `[]` before `remote.commands.list` for addressed subagent sessions; that invocation makes no catalog RPC.
- The [subagent composer selector](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-subagent/src/client/index.ts#L45-L52) keeps the ordinary composer for continuable children and uses the read-only replacement for one-shot/unknown.
- The [command Remote methods](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/interaction/commands/src/index.ts#L309-L320) use agent-scoped lookup. The [generic agent lookup](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/agent.ts#L128-L134) rejects subagent-origin sessions with `session/agent-busy`, so restoring the client fetch alone is insufficient.
- Existing [subagent human-operation RPCs](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/subagent/subagent/src/index.ts#L490-L532) provide a precedent for a command-specific route.

Client contributions are a separate source: [candidate synthesis](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-commands/src/client/service.ts#L226-L251) appends them independently, and [model selection](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-model-selection/src/client/directory.ts#L44-L46) allows continuable children. The host early return alone does not establish a universal exclusion of every client command.

**Installed `0.2.2-rc.5` observations**

| Check | Observation | Attachment |
|---|---|---|
| Live Host service catalog | Child contains `example-mode`, `export`, `feedback`, `permission`; parent does not contain `example-mode` | `gateway-result-redacted.json` |
| Parent `/` menu | Six host commands plus client `/file` and `/model` | `parent-menu.png` |
| Child `/` input | No menu; DOM inspection found zero command options while running and idle | `child-no-menu.png` shows the Sidebar child |
| Child Enter on `/example-mode` | Ordinary user message followed by a deterministic mock reply | `child-enter.png` shows the main child conversation |
| Child log | User-message seq 22 is `/example-mode`; zero `command/run` and `command/done` events | `child-session-proof-redacted.json`, `child-session-redacted.jsonl` |
| In-process Gateway dispatch | Parent `commands/list` succeeds; child list/execute return `session/agent-busy` | `gateway-result-redacted.json` |

The installed bundle was also inspected and has the same client early return. The GUI used an isolated `DSH_HOME` and a mock model, without an external model API. Gateway evidence is in-process dispatch, not a browser HTTP-carrier round trip.

The absence of the entire child slash menu is an observation on this build; its separate client wiring cause has not been isolated. The definite feature scope remains the child's host-command catalog and execution path.

**Reproduction and limits**

The attached `d01-evidence-2026-12-05.zip` contains screenshots, redacted results, the preset, fixture and isolated launcher. Follow `reproduction/README.md`: start `reproduction/reproduce.mjs` against the installed runtime, choose the deterministic `mock` route for parent test messages, compare parent and child `/` input, then submit `/example-mode` in the child and inspect its log. The launcher's `--verify` mode checks the Host catalog and Gateway rejection only; it does not automate the GUI.

Historical screenshots and logs are from `0.2.2-rc.5`, not a runtime build of the pinned `0.2.3-alpha.3` commit. Pinned-commit GUI, Desktop and browser-carrier capture are unverified. There is no identical-config old-version comparison, so this is not claimed as a regression. The included launcher is a packaging adaptation, not the exact launcher originally used to capture the historical screenshots.

### Requested behavior and initial scope

- Live continuable children can discover and execute the effective host commands of their own Agent.
- Catalog and execution stay child-scoped, without exposing parent-private commands or widening unrelated RPCs.
- Admitted commands use the normal `command/run` / `command/done` lifecycle; failures and cancellation do not fall back to model messages.
- One-shot/unknown remain read-only. Globally unknown `/xxx` input policy is outside this proposal.
- Initial implementation targets live children. Cold catalog/resume and cache semantics may follow separately.

### Alternatives considered

- A separate panel console could resolve the child and invoke its command service, but it is not implemented and would add another interaction and maintenance path.
- A client command contribution alone does not supply a Host execution path: `Session.command(line)` still uses the rejected generic agent-scoped RPC.
- Per-fork preset selection is a separate architectural option. The [current fork](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/commands.ts#L294-L314) inherits the source preset, so this option depends on another feature rather than being an available substitute.

### Validation scope

| Item | Existing evidence | Validation after implementation |
|---|---|---|
| Catalog/scope | Installed-build live Host catalog and GUI comparison | Child menu shows its commands; parent and other modes remain unchanged |
| Execution | Installed-build ordinary message, zero command events, Gateway refusal | Correct child Agent reaches the handler; lifecycle is logged in the child |
| Failure after claiming | No successful admission through this child route today | Denial, exception and cancellation never become model input |
| Unclaimed line | Installed-build `/example-mode` became ordinary input; exact client branch unisolated | Registered command becomes claimable; unknown `/xxx` remains a separate policy |
| Cold resume/cache | Unverified | Lifecycle and invalidation coverage when included in scope |

This is a feature proposal with current-behavior evidence, not an implemented patch. Post-change tests have not run.

### Recommended implementation and adoption scope

We recommend a **subagent-scoped command catalog/execution route**, following the existing subagent human-operation RPCs, and connecting the client command source to that route for live continuable children.

This retains the generic agent lookup's ownership restriction while adding commands for conversations that support continued human interaction. If existing command RPCs are reused, any lookup exception should remain command-specific and leave unrelated RPCs unchanged.

The feature would let plugins reuse native command interaction and avoid a parallel panel console. Please consider the capability for adoption; exact interfaces, restoration and resource ownership can follow the upstream architecture. Cold-child support and the broader slash-menu wiring observation can remain follow-up work rather than requirements for the initial implementation.

### Evidence attachments

`d01-evidence-2026-12-05.zip` contains the three PNGs, redacted logs/Gateway results and the `reproduction/` entry point. The three images may also be attached inline for quick inspection.

## 发布为 GitHub Discussion（操作说明）

中文稿为 [D01-discussion-zh.md](D01-discussion-zh.md)。中英文已同步“建议采纳”定位；英文正文从 `### Summary` 到 `### Evidence attachments`，中文正文从 `## 摘要` 开始。标题单独填写，内部材料不复制到主帖。

本地提交套件：`evidence/d01-submission-20261205/README.md`，包含独立正文、标题与 attachments。主帖粘贴正文，3 张 PNG 可分别拖入，证据 ZIP 单独上传；无需上传整个提交套件 ZIP 或内部台账。

源码基线为固定 `0.2.3-alpha.3` commit；历史截图和日志为安装版 `0.2.2-rc.5`，两者不可混用。复现启动器为本轮包装适配，验证状态写在套件 README 与 `packaging-verification.json` 中，不据此宣称实现后的功能已通过测试。

提交目的为提供功能与实现方向建议，供维护者评估采纳；本轮没有对外上传、发帖、提交或推送。上游当时的接收政策和分类应在实际发帖前核对。
