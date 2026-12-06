# D03：子代理创建准入扩展点

> 类型：Enhancement。对应原候选 #3。状态：已发布为 [#15013](https://github.com/deepseek-ai/deepseek-harness/discussions/15013)（2026-12-06），open，等待维护者回复。2026-12-06 已核对：当前实现的统计范围是 per-tree；0.2.1 私有 manager 版本曾是 profile-global，0.2.2 公共 API 迁移时发生语义漂移。已补本地准入探针（并发/双树/失败释放，非上游 Host），并核对两个公开 Release（`guide-v1.6.1` 旧版 / `guide-v1.7.0` 当前版；两者单元测试可复跑为 44 / 43 checks）；2026-12-06 又在隔离的安装版 0.2.2-rc.5 Host 上复跑当前版本，raw 第 5 个被 `startActivationWithAdmission` 拒绝（`enforcement=public-start-activation`）。固定 commit `0.2.3-alpha.3` 的 Host 数字仍未执行，不能当作上游结果。

## 内部填写区

- 建议分类：Ideas。D02 确定后重新判断本插件是否仍有该需求。
- 查重关键词：`subagent activation guard`、`admission policy`、`startActivation hook`、`subagent capacity`、`resident activation`。
- 既有材料：[候选分析 §3.3](../UPSTREAM-PRS.md)、[架构现状](../ARCHITECTURE.md)。
- 证据入口：[admission 实现](../../guide-admission/core.js)、[宿主探测](../../scripts/validation/host-probe.mjs)、[行为 fixture](../../scripts/validation/behavior-fixture.mjs)。
- 当前插件实际限制的是**驻留 activation**：`guide-admission` 用 `listDescendants` ∩ `agents` 计数，idle 指导仍计入；不是“正在生成回答的轮次数”。这个定义必须写进正文，否则“最多 4 个”会被误读成 per-turn 并发。
- Cordis 只允许提供服务的 fiber 覆盖整服务；方法属性赋值不在公共契约内。0.2.2-rc.5 的记录里方法包装时而生效、时而呈 advisory，且函数同一性探测存在假阴性，因此不把“修改被忽略”或“赋值可用”任一方当作本提案的上游事实。
- “第 5 个请求被拒绝”不足以区分“面板断言”与“服务方法包装”，也少覆盖冷恢复和外部 provider；固定 commit 上需分别验证面板 Host 路由、`startActivation` 直调、`prompt` 冷恢复、外部 provider 与真正并发。
- `maxGuides=4`、`reserve=2` 属于插件部署配置，不建议硬编码进上游；`reserve` 是“指导准入在 capacity-reserve 处停止”，不是永久保留两个空槽。
- 已知上游容量统计包含 starting、resident、stopping，不等于正在执行的轮次（`packages/subagent/subagent/src/activation.ts:15`–`:21`）。
- **统计范围（2026-12-06 核对，修改建议成立）**：当前实现的计数单位是**一棵 subagent 树**，不是 profile。`core.js:103`–`:128` 先 `rootOf(parent)` 再 `listDescendants(root.id)`；上游 `rootPools` 是 `WeakMap<Agent, ActivationPool>`（`manager.ts:150`、`:985`–`:992`），`capacityOf(caller)` 也只读 `rootOf(caller)` 的池（`manager.ts:977`–`:982`）。两个独立顶层会话是两个 root，各自拥有 4 个名额。因此正文和用户提示里的“每个 profile”要么改为“每棵 subagent 树”，要么明确要求跨树聚合；公开 API 没有直接的 root 枚举，理论上可用 `agents.list()`（`packages/core/agent/src/index.ts:599`）逐个 `rootOf` 去重，但那是全量扫描，跨树计数仍缺原子性，不能只靠 `rootOf(parent)` 实现。待统一的本地文本：`guide-admission/core.js:7`、`:50`、`:132`，`guide-admission/README.md:9`，`guide-panel/test/host-route.test.mjs:277`。另外 `inflight` 是进程级计数器（`core.js:44`、`:184`），`snapshot` 会把它加到任意一棵树的 `guides/used` 上，所以现状既不是纯 per-tree 也不是 profile-global；统一范围时要同时处理基准计数和 `inflight`。先决定产品语义，再决定改文案还是改实现。
- **为什么会有两种口径（2026-12-06 历史核对）**：这不是产品层的有意选择，而是 0.2.2 公共 API 迁移带来的语义漂移。`ba72997`（2026-12-02，迁到 0.2.2 公共 API）之前，`guide-admission` 钩的是私有 `manager.materialize`；旧 README 明确写 `M：按 profile 全局指导数`、`G：descriptor + 已接纳创建记录`，公式是 `S + 1 <= C - R`（每树原生槽）+ `G + 1 <= M`（profile 全局指导）。旧测试在 `maxGuides:1` 下先起 `t.a` 的指导（g1 尚未 publish），再起 `t.b` 的指导会被拒，并断言 `snapshot(t.b).globalGuides === 1`，即跨树共享上限（连在途创建也算全局）。旧的 `wrapper` 是同步函数，检查后立刻把 `record` 放进全局集合，所以并发创建在同一个事件循环 tick 内被串行化（复核：`git show ba72997^:guide-admission/README.md`、`git show ba72997^:guide-admission/test/core.test.mjs`；旧测试在临时 worktree 中复跑为 44 checks passed，见 [HISTORY.md](../../evidence/d03-scope-probe-20261206/HISTORY.md)）。
- **迁移后丢了什么**：公共 `startActivation` 只有异步 `count(parent)`，只能看 `rootOf(parent)` 的树，`maxGuides` 随之下沉为 per-tree；包装也变成 `async`，`listDescendants` 让出事件循环，`inflight` 又在决策之后自增。于是旧的“同步检查 + 全局 pending 记录”两个性质同时丢失；旧 README 还声称原生 coldResume 走同一个 `materialize` 边界，迁移后公共 `startActivation` 不再覆盖冷恢复。`globalScope: 'profile'`、`profile 上限` 提示和 `inflight` 都是旧语义的残留。结论：要恢复旧语义（profile-global）需要跨树聚合 + 原子 pending；要接受新语义（per-tree）则应把标签、提示和 `inflight` 一起改掉；不能只改一半。这是本插件迁移造成的收窄，不是上游行为变化。

两种实现的差异：

| 维度 | 0.2.1 私有 manager（旧版） | 0.2.2 公共 API（当前） |
|---|---|---|
| 钩子 | 同步 `manager.materialize` | 异步 `subagents.startActivation` |
| 指导计数 | 全局 `resident` + 已接纳创建记录（profile） | `rootOf(parent)` + `listDescendants`（per-tree） |
| 并发 | 同步检查 + 全局 pending 集合，同一 tick 内串行 | `await` 检查 + 事后 `inflight` 自增，可超额接受 |
| 冷恢复 | 同一个 `materialize` 边界（旧 README 声称） | 不经过 `startActivation`，插件的指导上限不覆盖 |
| 原生槽 | 每树 `pool`，同步 `reserve` | 每树 `ActivationPool`，同步 `reserve`（未变） |
| 标签 | `globalScope: 'profile'` 与计数一致 | `globalScope: 'profile'` / 提示词与计数不一致 |

- **两个可下载的参照版本（2026-12-06 核对，链接已 HEAD 检查 200）**：
  - 旧版（profile-global）：插件 Release [`guide-v1.6.1`](https://github.com/PreLuna/dsh-guide-mode/releases/tag/guide-v1.6.1)，对应 Host [`dsh-v0.2.1-rc.3`](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.1-rc.3)；`node guide-admission/test/core.test.mjs` → **44 checks passed**，含跨树拒绝断言。
  - 新版（per-tree，当前）：插件 Release [`guide-v1.7.0`](https://github.com/PreLuna/dsh-guide-mode/releases/tag/guide-v1.7.0)，对应 Host [`dsh-v0.2.2-rc.5`](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.2-rc.5)；`node guide-admission/test/core.test.mjs` → **43 checks passed**；两棵树/并发差异用 `evidence/d03-scope-probe-20261206/probe.mjs` 复跑。当前 HEAD（`7f06c9a`）的 `guide-admission/core.js` 与 `guide-v1.7.0` 相同。
  - 注意：本地 tag `pre-dsh-0.2.2-rc.5`、`dsh-0.2.2-rc.5-preview` **没有推到 GitHub**（`gh api repos/PreLuna/dsh-guide-mode/tags` 只列出 `guide-v1.x`）；公开链接用上面的 Release tag，迁移 commit 用 `ba72997` 的 blob/archive 链接。
- **跨版本测试可运行性（2026-12-06）**：两套测试不能互换跑，Host 也分属两个版本。

| 测试 | 旧版 `guide-v1.6.1`（DSH 0.2.1-rc.3） | 新版 `guide-v1.7.0`（DSH 0.2.2-rc.5） |
|---|---|---|
| 自带单元测试 | 44 checks | 43 checks |
| 同一 `maxGuides:1` 两棵树场景 | 可跑并通过：`t.b` 被拒 | **旧测试不能直接跑**（旧 `manager.materialize/rootPools` mock 已不存在）；等价探针中 `root-b` 被接受 |
| Host 级 | 未跑；旧 `index.js` 有 0.2.1-rc.3 / Cordis 4.0.5 源码哈希，不能装到 0.2.2-rc.5 上跑 | 已跑（安装版 0.2.2-rc.5）：面板/raw 第 5 个被拒 |
| 冷恢复超限 | 旧 README 声称覆盖；Host 未跑 | 不覆盖：`prompt`/`sendMessage` 不经过 `startActivation` |

- **本地行为探针（2026-12-06，非上游 Host）**：[probe.mjs](../../evidence/d03-scope-probe-20261206/probe.mjs)（结果 [result.json](../../evidence/d03-scope-probe-20261206/result.json)）在 mock service 上得到七组结果：① `maxGuides=4` 下 5 个并发指导启动全部被接受；② 同样的 5 次严格串行启动是 4 接受 + 第 5 次 `ACTIVATION_LIMIT_REACHED`，证明并发结果来自 read-then-decide，而不是策略配置错误；③ root-a 已有 4 个指导时，root-b 的新指导仍被接受，而 `state.globalScope` 仍声明为 `profile`；④ 两个独立 root 同时各起 3 个指导，6 个全部接受（per-tree 允许，profile-global 应只允许 4 个）；⑤ root-b 有一个在途启动时，root-a 的第 4 个指导被拒（root-a 实际只有 3 个），说明进程级 `inflight` 污染了单树计数；⑥ `maxGuides=1`、root-a 已有一个指导时，root-a 拒绝、root-b 接受——与旧版跨树测试同场景，旧版会拒绝 root-b；⑦ 注入启动失败后 `guides/used` 回到 0，下一次启动被接受。这些只证明本插件当前实现，不是上游运行时证据。
- **新版本 Host 复跑（2026-12-06，安装版 0.2.2-rc.5，隔离 profile）**：`scripts/validation/behavior-host.mjs` 已跑通；`fifth-guide-refused` 与新增的 `raw-fifth-after-cap` 都返回“指导对话并发已达 profile 上限”，后者的栈在 `startActivationWithAdmission`（`core.js:183`），`state-during.admission.enforcement = public-start-activation`。这更正了“0.2.2 一定是 advisory”的旧结论；`write: silently-ignored` 可能是函数同一性探测的假阴性。产物：`evidence/d03-behavior-host-20261206/behavior-result.json`（含公开的 `.guide/PROJECT.md`，也含本地路径/probe session id；可分享，但对外建议用 `admission-summary.json`）、`admission-summary.json`（最小摘要）。旧版 Host 未复跑。这条结果已回写到 `docs/LIMITS.md`、`docs/ARCHITECTURE.md`、`docs/UPSTREAM-PRS.md`、`docs/MIGRATION-CHECKLIST-0.2.2-rc.5.md`、`guide-admission/README.md`、`docs/VNEXT-DESIGN.md` 的 2026-12-06 更正。
- **值得补的三类上游证据（先钉死统计范围，再在固定 commit 跑）**：并发接受/拒绝（可控屏障下 5 个请求最多接受 4 个，第 5 个必须在启动副作用之前被拒）、冷恢复（`prompt`/`sendMessage` 恢复第 5 个驻留指导时是否检查）、失败释放（启动失败、取消、拆卸后无槽位泄漏，普通子代理不受影响）。范围未定之前，不把这三种结果写成上游 Host 结果；本插件本地 mock 的数字只能标注为“本地行为，非上游”，且不能替代固定 commit 的隔离 Host 测试。
- **对外最后一段的定位已改**：原 “Questions for maintainers” 把设计选择交回维护者，读起来像需求访谈；现改为 “Recommended direction and adoption scope”，先给我们的建议和默认选择，再请维护者指正，与 D01/D02 的“建议采纳”口径一致。
- **2026-12-06 受众校正（BODY 为准）**：正文明确写给 DSH 上游，不是指导插件维护者；插件的 per-tree/profile-global 写成“本插件迁移后的适配问题”，不要求上游替我们选；Alternatives 拆成“插件侧 workaround”和“宿主 API 侧 alternatives”；Validation 拆成“A 已执行（插件现状）”和“B 未执行（提案 API 验收，不是请维护者跑插件测试）”。

## 对外正文草案

> **发布以 [`evidence/d03-submission-20261206/BODY.md`](../../evidence/d03-submission-20261206/BODY.md) 为准；本节与 BODY 同步。** BODY 已按 DSH 上游受众重写：插件侧 workaround、应用语义、已执行/未执行测试分开，不再把 per-tree/profile-global 写成请上游决定的产品选择。

> 源码基线：`deepseek-harness` @ `841f76d3c51966375ebed9b25512ebce4ac02079`（`0.2.3-alpha.3`）。下列 `path:line` 均指该 commit。

### 标题

Enhancement request: a public admission policy extension point for resident subagent activations

中文备选：增强建议：子代理驻留 activation 的公共准入策略扩展点

> 发布时二选一：正文是中文，建议用中文标题；如果希望英文检索或维护者习惯英文，用上面的英文标题。不要同时把两行粘进标题框。

### Summary

建议为子代理的**驻留 activation** 增加一个公共的准入策略扩展点。宿主已经有每棵 subagent 树的 `maxActiveSubagents`、同步 `ActivationPool.reserve()` 和失败回滚；缺的是让可信插件在同一个同步临界段里，按自己的类别/部署策略追加拒绝或预留，而不是替换原生容量。

这是一个通用的宿主能力。指导插件只是当前的一个消费者：它需要按类别限制驻留指导、给普通任务留余量，并让冷恢复遵循同一规则。指导插件自己的“4 个指导”和“profile 还是每棵树”属于应用策略，不应硬编码进上游；本提案请求的是扩展点，不是某个具体配额。

当前插件通过给公共 `startActivation` 赋值来包装。它在 2026-12-06 的隔离 0.2.2-rc.5 Host 上确实覆盖了直接调用者，但赋值不是受支持的契约，检查是异步 read-then-decide，冷恢复也不经过它。我们请求的是受支持的注册点，而不是继续依赖方法赋值。

### Use case

**通用场景。** 一个插件通过 `subagents.startActivation` 创建 continuable 子代理，并且需要：

- 只对某一类 activation 计数（例如 `provider: guide-fork`），不影响普通任务；
- 给这一类设一个上限，并在父树接近原生容量时保留余量；
- 让同一规则覆盖面板、直接调用 `startActivation` 的其他插件，以及冷恢复；
- 在并发创建时不依赖“先读旧计数再决定”。

原生 `maxActiveSubagents` 是每棵树一个数值，不能表达“这一类最多 4 个、同时给普通任务留 2 个”；provider 内的检查只覆盖该 provider 的首次创建；生命周期事件不能否决启动。

**当前消费者（指导插件）。** 它需要按类别限制驻留指导，并在父树容量接近上限时保留 2 个名额。它的文档要求是 profile 级；在 0.2.2 上，它只能通过 `rootOf(parent)` + `listDescendants` 看到当前树，所以暂时按 per-tree 计数。这是**本插件迁移到公共 API 后的适配问题**，不是请上游替我们决定产品语义。我们不要求宿主内置 4 个指导的规则，也不要求宿主在 per-tree 和 profile-global 之间替我们选；我们只要求扩展点暴露 tree/root 与 process/profile 身份，让策略自己能做跨树聚合。

因此本提案限制的是“同时驻留/存活的 activation”，不是“同时生成回答的轮次”。idle 但仍驻留的子代理占名额；冷恢复回来后也应按同一规则重新参与计数。

这属于自定义策略覆盖面的增强请求，不把它描述为绕过了上游已经承诺的安全限制。宿主已有的 exact-live-parent 校验、能力校验和每树容量仍应生效。

### Current behavior and evidence

启动入口是公共的 `subagents.startActivation`：它解析 provider、校验精确 live parent 和 provider capabilities，然后分派到本地 continuable 或 external backend（`packages/subagent/subagent/src/index.ts:261`–`:301`）。

原生容量已经按 subagent tree 提供，并且是同步临界段：

- `maxActiveSubagents` 默认 8，`capacityOf` 可只读观测 occupied/limit（`packages/subagent/subagent/src/index.ts:189`–`:202`、`:313`–`:320`、`manager.ts:972`–`:982`）；
- 每棵树共享一个 `ActivationPool`，`reserve()` 检查 `slots.size >= capacity` 并在同一个临界段加入 slot（`packages/subagent/subagent/src/activation.ts:15`–`:40`）；
- slot 覆盖 starting、resident、stopping，直到 activation 拆卸后才释放（`packages/subagent/subagent/src/activation.ts:15`–`:21`、`manager.ts:1305`–`:1307`）；
- `materialize()` 在 `provider.start` / `agents.create` 之前同步预留，失败路径释放 slot（`packages/subagent/subagent/src/manager.ts:889`–`:905`）。

所以，原生容量能防住“并发读到旧计数而超额接受”，但它是整棵树的单一数值，不能表达按类别的上限/预留。

固定 commit 的 `packages/subagent/subagent/src` 中没有找到公共的 activation admission guard/middleware 注册点；这是源码检索的“未找到”，不是上游确认不存在。`registerProvider` 只注册 backend（`index.ts:593`–`:620`），provider 只参与首次创建或一次外部执行，不参与冷恢复。生命周期事件 `subagent/start` / `subagent/end` 是 emit-only，监听器异常被记录而不会否决启动（`index.ts:140`–`:171`、`lifecycle.ts:30`–`:62`）。`agent/created` 是 serial 事件，可以否决本地 Agent 创建，但发生在 Agent 进入 registry 之后，覆盖本地创建/冷恢复而不覆盖不产生本地 Agent 的外部执行；它不是子代理准入 API（`packages/core/agent/src/runtime-types.ts:278`–`:291`、`packages/core/agent/src/index.ts:448`–`:470`）。

冷恢复走 continuation/restore 路径：`prompt` / `sendMessage` → `deliverToMember` → `restoreTarget` → `materialize`（`manager.ts:1370`–`:1405`、`:1427`–`:1491`）。它会占原生容量，但不经过 `startActivation`，所以创建期 hook 不会自动覆盖冷恢复。

**现有 workaround（插件侧）。** 我们的插件给 `startActivation` 赋值一个包装。2026-12-06 在隔离的安装版 `0.2.2-rc.5` Host 上，面板第 5 个和绕过面板的 raw 第 5 个都被 `startActivationWithAdmission` 拒绝（`enforcement=public-start-activation`）。但这不是公共契约：写入行为在历史上曾呈 advisory，`write: silently-ignored` 的探针可能被访问器代理的读时包装误导；包装的检查是异步 read-then-decide，5 个并发启动在本地 mock 中可以 5/5 接受；冷恢复仍不经过它。这些是“为什么需要受支持扩展点”的证据，不是请求把方法赋值变成契约。

### Requested behavior

- 在受管理的 activation 准入流程中提供公共策略注册点；建议在 `materialize()` 入口、原生 `rootPool.reserve` 之前，这样创建、冷恢复和 external execution 共用一个同步临界段。
- 策略能看到：provider、childId、parent/ancestors、root/tree 身份、delivery、agentPreset，以及调用方显式提供的 policy key。
- 作用域显式：策略能看到 tree/root 和 process/profile 身份；宿主不决定应用类别。
- 原子预留/提交/回滚，或等价的同步决策；如果第一版不提供，必须明确要求调用方串行化。
- 与原生容量组合，而不是替换：策略只能追加拒绝，不能把原生拒绝改写成允许。
- 拒绝有稳定的结构化原因，并在不可回滚的启动副作用之前生效。
- 失败、取消、拆卸时释放策略自己的预留；策略加载/卸载、多策略组合顺序可解释。
- 冷恢复和 external execution 是否覆盖必须写清楚。

### Proposed design and defaults

候选接口是注册 activation policy / admission middleware，具体名称和签名未定。我们建议的默认选择如下；维护者若已有更合适的公共入口，按上游架构调整：

- **调用点：** `materialize()` 入口、`rootPool.reserve` 之前。创建、冷恢复和 external execution 都经过这里；在这里拒绝发生在任何启动副作用之前。
- **可见字段：** provider、childId、root/tree 身份、parent/ancestors、delivery、agentPreset，以及调用方显式提供的 policy key（例如指导插件用 `guide-fork`）。
- **作用域：** 由宿主显式声明；策略能看到 tree/root 与 process/profile 两种身份。应用层要 per-tree 还是 profile-global，由策略自己决定。
- **类别键：** 由调用方显式提供，provider 作为回退；不让策略猜 descriptor。
- **计数语义：** 驻留 activation（starting/resident/stopping，含 idle）；`reserve` 是“在 capacity-reserve 处停止”，不是永久锁两个空槽。
- **覆盖范围：** 第一版至少覆盖本地 continuable 的创建与冷恢复；external execution、`delivery: 'caller'`、maintenance 要明确写是否覆盖。maintenance 不占槽，建议排除。
- **组合与失败：** 单调 deny，策略只能追加拒绝，不能把原生拒绝改写成允许；策略抛错默认 fail-closed；策略自己的预留必须在失败、取消、拆卸时释放，原生 `materialize` / `finishDisposal` 的释放逻辑不重复实现。

应用层负责策略参数，宿主负责可复用的调用时机、启动所有权和失败处理。我们建议把按类别的预留语义纳入第一版，因为按类别容量本身就依赖它；如果维护者希望先做无状态版本，我们可按更小范围调整。

本提案不请求把服务方法赋值变成受支持的契约；是否需要该能力应另行讨论。

### Alternatives considered

**插件侧 workaround（为什么需要宿主扩展点）：**

- **只在自有 UI / 面板层检查。** 不覆盖绕过面板的直接调用者，也不覆盖冷恢复。
- **只在自有 provider 内检查。** provider 只参与首次创建/一次外部执行，不参与冷恢复；不能覆盖其他消费者。
- **给 `startActivation` 赋值包装（当前做法）。** 在测试 Host 上能覆盖直接调用者，但赋值不是公共契约；检查异步、read-then-decide；冷恢复不经过；历史上还有 advisory/函数同一性假阴性。
- **用 `agent/created` 否决。** 发生在 Agent 进入 registry 之后；覆盖本地创建/冷恢复，不覆盖 external；不是子代理准入 API。

**宿主 API 侧 alternatives（为什么是这个形状）：**

- **只用 `maxActiveSubagents`。** 每树单一数值，不能按类别保留容量；降到 4 会同时限制普通任务。
- **限制每轮执行。** 与“驻留 activation”语义不同；已驻留会话收到新消息也要检查，需要另一层策略。
- **不新增 API，provider 局部检查就够。** 如果维护者这样判断，我们愿意缩小或撤回；但这不覆盖冷恢复和其他消费者。
- **只暴露 provider，不暴露 root/tree 或 profile 身份。** 策略无法判断作用域，per-tree/profile 的选择会变成未定义。

### Validation plan

#### A. 已在当前插件上执行（现状证据，不是提案 API 的验收）

| 证据 | 结果 |
|---|---|
| 旧版 `guide-v1.6.1` 单元测试 | 44 checks passed；`maxGuides:1` 下 `t.a` 的创建在途时，`t.b` 的新指导被拒（profile-global） |
| 当前版 `guide-v1.7.0` 单元测试 | 43 checks passed；没有跨树用例 |
| 本地 mock 探针（附件） | 7 组：5 并发 5 接受；串行 4 接受 + 第 5 拒绝；双 root 独立计数；`inflight` 跨树污染；`maxGuides=1` 时 root-b 接受；失败启动后计数回 0 |
| 新版 Host（安装版 0.2.2-rc.5） | 面板第 5 个 + 绕过面板的 raw 第 5 个都被 `startActivationWithAdmission` 拒绝；`enforcement=public-start-activation` |
| 冷恢复 | `prompt` / `sendMessage` 路径成功；**没有**构造“4 个驻留 + 冷恢复第 5 个”的超限用例；源码显示指导上限不检查冷恢复 |
| 固定 commit `0.2.3-alpha.3` Host | 未执行 |
| 旧版 Host（0.2.1-rc.3） | 未执行 |

这些是插件侧现状，不是上游 API 测试；附件 `d03-evidence-20261206.zip` 有 probe、`HISTORY.md` 和 redacted `admission-summary.json`。

#### B. 提案被采纳后的验收设计（尚未执行；不是请维护者运行本插件测试）

| 场景 | 需要证明的结果 | 状态 |
|---|---|---|
| 面板 / 直接 `startActivation` | 对属于覆盖范围的请求执行同一策略 | 未执行 |
| 上限 4，同时发起 5 个请求 | 最多接受 4 个，不依赖旧计数 | 未执行 |
| 两个独立父树（顺序 / 同时） | 作用域显式；per-tree 或 profile-global 按策略选择 | 未执行 |
| 冷恢复 | 策略覆盖，或明确写出不覆盖 | 未执行 |
| 外部 provider | 明确策略是否执行 | 未执行 |
| 检查时取消、预留后启动失败 | 无槽位泄漏，无不完整记录 | 未执行 |
| 策略抛错、卸载、多策略冲突 | 按事先约定的失败/组合规则处理 | 未执行 |
| 普通子代理 / 未注册策略 | 现有启动行为不变 | 未执行 |

这些测试由我们或实现者在 API 落地后补；未执行前不写成通过。它们不是请求维护者替我们测试指导插件。

### Recommended direction and adoption scope

这一段是我们的建议，不是请上游替我们完成设计；如果维护者已有更合适的公共入口或不同意下列默认值，请直接指正，我们按上游选择调整。

1. **单一准入点放在 `materialize()` 之前。** 它已经是创建、冷恢复和 external execution 的共同路径；在这里调用策略，才能在 `rootPool.reserve` 之前拒绝，并让原生容量与策略组合而不是互相替换。
2. **作用域由扩展点暴露，应用语义由策略决定。** 宿主不需要替我们决定 per-tree 还是 profile-global；只要策略能看到 root/tree 与 process/profile 身份，指导插件会自己实现 profile 级聚合。如果第一版只支持 per-tree，我们会把它当作过渡并自行做跨树聚合——这是我们的适配决定，不是上游产品决定。
3. **策略需要原子预留/提交/回滚，或等价的同步决策。** 异步 read-then-decide 已被本插件本地探针证明会超额接受；只提供 `beforeStart` 回调不足以满足按类别容量。
4. **类别键由调用方提供，provider 作为回退。** 不让策略猜 descriptor。
5. **失败语义建议 fail-closed、单调 deny，并复用原生错误码。** 策略只能追加拒绝，不能把原生拒绝改成允许；失败、取消、拆卸时释放自己的预留。
6. **方向确认后，我们可以提供最小实现分支。** 第一版覆盖本地 continuable 的创建 + 冷恢复；external execution、多策略组合可以作为后续议题。接口命名和签名以上游架构为准。

如果维护者认为 provider 内部检查或通用 `agent/created` 否决已经足够，也请直接指出；我们会缩小或撤回请求，并把“冷恢复不经过 provider”这一覆盖缺口留作记录。

### Reference implementation (plugin-side context)

这些是**本插件的两个版本**，不是提案的宿主行为，也不要求宿主支持它们；它们只说明同一个消费者在 0.2.1 和 0.2.2 上的差异。详细探针、历史断言和运行命令在附件 `d03-evidence-20261206.zip`。

| 版本 | 插件 Release | 对应 Host | 单元结果 |
|---|---|---|---|
| 旧版（profile-global） | [`guide-v1.6.1`](https://github.com/PreLuna/dsh-guide-mode/releases/tag/guide-v1.6.1) | [`dsh-v0.2.1-rc.3`](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.1-rc.3) | 44 checks；跨树拒绝 |
| 当前版（per-tree） | [`guide-v1.7.0`](https://github.com/PreLuna/dsh-guide-mode/releases/tag/guide-v1.7.0) | [`dsh-v0.2.2-rc.5`](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.2-rc.5) | 43 checks；无跨树用例 |

复现材料：`d03-evidence-20261206.zip`（probe、result、HISTORY、admission-summary）。正文不把这两个版本写成上游实现，也不要求维护者在两者之间做选择。
