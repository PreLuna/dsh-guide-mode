# 约束对照：指导模式 vs 教练模式

> 历史对照：下文保留 2026-11-27 改造前的四工具差距，不是当前缺陷清单。本机现为 preset 1.4.7，已接入授权守卫、程序取证、预算、宿主投影、逐条验收及明确索引的跨会话回执；当前问题归并见 [统一汇总](ISSUE-REVIEW.md)，实际规则见 [契约](GUIDE-STATE.md)。没有照搬教练模式的 11 阶段状态机，自动检查也不证明业务语义完整性。

> 2026-11-27 · 只读对比，不改代码
>
> 对比对象：
> - 本仓库：`guide-preset/`（4 工具 + 状态块）、`guide-engine/core/`（纯核心）、`guide-admission/`、`guide-shield/`
> - 教练模式：`D:/files/Project/DSH教练模式/DSH-Coach-mode/coach-mode-bundle/`（下文简称 `coach/`）
>
> 结论以代码为准，不以 README 的自我描述为准；两处不一致时在文中标出。

## 0. 结论

**指导模式管住了「记录写得对不对」，没管住「模型做得对不对」；教练模式反过来——记录很少，但每个动作都要过闸。**

具体说：

- 指导模式的 4 个工具在**校验数据**：schema、枚举、不变量、版本合并、授权字段。
- 教练模式的 9 个工具在**推进状态**：状态机、前置条件、工具守卫、每轮状态块。
- 「动作」这一层（写文件、跑命令、加载技能、宣布完成）在指导模式里**没有拦截点**，只有提示词。

所以差别不是「谁更强」，而是**约束对象不同**：指导模式约束数据，教练模式约束行为。缺的正是后半部分。

## 1. 两种约束的对象不同

| | 指导模式 | 教练模式 |
|---|---|---|
| 被约束的东西 | 项目记录（`.guide/PROJECT.md`） | 模型的动作序列 |
| 失败表现 | 记录写不进去 / 校验报错 | 工具被拒 / 阶段不前进 |
| 强制手段 | 数据校验 + 合并 + 审批门 | 状态机 + 前置条件 + 守卫 |
| 谁产生证据 | 模型自己写 | 插件自己读/跑/截 |
| 能否跳过流程 | 能（没有顺序） | 不能（非法转移直接失败） |

一句话：指导模式的强制是「**你写错了我拒绝保存**」；教练模式的强制是「**你想做这件事，先过这道闸**」。前者能保证文件里的东西自洽，后者才能保证模型真的按流程走了。

## 2. 逐层对照

| 约束层 | 教练模式 | 指导模式 | 差距 |
|---|---|---|---|
| 模式编排 | 窄：9 工具 + fs/web/pwsh，无子代理、无技能、无计划模式 | 宽：20+ 插件，含 subagent、workflow、plan-mode、goal、schedule、jobs、skill | 指导可绕行的路径多；这些能力没有配边界 |
| 人设提示词 | 约 200 行：四条铁律、六段固定格式、支撑等级 | 约 60 行：八步流程、表达规则 | 都靠提示词；指导没有强制输出结构 |
| 工具面 | 每步一个专用工具，参数被枚举钉死 | 4 个工具，`guide_update` 是 11 个 action 的万能写口（[tools/guide-update.js](../guide-preset/tools/guide-update.js)） | 指导写入口宽，绕过方式多 |
| 状态机 | 11 个阶段 + 全部合法转移（`coach/core/machine.js`），非法转移直接失败 | 无阶段，只有工作项状态（todo/doing/done/verified/blocked/deferred） | **没有顺序**：todo 可以一步到 verified |
| 前置条件 | verify 前必须有 `coach_check`；advance 前必须「通过/跳过」；stepKey 必须是当前步（`coach/core/verify.js`） | 文件缺失/过期/覆盖落后的拒绝；done 需证据；verified 需 passed；扩范围需批准（[core/merge.js](../guide-engine/core/merge.js)） | 指导的前置条件都在**写记录**，不在**做动作之前** |
| 证据来源 | 插件亲自读文件、跑命令、截屏，记 hash；最新一次 check 必须 ok 才能判通过 | 模型 `add_evidence` 写个 ref 即可，hash 可选；verify 只校验引用对得上 | **证据是自述的，可以编** |
| 工具守卫 | `ctx.tools.guard()` 确定性拒绝 write/edit/apply_patch（`coach/guard.js`） | **没有**（全仓无 `tools.guard`；[index.js](../guide-preset/index.js) 只 `register`） | 差得最大的一层 |
| 每轮状态块 | 从会话日志投影，含阶段、失败次数、强制出口（`coach/projection.js`） | WeakMap 缓存，只来自上次工具调用；只有 next + 规则（[state-block.js](../guide-preset/state-block.js)） | 指导的块里没有「模型自己算不出来的量」 |
| 预算/防循环 | 失败 3 次 → 强制出口；检索 3 次/步；块 4000 字 | 只有块 4000 字 | **没有失败计数**，可以无限「还是不行」 |
| 技能权限 | 无技能体系 | 分档 auto/consent/user（[core/skill-policy.js](../guide-engine/core/skill-policy.js)） | 只是建议，没有执行点 |
| 宿主层 | 沙箱、审批 | 沙箱、审批 + admission（容量）+ shield（结算）+ 投影控制 | 这一层指导更强 |

## 3. 六个执行点缺口

### 3.1 授权记录没接到工具上

**现状**：`authorization.scope` 只被 `skill-policy` 用来算技能能不能执行（[skill-policy.js:68](../guide-engine/core/skill-policy.js)）。`write` / `pwsh` 真被调用时没人看它（[index.js:38](../guide-preset/index.js) 只注册，没有守卫）。

**后果**：记录里写 `scope: "read"`，模型照样能写文件；「未授权」只是纸面。

**最小实现**：一个 `ctx.tools.guard()`，按当前工作项的 authorization 拒绝：

- `write` / `edit`：无授权或 `scope=read` 时拒绝；
- `pwsh` / `bash`：`scope≠execute` 时拒绝。

**一个必须先定的设计问题**：guard 是同步的，而项目状态在文件里（异步读）。所以守卫只能读内存缓存（`state-block.js` 的 WeakMap），不能读文件。可选口径：

- A（fail-closed）：缓存里没有当前工作项 → 拒绝，提示先 `guide_brief`；
- B（fail-open）：缓存没有 → 放行。这样守卫只在「已读简报」的会话里生效。

教练模式的选择是 A，并写明「按名字守卫天然 fail-open」。建议先按 A 实现，再决定 `pwsh` 要不要用同样口径（教练模式明确不守卫 shell，理由是命令副作用难以可靠判定）。

### 3.2 证据由模型自述，而非插件产出

**现状**：`add_evidence` 接受任意 `ref`，`hash` 是可选的（[guide-update.js:106](../guide-preset/tools/guide-update.js)）；`verify` 只检查 `evidenceRefs` 属于本工作项（[merge.js:103-107](../guide-engine/core/merge.js)）。

**后果**：没读过也能「有证据」；没写 hash 的证据连 `refresh` 的过期检测都失效。

**最小实现**：新增 `guide_check`（只读）：

- `kind: read_file` → 插件读文件，记 `sha256`；
- `kind: command` → 插件跑白名单命令，记 stdout 摘要；
- `kind: hash` → 重算已有文件证据的 hash。

然后收紧 `verify(passed)`：只认**带 hash 且 hash 能对上**的证据。这一步做完，指导模式就有了和 `coach_check` 等价的取证能力。

### 3.3 没有失败计数和强制出口

**现状**：全仓没有 `failure` / `attempt` / `threshold`（`guide-engine/core` 无匹配）。`guide_next` 有 needsConditions / paused / conclude，但不计数。

**后果**：用户连着说「还是不行」，流程可以无限打转——这正是教练模式 `failureThreshold: 3` 要解决的问题。

**最小实现**：工作项加 `attempts`（或全局 `stallCount`），连续 `verify(failed)` / 零信息反馈到阈值 → 状态块出现【强制出口】（跳过 / 暂缓 / 换目标）。注意：加字段要动 `schema: 1` 的校验和旧文件兼容。

### 3.4 没有阶段（顺序）

**现状**：只有 status。`set_status(verified)` 只要先补证据和 verification 就能一步到位（[state.js:154-160](../guide-engine/core/state.js)）。

**最小实现**（不必上 11 阶段状态机）：

- 轻量版：要求 `done` 之前必须有一条**本会话**的 `record_observation`；
- 中量版：给工作项加 `phase`（planned → executing → done → verified），非法转移直接抛错。

指导模式是全流程陪同，领域比「教一个工具」宽，不建议照搬教练的 11 阶段。

### 3.5 技能权限没有执行点

**现状**：`classifySkill` 是纯函数，`guide_prepare` 只是把结论讲给模型听；`tool-skill` 照常挂在 preset 里（[cordis.patch.yml:102](../guide-preset/cordis.patch.yml)）。

**待核实**：宿主的 `skill` 工具是否按 `modelInvocable` 过滤。若过滤，`user` 档有宿主兜底；`consent` 档（同时 model + user 可调用）一定没有。

**最小实现**：在 `skill` 工具的 `execute` 前判断名字是否在 `USER_SKILLS` / `CONSENT_SKILLS`，命中且没有同意记录则拒绝。`classifySkill` 本身是纯函数，守卫可以同步调用，不需要 IO。

### 3.6 状态块不显示「插件算出来的量」

**现状**：块里是 next + 依据 + 一段规则文本（[state-block.js:12-38](../guide-preset/state-block.js)），没有失败次数、用量、步序。

**后果**：模型缺少「我该收手了」的可见信号；教练的【强制出口】【用量】就是干这个的。

**最小实现**：与 3.3 一起做，块里加一行【本项失败 N 次】/【用量】。注意 `maxStateBlockChars` 是 4000，加行要算预算。

## 4. 指导模式更强的地方

不要因为上面六条就整体否定，这几层是教练模式没有的：

- **数据校验**：schema + 枚举 + 必填（[state.js](../guide-engine/core/state.js)），比教练的内存折叠状态严；教练的状态用户看不见，指导的记录用户可读可改。
- **不变量**：done 需证据；verified 需 passed；passed 需 `evidenceRefs` 匹配；用户确认为通过需 confirmation 证据。
- **并发**：版本号 + 三向合并 + `conflicts[]` / `needs-review`（[store.js:126-133](../guide-preset/store.js)）。教练是单写者，没有这一层。
- **同意门**：扩范围 / 新增工作项必须 `userApproved`，否则 `GUIDE_USER_APPROVAL_REQUIRED`（[merge.js:246-253](../guide-engine/core/merge.js)）。教练没有对应物。
- **新鲜度**：文件 hash + `observedThrough`，区分「保存时间」和「事实覆盖」（[freshness.js](../guide-engine/core/freshness.js)）。教练连证据 hash 都没有。
- **宿主层**：admission 容量、shield 结算、投影拦截——教练完全没有。
- **架构约束与测试**：`core/` 纯函数副本 + `sync-guide-engine --check` 防漂移；core 74 个用例、guide-preset 19 个（adapter 17 + acceptance 2）。

## 5. 优先级与成本

| 优先级 | 事项 | 改动面 | 成本 | 验收 |
|---|---|---|---|---|
| P0-1 | guard 接 authorization | 新增 `guard.js`，`index.js` 挂载 | 小（约 60–100 行 + 测试） | 在指导会话里 `write .guide/PROJECT.md` 被拒，理由说明未授权 |
| P0-2 | 证据必须插件产出 | 新增 `guide_check`；`merge.js` 收紧 verify | 中 | `add_evidence` 写假 ref 后 `verify(passed)` 被拒；`guide_check` 之后才通过 |
| P0-3 | attempts + 强制出口 | `state.js` 字段 + `state-block.js` 渲染 | 小–中 | 连续 3 次 failed 后状态块出现【强制出口】 |
| P1-4 | 技能权限执行点 | guard 一个分支 | 小 | `/to-spec` 等 user 档技能不能被模型直接加载 |
| P1-5 | 轻量顺序 | `merge.js` 或 `state.js` | 中 | `done` 前没有本会话 observation 时被拒 |
| P2-6 | 状态块改投影 | `state-block.js` + 读会话日志 | 中 | 重启后状态块仍与实际一致，不依赖缓存 |
| P2-7 | 截图取证 | 新工具 + 平台后端 | 大 | 仅在需要「看用户屏幕」时立项 |

P0 三件事做完，指导模式在「动作层」就与教练模式同构了；剩下的差距是领域差异，不是缺陷。

## 6. 怎么证伪（建议实测）

以下三条都可直接在指导会话里验证，用来确认本文判断：

1. **写守卫**：让模型用 `write` 改 `.guide/PROJECT.md`。按现在的代码，不会被拒。
2. **假证据**：`add_evidence {kind:"file", ref:"不存在的路径"}` → `verify {result:"passed", evidenceRefs:["不存在的路径"]}` → `set_status {status:"verified"}`。按 [merge.js](../guide-engine/core/merge.js) 的校验链，这三步会依次通过（未实测，需真机确认）。
3. **无限重试**：连续 3 次以上「还是不行」，状态块不会出现任何强制出口。

跑完把结果记入 `evidence/`，再决定 P0 的顺序。

## 7. 术语

| 中文 | 英文 | 本文对应 |
|---|---|---|
| 软约束 / 硬约束 | soft / hard constraint | 人设 vs guard |
| 工具守卫 / 拦截器 | tool guard / interceptor | `ctx.tools.guard()` |
| 前置条件 / 不变量 | precondition / invariant | verify 前必须 check；done 需证据 |
| 有限状态机 | finite state machine | 教练的 11 个阶段 |
| 事件溯源 / 投影 | event sourcing / projection | 教练从会话日志折叠状态 |
| 上下文装配 | context assembly | `systemPrompt.context()` |
| 纵深防御 | defense in depth | 本文第 2 节的多层 |

## 附：读过的主要文件

- 指导模式：[index.js](../guide-preset/index.js)、[state-block.js](../guide-preset/state-block.js)、[store.js](../guide-preset/store.js)、[config.js](../guide-preset/config.js)、[cordis.patch.yml](../guide-preset/cordis.patch.yml)、[tools/guide-*.js](../guide-preset/tools/)、[engine/state.js](../guide-engine/core/state.js)、[engine/merge.js](../guide-engine/core/merge.js)、[engine/skill-policy.js](../guide-engine/core/skill-policy.js)、[guide-shield/shield.js](../guide-shield/shield.js)、[guide-admission/README.md](../guide-admission/README.md)、[docs/LIMITS.md](LIMITS.md)
- 教练模式：`coach/guard.js`、`coach/inject.js`、`coach/projection.js`、`coach/config.js`、`coach/index.js`、`coach/core/machine.js`、`coach/core/verify.js`、`coach/cordis.patch.yml`、`coach/README.md`
