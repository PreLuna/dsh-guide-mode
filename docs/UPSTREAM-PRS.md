# 上游功能候选清单（原 PR 规划草案）

> **2026-12-04 投稿口径更新**：目标是 1 个上游仓库，不是只反馈 1 个问题。原有 5 个技术候选现整理为 [4 个 Discussion 议题与填写框架](upstream/README.md)；其中 #4 与 #2 是同一架构问题的两个备选，不同时要求实现。上游当前暂不接受外部 PR，先通过 Discussions 讨论功能方向。下文 P0–P3 属于本插件内部优先级；所有建议 API、兼容性和测试均需后续确认，不代表已获上游认可。

> 2026-12-04 · 基于 DSH `0.2.2-rc.5`、guide preset `1.4.8`、组件 `1.2.2`、manager `1.4.3`
> 目标仓库：`deepseek-ai/deepseek-harness`
> 原则：先独立的功能 Discussion，确认推荐扩展点和实现方向，再按届时政策提供分支或 PR；不在一个改动里混多个独立 API。

## 1. 结论

按当前“指导会话 = continuable subagent”的路线，**本插件有 3 项扩展诉求**（是否需要上游改动尚待确认）：

1. **P0**：允许 continuable 子代理会话加载命令目录（否则指导子会话没有 `/guide-mode`）。
2. **P1**：给本地子代理增加 `internal` 标记（不显示在任务列表、不参与 `waitForTreeWork`、结算默认不通知）。
3. **P2**：给 `subagents.startActivation` 一个公共准入/守卫钩子（现在只能面板 assert，第三方直连可绕过）。

另有 **1 个架构替代候选**和 **1 个可选增强**：

4. **P1-alt**：`session.fork({ agentPreset })`（平级/侧会话），如果上游接受，指导可能不再需要 subagent，因而减少对 #2、#1 和部分准入适配的依赖；#3 是否仍有独立价值需重评。
5. **P3**：异步 `tools.guard` 或 per-Agent 工具投影钩子（减少逐 Agent 包装的维护成本；具体竞态仍待独立复现）。

所以：**当前路线 3 项诉求 + 1 个架构替代 + 1 个可选 = 5 个技术候选**，不等于 5 个必提 PR；先按 [4 个 Discussion 草案](upstream/README.md)确认问题与架构方向。

## 2. 清单

| # | 上游包/面 | 类型 | 优先级 | 解决什么 | 我们现在的绕过 | 状态 |
|---|---|---|---|---|---|---|
| 1 | `dsh-client-ui-commands` | Feature | **P0** | 指导子会话没有 `/guide-mode` | 面板命令控制台（未实现） | [D01 草案](upstream/D01-continuable-commands.md) |
| 2 | `dsh-subagent` + `dsh-client-ui-subagent` | Feature | **P1** | 任务列表、`waitForTreeWork`、冷恢复结算通知 | goal facade + shield 包装 | [D02 方案 B](upstream/D02-companion-session.md) |
| 3 | `dsh-subagent` | Enhancement | **P2** | 准入靠方法赋值包装；测试 Host 上覆盖直接调用者，但非公共契约，计数 per-tree、异步、冷恢复不覆盖 | `public-start-activation`（旧记录曾为 `advisory-panel-assert`） | [D03 草案](upstream/D03-activation-policy.md) |
| 4 | `dsh-session` / `dsh-agent` | Feature | **P1-alt** | 评估以普通 fork 侧会话替代 subagent | 整套 subagent 方案 | [D02 方案 A](upstream/D02-companion-session.md) |
| 5 | `dsh-tools` / `dsh-agent` | Enhancement | **P3** | 同步 guard 与异步解析难组合；竞态仍待独立复现 | 逐 Agent 包装工具定义 | [D04 草案](upstream/D04-async-tool-policy.md) |

## 3. 各项详情

### 3.1 #1 命令面：允许 continuable 子代理会话加载命令目录

**证据**

- `dsh-client-ui-commands/src/client/service.ts` 的命令目录 provide 里有一行：
  `if (sessions.subagentAddress(sessionId) !== undefined) return []`。
- 指导子会话是 `subagentchat`，必然带 subagent 地址；客户端因此既不列出 `/guide-mode`，也不会把输入交给 Host。
- Host 侧命令本身是注册成功的：`guide-preset/commands.js` 调用了 `ctx.commands.register`；行为宿主测试 `ctx.commands.execute(childAgent, '/guide-mode discuss')` 通过。
- 2026-12-05 安装版 `0.2.2-rc.5` stock GUI 最小 preset 复现：父会话 `/` 菜单正常；子会话 `/` 菜单没有弹出；子会话 `/example-mode` 回车后成为普通 `user/message`，子会话日志无 `command/run`/`command/done`。证据见 [D01](upstream/D01-continuable-commands.md)、[evidence/d01-stock-gui-20261205](../evidence/d01-stock-gui-20261205/README.md)。固定 commit 的 GUI 和 Desktop 仍未复跑。
- 老版本可用的记录尚未补齐相同配置、具体版本和地址路径对照，暂不据此认定为回归。

**建议改动**

- 只对 `one-shot` / `unknown` 子代理保持空目录；`continuable` 子代理允许加载命令目录。
- **2026-12-05 证据更新**：隔离 Host 探针显示，通用 `commands.list` / `commands.execute` 的 `agent` lookup 会以 `session/agent-busy` 拒绝 `origin: subagent` 的会话（即使是 live 子 Agent）。因此仅放开客户端目录过滤不够，必须同时确定子会话可用的 Host 命令入口；证据与候选方向见 [D01](upstream/D01-continuable-commands.md)。
- 补测试：continuable 子代理能列出并执行 scoped host command；one-shot/unknown 不回归；主会话命令不变。

**收益**

- 恢复原生 `/guide-mode`，不需要面板命令回退。
- 对其他“可续接子代理”插件也通用。

**风险**

- 如果上游认为“子代理一律不提供命令面”是产品决定，这个 PR 会被拒；那就只能走面板回退。
- 需要确认 `commands.list(childSessionId)` 解析到子 Agent 的 scoped 命令；Host `execute(childAgent)` 已证明注册存在。

**建议标题**

`Allow continuable subagent sessions to expose their scoped command catalog`

### 3.2 #2 `internal` 标记：不是任务的本地子代理

**证据**

- 已有草案：[UPSTREAM-ISSUE-subagent-internal-2026-12-03.md](UPSTREAM-ISSUE-subagent-internal-2026-12-03.md)。
- `SubagentStartRequest` 没有 `internal`；catalog 只有 `one-shot / continuable / external / unknown`。
- `waitForTreeWork` 会等待运行中的指导子会话；冷恢复结算会以 `delivery: 'parent'` 注入 `Background subagent …`；任务页必然出现指导会话。

**建议改动**

- `SubagentStartRequest.internal?: boolean` + `SubagentCapabilities.internal`。
- catalog 记录 `internal`（版本兼容 v0–v3）；客户端任务视图默认隐藏/折叠。
- `waitForTreeWork` 跳过 `internal` 成员；仍 resident、仍可 cold resume。
- `internal` 默认 `delivery: 'caller'`；显式 `'parent'` 仍按原语义通知。
- 模型可见性仍由插件用 `tools.guard` / 投影决定，不放进 subagent 服务。

**收益**

- 删除 goal facade、shield 对父 `followup/steer/inject` 的包装、任务页隐藏需求。
- 对其他“陪伴/审查/教学”型插件通用。

**规模**

- 中：`types.ts`、`catalog.ts`、`manager.ts`、`index.ts`、`projection-types.ts`、`client/ui-subagent` + 测试。
- 目标是保持默认行为并兼容旧调用与数据，仍需按实际 API 和持久化改动验证。

### 3.3 #3 公共准入钩子：让 `startActivation` 可被策略拦截

**证据**

- 0.2.2 的 `subagents` 经 Cordis accessor proxy 暴露。早期探针用函数同一性判断 `startActivation` 赋值，得到 `write: silently-ignored`，因此一度认为只能 `advisory-panel-assert`。**2026-12-06 隔离安装版 0.2.2-rc.5 Host 更正**：绕过面板直接调用 `ctx.subagents.startActivation` 的第 5 个指导被 `startActivationWithAdmission` 拒绝（`enforcement=public-start-activation`），说明至少在该 Host 上包装是硬校验；同一性探针可能被代理读时包装误导。
- 现在的实际缺口不是“只覆盖面板”，而是：包装依赖方法赋值（不是公共契约）、计数是 per-tree（与文档的 profile 语义不一致）、检查是异步 read-then-decide、冷恢复不经过 `startActivation`。
- 这不是“没有权限”，是缺少公共的 pre-start 策略点。

**建议改动**

- 二选一：
  - `subagents.registerActivationGuard(guard)`：`guard({ parent, provider, agentPreset, spec })` 可返回拒绝原因/抛 `SubagentError`；
  - 或一个公开的 `beforeStart` 事件/中间件，语义与现有 `tools.guard` 对齐。
- 如果维护者不愿加策略点，至少让“赋值被忽略”变成显式错误，而不是静默降级。

**收益**

- 准入从方法赋值包装变成真正的公共契约；不再依赖代理写行为。
- 可删除 `guide-admission/core.js` 里的 proxy 探测、serviceKey 和 advisory 分支；per-tree/异步/冷恢复缺口由宿主统一处理。

**风险**

- API 设计需要维护者认可；太像“给一个插件开后门”会被拒，最好描述为通用的 subagent activation policy。

### 3.4 #4 `session.fork({ agentPreset })`：架构替代候选

**证据**

- `docs/MIGRATION-0.2.2-rc.5.md`：`session.fork` 在 `0.2.3-alpha.3` 仍无 `agentPreset`；issue 草案已备，暂不提交。
- 现有 guide 用 `subagents.startActivation({ provider: 'guide-fork', agentPreset: 'guide' })` 启动子代理，因此继承了任务列表、`waitForTreeWork`、结算通知、命令面这四类子代理语义。

**建议改动**

- 给 `session.fork` 增加可选 `agentPreset`（以及需要的 `origin: 'side'` / 平级会话语义），让 fork 出来的会话：
  - 继承父会话已完成轮次；
  - 使用独立 preset；
  - 不是父会话的子代理成员，不进入任务 catalog，不参与 `waitForTreeWork`，不触达父会话结算通知；
  - 有正常命令面。

**收益**

- 一次消除 #1/#2 的大部分需求；panel 可以改为“fork 一个侧会话”，不再需要 `guide-fork` provider、goal adapter、shield 包装。
- 对其他“陪伴式旁路会话”插件也通用。

**风险**

- 范围大，涉及 session/agent/preset/权限；维护者可能更愿意先做 `internal` 这种小口子。
- 如果 #4 被接受，先重评本插件对 #1/#2/#3 的需求；#2 不与它同时推进，#3 是否仍有独立价值另行判断。

### 3.5 #5 异步 `tools.guard` / per-Agent 投影钩子（可选）

**证据**

- `tools.guard` 在 0.2.2 是同步的，而 `subagents.resolveName` 是异步的；守卫只能拦“已知道是指导”的目标，精确解析靠一层 execute 包装。
- 现在 `guide-panel/model-projection.js` 遍历 `agents.list()` + `tools.view(agent)` 逐 Agent 包装定义，并在 `agent/created`、`tools/change` 重扫；同一函数对象只包一次。
- 并发改名或旧名字的竞态尚待确定性复现；执行包装承担最终拒绝，不能据此声称已出现成功的未授权调用。

**建议改动**

- 让 `tools.guard` 支持 async（或提供 `guardAsync`），或在 guard 入参里预解析目标 identity。
- 或者提供 per-Agent 工具可见性投影的公共入口，避免插件自己包装定义。

**收益**

- 删除逐 Agent 包装和重扫逻辑；减少版本漂移风险。
- 不是当前阻塞项，优先级低于 #1–#4。

## 4. 不建议单独提的

以下应并入 #2，避免碎片化：

- 冷恢复结算 `delivery: 'caller'`：并入 `internal` 的默认 delivery 语义。
- 任务页隐藏指导会话：并入 `internal` 的 catalog 字段和 client 过滤。
- `waitForTreeWork` 跳过指导：并入 `internal`。
- 客户端 command contribution 作为子代理命令面：这是我们的回退方案，不应要求上游接受。

## 5. 提交顺序建议

1. **先定架构方向**：用 [D02](upstream/D02-companion-session.md) 讨论 #4 / #2 两个备选，先请求推荐的公共组合方式，不同时要求两个 API。
2. **按独立价值推进命令面**：若 continuable 子会话仍需要原生命令，单独补 [D01](upstream/D01-continuable-commands.md) 的最小复现。内部 P0 不等于上游严重度。
3. **重新判断准入需求**：架构明确后再决定是否补 [D03](upstream/D03-activation-policy.md)，包含并发预留和失败释放语义。
4. **工具策略后置**：[D04](upstream/D04-async-tool-policy.md) 先收敛执行检查方向，并核对最新扩展点和竞态证据。
5. 各 Discussion 先说明场景、当前公共 API、期望行为、替代方案及验证计划；方向明确后按接收方式提供分支或 PR。首轮不一次发布全部草案。

## 6. 数量口径

- **当前 subagent 路线诉求**：3 项（#1、#2、#3），不预定都需上游实现。
- **架构替代**：1 个（#4）；与 #2 放在同一议题内取舍，其余诉求随方案重评。
- **可选增强**：1 个（#5）。
- **不建议单独提**：3 个子项（结算 delivery、任务页隐藏、`waitForTreeWork`），并入 #2。

因此对外表述建议用：**“针对 1 个上游仓库，整理了 5 个技术候选、4 个独立反馈议题；先确认架构与扩展方向，实现 PR 的数量和接收方式待定。”**
