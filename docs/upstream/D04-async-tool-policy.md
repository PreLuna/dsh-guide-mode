# D04：工具执行前的异步策略检查

> 类型：文档建议（Documentation proposal；建议采纳，不是缺陷报告）。对应原候选 #5。状态：已发布为 [#15018](https://github.com/deepseek-ai/deepseek-harness/discussions/15018)（2026-12-06，就地更新标题与正文），open，等待维护者回复；建议在插件开发文档中补充一个最小示例，并把目标身份绑定列为后续研究项。

## 内部填写区

- 建议分类：Ideas。先确认官方组合是否足够；工具可见性投影仅列为其他方向，不要求同帖同时实现两套 API。
- 查重关键词：`async tools.guard`、`tool execution policy`、`resolveName guard`、`pre-execute guard token`、`per-agent tool projection`。
- 既有材料：[候选分析 §3.5](../UPSTREAM-PRS.md)、[迁移记录](../MIGRATION-0.2.2-rc.5.md)。§3.5 中 `tools.view` 的逐 Agent 发现属 0.2.2-rc.5 记录；`0.2.3-alpha.3` 公开面是 `get(name, scope)`/`getAll(scope)`，引用时须标版本。
- 证据入口：[模型投影与执行包装](../../guide-panel/model-projection.js)、[兼容矩阵](../../scripts/validation/compat-matrix.mjs)。
- 官方组合已存在：异步 `tools/pre-execute` 产出结论 → 按本次 `execution.token` 保存 → 同步 `tools.guard` 终审；Liveshare 已在使用（`packages/experimental/liveshare/src/host/fork-enforcement.ts:895`–`:967`）。因此“异步检查没有入口”不成立，D04 不再以此为由请求 async guard。
- 仍待决定的是：该组合是否应被文档化/简化；以及异步解析出的目标身份能否约束实际执行对象。固定 commit 没有 rename API，catalog 只追加；单 token 直通仍是待验证假设，必须证明完整调用路径可到达不同目标且未被成员授权拒绝，不能只凭两次解析结果不同就称为漏洞。
- `rootOf` 已有 exact-live-caller/root 检查（`packages/subagent/subagent/src/manager.ts:530`–`:540`）；树根替换应作为回归用例，不是缺失能力。
- `tools/execute` 事件监听器按 Agent/scope 注册一次即可，不需要随每个工具定义变化重新包装；逐工具替换 `definition.execute` 是另一种 workaround，不能混为一谈。
- **锚点复核（2026-12-06）**：在 `D:\deepseek-harness\wt-841f76d3`（`841f76d3`）上逐条核对本文正文的全部 `path:line`，均成立；该工作树无 `node_modules`、无构建产物，本轮未运行 DSH 测试或行为验证。因此下文的“源码核对”可信，但“组合已跑通”仍不能写。
- **版本与测试边界（2026-12-06）**：当前可运行的环境只有安装版 `0.2.2-rc.5`（`dsh --version` 输出）；`0.2.3-alpha.3`（`841f76d3`）在当前机器上没有可运行构建。安装版 `0.2.2-rc.5` 的 `dsh-tools` 已包含 `tools/pre-execute`、`exec.token` 和同步 guard（从 `app.asar` 抽出的 `src/*.ts` 核对），说明入口在该版本就存在，但它不是同一源码基线，不能替代固定 commit 的运行证据。因此本轮**没有在任一版本上运行 token+guard 组合**，正文必须把“固定 commit 未运行”写清楚，并给出后续补跑条件。
- **对外结尾已收敛**：原 “Questions for maintainers” 和六点建议已改为 “建议采纳的范围” 三段：只请求文档最小示例，身份绑定列为后续研究项，不提出新增 API 请求。发布稿中不再保留“我们接受不新增 API”之类的重复让步。
- **对外写作提示已清理（2026-12-06）**：`BODY.md` 不含 `【待补】`、“对外只说”、“我们建议正文”等内部说明；状态句统一为“本文依据固定 commit 的源码核对，尚未执行组合验证、插件替换或目标身份一致性测试”。
- **guard 返回值表述已修正**：返回 `false` 的是 Liveshare 的 `authorizeReadPath` 回调，不是最终 `ToolGuard`；guard 返回拒绝信息或 `undefined`。正文与附件 `SOURCE-AUDIT.md` 已同步。
- **内部待办（不发布）**：官方组合最小复跑、拒绝时副作用为零的断言、verdict 清理（含取消/卸载）、单 token 完整路径证明、相邻测试。解除条件：获得固定 commit `0.2.3-alpha.3` 的可运行构建或隔离 Host；未执行前不写“已跑通”“已复现”或“测试通过”。
- **“可以替换并删除”是待集成验证的方案**：源码先例（`fork-enforcement.ts:938`–`:960`、`:948`、`:967`–`:971`）足以说明组合可行，但本插件还没有在固定 commit 上做这次替换。正文只能写“我们计划用该组合替换 `send_message` / `interrupt_agent` 的逐定义包装，替换验证通过后再删除”，不能写成既成事实。替换至少要验证：scope 覆盖、无 verdict 时 fail closed、`resolveName` 失败时的错误文本与是否仍调用工具体、拒绝结果与现包装一致、`list_agents` 的结果行过滤仍保留。
- **值得补的三类证据（均未执行）**：① 官方组合最小验证——最小插件只注册 producer 和 guard，对可控工具体跑一次，断言 guard 读到同一 `exec.token` 的 verdict 并在工具体之前拒绝；② 拒绝时副作用为零——工具体与下游服务调用 0 次、只产生 denial；注意 guard 在 approval 之后求值（`pipeline.ts:274`–`:284`），不要写成“批准前就拒绝”；③ 结果清理——`tools/result` 覆盖 allow/deny/cancel/error 四类结局（`pipeline.ts:425`–`:453`、`:463`–`:477`、`:497`–`:498`），另有拆卸时 `clear()`（先例 `:967`–`:971`），且读不到 verdict 时必须 fail closed（先例 `:932`–`:936`）。

## 对外正文草案

> 源码基线：`deepseek-harness` @ `841f76d3c51966375ebed9b25512ebce4ac02079`（`0.2.3-alpha.3`）。下列 `path:line` 均指该 commit。

> **版本与测试边界**：本轮只有安装版 `0.2.2-rc.5` 可运行；`0.2.3-alpha.3`（`841f76d3`）在当前机器上没有可运行构建。因此本文的 `path:line` 和关键判断来自固定 commit 的源码核对，token+guard 组合**没有在任一版本上运行**。安装版 `0.2.2-rc.5` 的 `dsh-tools` 也已有 `tools/pre-execute`、`exec.token` 和同步 guard（从安装包抽取源码核对），但它不是同一基线，不能替代固定 commit 的运行证据。我们会在有该版本构建后补跑；在那之前，本文不把这条组合表述为已验证。

### 标题

文档建议：提供异步工具策略与同步 guard 的组合示例

### Summary

从固定 commit 的源码看，上游已经能用现有扩展点实现“异步解析 + 最终单调拒绝”：`tools/pre-execute` 异步算出结论，按本次执行的 `token` 保存，同步 `tools.guard` 读取该结论并作最终拒绝。Liveshare 的 fork enforcement 就是按这个组合写的。因此我们不再把“支持异步 guard”本身当作缺失能力。

我们的建议是：

1. **把这条组合作为公开 recipe 文档化（可选地附一个最小示例）**，而不是新增异步 guard API。
2. **把“目标身份绑定”暂列为后续研究项**：策略为“目标 X”作出的允许/拒绝，如何约束实际执行对象？`tools/execute` 不能把解析出的身份交给工具体；工具体可能再次解析。这个缺口是否真实可被利用，仍需确定性证明；在证明之前，不提出新增 API 请求。

下面先说明现状，再给出建议采纳的范围。

### Use case

一个非官方插件需要对工具操作的目标会话执行访问策略。工具参数使用可读名称，而可靠的名称解析需要异步读取会话 catalog（例如 `subagents.resolveName` 会异步读取 catalog，`packages/subagent/subagent/src/index.ts:334`–`:361`）。

现有组合已经可以表达“解析目标、判断策略、最终拒绝”。插件真正担心的是：策略层解析到目标 X 并允许后，工具体是否会对同一个 X 执行；如果工具体再次解析名称，中间发生名称/身份变化，策略的结论是否仍有效。模型是否看到某个工具或会话是另一项产品策略；隐藏候选项本身不能代替执行时检查。

### Current behavior and evidence

`tools.guard` 的公开类型是同步的：[`ToolGuard`](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/tools/src/contracts.ts#L418-L426) 返回 `string | ToolGuardDenial | undefined`，没有 `Promise`（`packages/core/tools/src/contracts.ts:418`–`:426`）。[`ToolsService.checkGuards`](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/tools/src/index.ts#L542-L550) 直接调用 `guard(exec)`，没有 `await`（`packages/core/tools/src/index.ts:542`–`:550`；注册在 `:528`–`:535`）。所以 guard 不能自己等待 `resolveName`。

但 `tools/pre-execute` 是异步 waterfall，签名返回 `Promise<PreToolDecision>`（`packages/core/tools/src/events.ts:8`–`:18`），并且先于 approval、guards 和 dispatch 执行（`packages/core/tools/src/pipeline.ts:261`–`:304`、`:375`–`:382`、`:349`）。Liveshare 的在树（in-tree）实现把两者组合起来（[`fork-enforcement.ts:938`–`:956`](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/experimental/liveshare/src/host/fork-enforcement.ts#L938-L956)）：

- 用 `execution.token` 作为每次执行的键，而不是可复用的模型 call id（`packages/experimental/liveshare/src/host/fork-enforcement.ts:895`–`:897`）；
- `tools/pre-execute` 监听器先 `await source(exec)` 写入 verdict，再 `next()`（同文件 `:938`–`:956`）；
- 同步 guard 注册时通过 `authorizeReadPath(..., token)` 读取该 verdict（同文件 `:932`–`:937`、`:948`）；
- `tools/result` 时删除该 token 的 verdict（同文件 `:967`）。

这条组合同时保留了异步解析和 guard 的单调最终拒绝，因此“异步检查需要新增 async guard”不成立。以上是固定 commit 的源码核对；本轮没有可运行的 `0.2.3-alpha.3` 构建，也没有在安装版 `0.2.2-rc.5` 上运行这条组合，所以运行验证仍留在 Validation plan。

`tools/result` 是清理 verdict 的收敛点（[`pipeline.ts:463`–`:499`](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/tools/src/pipeline.ts#L463-L499)）：`complete()` 对 `post-result` 先 post-execute 再 `finish()`，对 `final-result` 直接 `finish()`，两条路径都会在返回前 `notifyResult()` 发出 `tools/result`（`packages/core/tools/src/pipeline.ts:425`–`:453`、`:463`–`:477`、`:497`–`:498`）；拒绝、取消和门禁抛错都落在这些分支里，所以按 token 删除不会漏掉被拒绝的调用。Liveshare 就是这样做的（[`fork-enforcement.ts:966`–`:971`](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/experimental/liveshare/src/host/fork-enforcement.ts#L966-L971)）：`tools/result` 时 `verdicts.delete(exec.token)`，拆卸 disposer 再 `verdicts.clear()`（`packages/experimental/liveshare/src/host/fork-enforcement.ts:967`–`:971`）。它的路径授权回调在读不到 token 或对应 verdict 时返回 `false`（同文件 `:932`–`:936`），随后由 guard 转换为最终拒绝，不会默认放行。

这里还有一个容易写错的边界：guard 在 approval 之后才求值（`pipeline.ts:274`–`:284`），所以“拒绝发生在工具体之前”成立，“拒绝发生在任何用户可见动作之前”不成立——需要 approval 的工具可能已经弹过确认。因此可确认的边界是：工具体和下游服务未执行；approval 提示是否出现不在本文判断范围内。

`tools/execute` 也是异步 around-dispatch waterfall（`packages/core/tools/src/events.ts:19`–`:29`、`packages/core/tools/src/pipeline.ts:375`–`:382`），可以 await 解析并拒绝。但它的 dispatch 视图只允许替换 `signal`，调用身份和参数保持不可变（`packages/core/tools/src/contracts.ts:241`–`:249`）。包装器即使解析出目标 SessionId，也不能把该身份交给工具体；工具体通常仍会按名称重新解析（例如 `send_message` 在 `execute` 内再次调用 `subagents.resolveName`，`packages/subagent/tool-subagent-control/src/index.ts:74`–`:82`）。

这里需要区分两种 workaround：

- **`tools/execute` 事件监听器**：按 Agent/scope 注册一次即可；工具定义注册/变化不需要重新包装。它仍不能把解析身份交给工具体。
- **逐工具替换 `definition.execute`**：这是当前插件在 0.2.2 记录中的另一条路径，维护成本更高；它不是 `tools/execute` 事件的固有要求。

身份缺口目前仍只是假设。固定 commit 没有重命名 API，catalog 只追加（`packages/subagent/subagent/src/names.ts:12`–`:25`、`packages/subagent/subagent/src/catalog.ts:149`–`:181`）；`resolveName` 的单 token 分支在“尚不是树内名字”时会把 token 当作 SessionId 返回（`packages/subagent/subagent/src/index.ts:349`–`:361`，直通在 `:360`）。两次解析可能不同，但这本身不等于错误投递：还要证明完整调用路径能到达不同目标，并且在成员授权阶段没有被拒绝。`rootOf` 已有 exact-live-caller/root 检查（`packages/subagent/subagent/src/manager.ts:530`–`:540`），树根替换应作为回归用例，不是缺失能力。

根据我们在 `0.2.2-rc.5` 的集成记录，当前组合是“同步快速拒绝 + 执行包装”承担异步解析（**既有记录，未在 0.2.3-alpha.3 复跑**）。我们尚未证明已经成功执行了本应被拒绝的调用，也尚未证明单 token 直通能造成错误投递。

### Requested behavior and scope

按优先级：

1. **建议把官方组合写成公开 recipe。** 建议文档给出“`tools/pre-execute` 异步 producer + 按 `exec.token` 保存 + 同步 `tools.guard` 终审”的最小示例，并写清 token 生命周期和清理点；这里不要求新增 API。
2. **评估接线简化（可选，不作为请求）。** 如果维护者认为样板代码、token 清理和 scope 生命周期值得封装，可以再讨论一个更窄的便捷入口；但应先说明它相对官方组合减少了什么，而不是把它描述成“异步检查不可用”。
3. **身份绑定暂列为后续研究项。** 本提案只陈述结构缺口（策略结论无法传给执行体、工具体会二次解析），不提出新增 API 请求；只有在确定性复现“允许的目标 ≠ 实际执行对象”后，才讨论由哪一层负责。此问题不应与“是否支持 async guard”绑定。
4. **保持现有语义。** 同步 guard 的既有消费者维持原有行为；异步 producer 的取消、异常和 token 清理复用现有收敛语义（`packages/core/tools/src/pipeline.ts:297`–`:303`、`packages/core/tools/src/index.ts:542`–`:549`）。
5. **回归用例。** 树根替换、exact-live-caller/root 不匹配继续 fail closed；这是现有检查的回归，不是新增请求。
6. 不把工具可见性/projection 当作执行授权；如该方向有独立价值，应另开范围。

### Fit with the current guide plugin

当前指导插件有三块相关逻辑：

- 同步 guard：只拒绝已经知道的指导目标；
- `send_message` / `interrupt_agent` 的 execute 包装：异步 `resolveName` 后拒绝指导目标；
- `list_agents` 的 execute 包装：过滤结果行。

从源码先例看，官方组合可以承担第二块：把异步解析放进 `tools/pre-execute`，按 `exec.token` 保存 verdict，同步 guard 读取；`send_message` / `interrupt_agent` 的逐定义包装可以在替换验证通过后删除。它不能替掉第三块：`list_agents` 是结果行过滤，不是准入拒绝，仍需 execute 包装或另一个投影入口。替换与删除尚未执行验证。

第二块的策略解析与工具体内部的 `resolveName` 仍是两次解析（`packages/subagent/tool-subagent-control/src/index.ts:80`），所以身份绑定问题对当前插件同样存在：如果第一次解析允许、第二次解析换成指导目标，服务层是否拒绝尚未证明。这是本文保留“身份绑定待证”的直接原因。

### Alternatives considered

- **官方组合（我们建议先采用）。** `tools/pre-execute` 异步 producer + `exec.token` verdict + 同步 guard。已有在树先例，能满足异步解析和单调拒绝；成本是插件自己维护 token 生命周期。本插件用它替换现有 execute 包装的结果仍待集成验证。
- **只加 async guard（不作为默认请求）。** 可以让插件少写 token 传递，但现有组合已经能实现同样语义；如果只是为了少接线，价值需要单独论证。若放宽 `ToolGuard` 返回 `Promise`，必须同时定义 await、非 Promise 兼容和未 await 时的显式失败；当前 `checkGuards` 会把 Promise 当 denial 对象（`packages/core/tools/src/index.ts:542`–`:549`）。
- **只用 `tools/execute` 事件包装。** 可以 await 并拒绝；按 Agent/scope 注册一次，不随工具定义变化重装。但它不能把解析身份交给工具体，仍不能解决身份绑定。
- **逐工具替换 `definition.execute`。** 可以承担异步检查和最终拒绝，但维护成本高，且不是事件监听器的必需形态；不作为优先方案。

### Validation plan

**环境边界：** 固定 commit `0.2.3-alpha.3` 在当前机器上没有可运行构建；唯一可运行的安装版 `0.2.2-rc.5` 不是同一源码基线。因此下表全部未执行，安装版结果也不能替代固定 commit 证据。

| 场景 | 需要证明的结果 | 状态 |
|---|---|---|
| 官方组合最小验证：异步 producer + token guard | 同一 execution 内 producer 结算后 guard 读到 verdict；拒绝发生在工具体之前；不依赖模型可见的 call id | 未执行（固定 commit 无可运行构建；源码先例：`fork-enforcement.ts:938`–`:960`、`:948`） |
| 拒绝时副作用为零 | 工具体与下游服务（`sendMessage` / `interrupt`）调用 0 次，结果只有 denial；guard 在 approval 之后求值，approval 提示不计入“副作用” | 未执行 |
| verdict 清理 | allow / deny / cancel / error 四类结局后 map 无残留；插件卸载时清空；producer 取消或抛错不写 verdict 时 guard fail closed | 未执行（源码：`pipeline.ts:425`–`:453`、`:463`–`:477`、`:497`–`:498`；先例 `:932`–`:936`、`:967`–`:971`） |
| producer 解析失败（名字不存在、取消） | 与现包装的错误文本、是否仍调用工具体一致，或记录差异 | 未执行 |
| 同步 guard / 无自定义 guard | 原有执行行为不变 | 未执行 |
| 异步解析成功并允许 | 解析完成后才开始执行 | 未执行 |
| 异步拒绝 | 执行副作用未发生，拒绝原因可观察 | 未执行 |
| 解析中取消或失败 | 按明确的取消和失败规则处理，无悬挂执行 | 未执行 |
| 单 token 从非树内名字变为树内名字 | 先证明完整工具调用路径能到达不同目标；若成员授权拒绝，则不构成漏洞 | 待验证假设，未执行 |
| 树根替换 / exact-live-caller 不匹配 | 现有 `rootOf` 检查继续 `UNAUTHORIZED`，不产生错误执行 | 回归用例，未执行 |
| 不同 Agent 的 scoped 工具 | 无跨 Agent 决策或缓存泄漏 | 未执行 |

本文依据固定 commit 的源码核对，尚未执行组合验证、插件替换或目标身份一致性测试。相关运行行为暂不作为已验证结论。

### 建议采纳的范围

建议在插件开发文档中增加一个最小示例，展示异步 `tools/pre-execute` 计算策略结果、按 `exec.token` 保存、由同步 `tools.guard` 作最终拒绝，并在 `tools/result` 和插件卸载时清理。

该建议复用现有扩展点，不要求修改 `ToolGuard` 或工具执行语义。文档示例同时说明 scope、取消、解析失败及缺少 verdict 时的处理方式，能帮助插件作者正确复用已有机制。

目标身份绑定暂作为后续研究项；在完成确定性验证前，本帖不提出相关新增 API 请求。希望将上述组合示例纳入文档完善计划。
