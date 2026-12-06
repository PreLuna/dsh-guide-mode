# D02：陪伴会话的推荐架构

> 类型：Feature / architecture。合并讨论原候选 #4 与 #2。状态：已发布为 [#14990](https://github.com/deepseek-ai/deepseek-harness/discussions/14990)（2026-12-05），open，等待维护者回复；side fork 的 catalog、等待、通知、关闭/恢复已做固定 commit 源码核对。安装版 `0.2.2-rc.5` 无 `origin:'side'`，本轮用 ordinary fork 代理跑隔离 Host 探针；`0.2.3-alpha.3` 尚未构建/测试，side origin 运行时仍待该版本或更新构建。

## 内部填写区

- 建议分类：Ideas。先确认使用场景与方向，不同时开 fork 和 internal 两个竞争提案。
- 查重关键词：`session fork agentPreset`、`companion session`、`internal subagent`、`side conversation`。
- 既有材料：[候选分析 §3.2、§3.4](../UPSTREAM-PRS.md)、[旧 internal 草案](../UPSTREAM-ISSUE-subagent-internal-2026-12-03.md)、[迁移记录](../MIGRATION-0.2.2-rc.5.md)。旧草案的 issue 提交流程不再沿用。
- 本地证据入口：[goal 门面](../../guide-goal-adapter/core.js)、[结算防护](../../guide-shield/index.js)、[行为宿主脚本](../../scripts/validation/behavior-host.mjs)；提交套件与探针结果见 `evidence/d02-submission-20261205/`、`evidence/d02-probe-20261205/`、`scripts/validation/side-fork-probe.mjs`。
- 迁移记录关于 `0.2.3-alpha.3` fork 参数的判断属于既有记录；本轮已核对固定 commit 的 `fork` 签名、side 创建路径、preset 锁定与恢复锚点，以及 side 与 `subagentCatalog`、`waitForTreeWork`、结算和关闭/恢复路径的关系；正式发布前仍应重读当时上游。
- `agentPreset` 投影从 header 初始化，再按日志中的 `agent-preset/selected` 前进（`packages/preset/agent-preset-registry/src/session.ts:37`–`:43`）；因此“只改创建 header”在继承前缀带旧选择时可能失效，但也不能反过来写成“恢复完全不读 header”。
- **side fork 源码核对（固定 commit；side origin 未运行）**：
  - catalog：`subagent/catalog` 只由 `SubagentManager.materialize` 在发布时追加（`manager.ts:436`、`catalog.ts:149`–`:163`）；side 走 `ctx.agents.create`（`commands.ts:298`–`:314`），不在 `resident` 中；客户端只从 `origin: 'subagent'` 或 `subagentCatalog` 派生 subagent 地址（`packages/api/session-controller/src/client/sessions/manager.ts:160`–`:180`）。
  - 等待与结算：`waitForTreeWork` 只 join `resident` 中同 root 的 activation（`manager.ts:273`–`:305`）；结算只由 activation 的 teardown 发出（`manager.ts:1324`–`:1344`）。
  - 关闭/恢复：页签是窗口本地 UI 状态；Session 保留、左侧栏不列出、重载后保存的页签重开、关闭后无返回入口（`packages/experimental/client-ui-sidechat/README.md:38`、`:78`–`:80`）；页签释放不取消 Host Agent（`packages/experimental/client-ui-sidechat/src/client/resource.ts:48`–`:50`）。
  - 归档与释放：归档准入对 ordinary fork 独立（`packages/subagent/subagent/README.md:164`；`archived-session-gate.ts:53` 只沿 `origin: 'subagent'`）；`drainDescendants` 只处理 managed activation（`manager.ts:311`–`:319`）。
  - 以上 side origin 行为均为源码预期；本轮只跑了 ordinary fork 代理，不能写成 side origin 已测。
- 安装版 `0.2.2-rc.5` 的 `SessionForkRequest` 没有 `origin` 字段（从 `app.asar` 抽取的 contract），也没有 sidechat；直接传 `origin:'side'` 会被静默忽略。side origin 的运行时验证需要固定 commit 的构建；本轮 ordinary fork 代理已跑（catalog/wait/settlement/冷恢复）。
- 用无插件绕过层的基线做对照。2.5 秒未返回只能作为既有观察，补可控运行屏障，区分正常等待与意外阻塞。
- `internal` 仍是候选；`origin: 'side'` 已有实验实现，但“side fork + `agentPreset`”组合未获认可。不预定 catalog 版本、不承诺新增字段即完成兼容。

## 对外正文草案

> 源码基线：`deepseek-harness` @ `841f76d3c51966375ebed9b25512ebce4ac02079`（`0.2.3-alpha.3`）。下列 `path:line` 均指该 commit；行为结论未做本轮 GUI/运行时复跑的地方已单独标注。

### 标题

Feature proposal: a supported companion conversation with inherited history and an independent preset

### Summary

希望插件能够创建一条继承已有已完成对话历史、使用独立 preset、供用户持续追问的陪伴会话，并且无需让主会话把它当作待完成的委派任务。我们建议先评估扩展已有的 ordinary side-conversation fork；如果上游更倾向 continuable 子代理的任务参与语义，或有更合适的公共入口，请指正。

### Use case and required outcomes

我们维护一个非官方指导插件。用户在主会话处理任务，同时在旁边持续向指导会话提问。指导会话需要项目上下文和自己的 persona、工具配置，但它的一次回答不代表主任务的一项委派工作。

需要的可观察结果是：

- 继承到明确的已完成轮次；运行时不恢复旧 turn、不重放旧 inbox 工作。模型是否重新遵循历史任务属于 prompt/模型层行为，需单独验收；
- 独立 preset 从子会话的第一个新轮次开始生效，冷恢复/宿主重启后仍是同一 preset；
- 用户可以持续交互和停止，不要求主任务等待，也不默认向主模型发送任务结算通知；
- 关闭 UI 页签、归档会话、主 Agent 释放、宿主重启分别有明确含义。

这里不把“独立会话”和“跟随父树释放”同时作为未经讨论的要求。

### Current approach and evidence

在 `0.2.2-rc.5` 的集成中，我们使用本地 continuable 子代理并指定独立 preset。这个组合在当时的集成记录里会进入父会话的任务 catalog、参与树工作等待，并在结束时走结算通知路径，因此插件侧维护了等待过滤和结算防护适配（**既有记录，0.2.2-rc.5；本轮未在 0.2.3-alpha.3 复跑**）。

固定 commit 的源码能解释这三类语义来自哪里：continuable 子代理会把 `agentPreset` 写入子会话（`packages/subagent/subagent/src/manager.ts:411`、`:418`），父会话的 catalog 记录 continuable 子项（`packages/subagent/subagent/src/manager.ts:436`、`catalog.ts:149`–`:163`），树工作会等待子代理及其结果（`packages/subagent/subagent/src/manager.ts:273`），子代理收尾时向直接父会话投递结算消息（`packages/subagent/subagent/src/manager.ts:1308`、`:1324`）。这些行为本身可能符合子代理设计；我们的请求是为陪伴会话提供合适的公共组合方式，而不是认定子代理的任务语义有 bug。

我们还没有在固定 commit 上做最小创建复现，也没有测出“不加载适配层时”catalog/等待/通知的完整可观察结果，也没有可重复的冷恢复步骤。这些是待补证据，不是已完成测试。

### Option A: ordinary side-conversation fork with preset selection

上游已经有一条接近目标形态的路径：实验性客户端插件把 `/side` 实现为 ordinary Session fork，子会话记录 `origin: 'side'`，在右侧栏打开；关闭页签只关闭该窗口的页签，Session 和历史仍保存，保存的页签在重载后重开（`packages/experimental/client-ui-sidechat/README.md:12`、`:36`、`:38`）。Host 侧 `sessions.fork` 接受 `origin: 'side'`，在省略 `atSeq` 时选择最新已完成轮次，并把 `parentSession`/`origin` 写入子会话（`packages/api/session-controller/src/commands.ts:231`、`:240`、`:269`、`:272`、`:307`；`:269` 拒绝以子代理会话作为 side 源）。默认 profile 不安装这个实验插件（同上 README `:12`），所以它目前是候选基础，不是已承诺的稳定入口。

它的缺口是 preset：公开的 `fork` 参数没有 `agentPreset`（`packages/api/session-controller/src/client/contract/sessions.ts:155`–`:164`），Host 从源会话读取并复制 preset（`packages/api/session-controller/src/commands.ts:295`、`:308`–`:310`）。而 `/side` 插件省略 `atSeq`，由 Host 选择最新已完成轮次（`packages/api/session-controller/src/commands.ts:272`），子会话因此已经有过轮次。

一种方向是只给 side fork 增加可选的 `agentPreset`：

- 省略时保持现在的“继承源 preset”；
- 指定时在子 Agent 发布前完成 preset 解析/挂载，失败则不创建半成品 side 会话；
- 新 preset 从子会话的**第一个新轮次**开始生效，不是“首轮之后”或等到第二轮；
- 继承来的旧事件仍作为历史保留（fork 在 `packages/api/session-controller/src/commands.ts:282` 构造 seed）。这里要保证的是一致性：新 preset 从第一个新轮次起参与实际 composition，`agentPreset` 投影在冷恢复时给出同一个值，fork 的创建记录与二者不矛盾。当前投影从创建 header 初始化，再按日志里的 `agent-preset/selected` 前进（`packages/preset/agent-preset-registry/src/session.ts:37`–`:43`）；fork 的 seed 会带上源会话的选择事件，所以只改创建 header 可能被继承前缀中的旧选择覆盖；
- 一种候选实现是在继承前缀之后写一条子会话本地的 `agent-preset/selected`，与子代理 fresh creation 和空白会话复用时的现行做法一致（`packages/subagent/subagent/src/manager.ts:1020`–`:1029`、`packages/api/session-controller/src/agent.ts:405`–`:414`）；具体记录方式由维护者选择；
- 继承历史中的旧选择仍作为历史保留；但恢复后的有效 preset 必须是本次 fork 指定的那个，只有省略新 preset 时才沿用源会话当前 preset；
- 冷恢复/宿主重启后，普通会话经 `presetForObservation` 从投影恢复 composition（`packages/api/session-controller/src/agent.ts:300`–`:310`、`:484`–`:488`）；
- side 继续是普通会话；按固定 commit 的创建路径，预期不进入 subagent catalog/tree-wait/settlement 路径，运行时可观察结果待验证。

不能靠 fork 后调用 `agentPresets.select` 来补这个语义：它在继承轮次之后会以 `agent-preset/locked` 拒绝（`packages/preset/agent-preset-registry/src/index.ts:368`–`:381`）。因此新 preset 需要在 fork 创建时完成 composition 和持久化，而不是创建后再切；具体记录的载体由上游决定。

现有 side fork 的 catalog、树等待、结算、关闭/恢复和归档行为，固定 commit 的源码预期见 Validation plan 第一组；按创建路径，它应沿用普通会话语义，但运行时可观察结果尚未验证。我们还没有验证“旧工具调用在新 preset 下如何显示/是否可重放”；如果上游已有约定，请指正。

本提案保持一个 Discussion，不拆成两个议题：第一版的最小必需项是公共 `fork` 参数 + preset 持久化；实验性 `/side` 的官方产品定位是同一帖内的可选项，不要求第一版同时把它提升为官方稳定 UI。

### Option B: explicit task participation for continuable subagents

另一方向是保留子代理生命周期与恢复能力，为任务展示、树等待和结算通知提供明确的参与策略。`internal` 是一种候选表达，不预设必须用单一布尔值绑定全部行为。

continuable 子代理已经支持独立 `agentPreset`（`packages/subagent/subagent/src/manager.ts:418`、`:1023`–`:1029`），也有自己的恢复路径（`packages/subagent/subagent/src/manager.ts:1463`–`:1477`）。需要讨论的是参与语义，而不是 preset 能力：

- 是否仍计入容量；
- UI 隐藏是否可发现，隐藏条目不自动代表模型不可见或控制权限改变；
- 普通任务后代是否继续等待；
- 通知默认值能否被显式覆盖，还是必须由创建者选择；
- 旧 catalog 如何读取，provider 是否需要声明能力；
- 关闭/归档/冷恢复是否仍按子代理树处理。

### Trade-offs and scope

| 需要确认的事项 | Option A：side fork + preset | Option B：子代理显式参与策略 |
|---|---|---|
| 会话身份 | 普通会话，`origin: 'side'`，保留来源关系供导航 | 子代理，保留树成员身份 |
| 历史继承 | 已有 side fork 从最新已完成轮次继承 | 取决于 activation 的 seed/恢复路径 |
| 任务等待与结算 | 期望沿用普通会话语义，需运行验证 | 需要显式定义 catalog、等待、通知 |
| 独立 preset | 当前只能继承；需新增 fork 参数 | 已支持独立 preset，需保持恢复一致 |
| 释放和重启 | 依普通会话生命周期设计 | 依树生命周期设计，并处理例外 |
| 变更范围 | fork 参数、preset 记录/投影/恢复 | catalog、等待、通知、UI、容量 |
| 现状可用性 | 实验插件，默认 profile 不安装 | continuable 子代理是现有公共路径（受 provider 能力约束） |

当前建议是先评估 A；如果陪伴会话确实需要子代理能力，再评估 B。我们按这个方向整理实现草图供参考，不要求两个方案同时落地。工具执行策略和通用子代理准入另行讨论。

### Validation plan

验证分两组：第一组不需要维护者先批准，可先做；第二组要等方向确定并实现新的 fork 参数后才能做。

**现在就能验证（现有 side fork，不依赖新 API；需 `0.2.3-alpha.3` 构建）：**

| 场景 | 需要证明的结果 | 固定 commit 的源码预期（未运行） | 状态 |
|---|---|---|---|
| 从最新已完成轮次创建 side fork | 只复制已完成前缀；运行时不恢复旧 turn、不重放旧 inbox 工作 | `latestCompletedPrefixBoundary` 取最后一个 `turn/end` 后的独立事件（`commands.ts:71`–`:85`）；`buildForkSeed` 只复制该前缀（`commands.ts:282`） | 未执行 |
| 继承历史的模型行为 | 模型是否重新遵循历史任务，是 prompt/模型层行为；与“运行时不恢复旧执行”分开验收 | 源码不回答，需要模型行为验收 | 未执行 |
| 现有 side fork 是否进入 subagent catalog | 创建后父会话 catalog 是否出现该 child | 否：`subagent/catalog` 只由 `manager.ts:436` 追加，side 走 `agents.create` | 未执行 |
| 现有 side fork 是否参与 `waitForTreeWork` | 普通任务是否等待该 side child | 否：只 join `resident` activation（`manager.ts:273`–`:305`） | 未执行 |
| 现有 side fork 是否产生结算通知 | 完成/取消时父会话是否收到 subagent settlement | 否：`notifySettlement` 只处理 activation（`manager.ts:1324`–`:1344`） | 未执行 |
| 现有 side fork 的 preset 与冷恢复 | 省略新 preset 时沿用源会话当前 preset，冷恢复读到同一值 | 是：fork header 复制源会话有效 preset（`commands.ts:295`、`:308`–`:310`），投影从 header 初始化（`session.ts:37`–`:43`） | 未执行 |
| 关闭页签、重开、归档、主 Agent 释放 | 现有生命周期行为有明确且可重复的观察 | 页签窗口本地（`client-ui-sidechat/README.md:38`、`:78`–`:80`）；关闭保留 Session；左侧栏不列出；重载重开；ordinary fork 归档独立（`packages/subagent/subagent/README.md:164`）；释放引用不取消 Agent（`client-ui-sidechat/src/client/resource.ts:48`–`:50`） | 未执行 |

上表的源码预期来自固定 commit 的创建与投影路径，不是运行结果；第 1 行的 side origin 版本还需要运行验证“只复制前缀、旧 turn 不重放”（ordinary fork 代理已显示 inherited prefix 长度 18 不变）。

2026-12-05 补充：安装版 `0.2.2-rc.5` 的 `SessionForkRequest` 没有 `origin` 字段，直接传 `origin:'side'` 会被静默忽略（child header `origin = null`），所以该版本不能直接跑 side origin。本轮用 ordinary fork 代理跑了隔离 Host 探针：父 `subagentCatalog` 0 条、`listDescendants` 0 条、child running 时 `waitForTreeWork(parent)` 1 ms 返回、无 `subagent-settled`、child 继承 parent preset、第二 Host 冷恢复通过（inherited prefix 长度不变）。这些是 ordinary fork 的结果，不是 `origin:'side'` 的直接运行证据；side origin 的运行仍待 `0.2.3-alpha.3` 构建。

**方向确定、实现后再验证：**

| 场景 | 需要证明的结果 | 状态 |
|---|---|---|
| side fork 指定独立 preset | 新 preset 从第一个新轮次生效；省略时仍继承源 preset | 未执行 |
| 源 A → 空白期切 B → 完成一轮 → fork 指定 C | 子会话新轮次与冷恢复都保持 C；旧 B 选择只作为历史 | 未执行 |
| 继承历史中的旧 preset 选择 | 旧 `agent-preset/selected` 保留为历史，但恢复得到的有效 preset 仍是 C | 未执行 |
| 显式 `atSeq` 截断 + 目标等于源当前值 | 源先选 A 后选 B，atSeq 截在 A 后 B 前，指定 B；新轮次与冷恢复都是 B，继承的 A 只作历史 | 未执行 |
| 冷恢复/宿主重启 | 恢复得到的有效 preset 是 C；继承前缀里的旧选择不覆盖它 | 未执行 |
| 继续对话、释放后恢复 | 身份和 preset 一致，无重复或丢失的输入 | 未执行 |
| 陪伴会话与普通任务同时运行 | 普通任务仍按约定等待，陪伴回答不被误当作委派任务 | 未执行 |
| 完成、取消、冷恢复后完成 | 通知对象与约定一致，普通子代理通知不受影响 | 未执行 |
| 无效 preset 或创建中途失败 | 返回可观察错误，无残留执行资源或半成品记录 | 未执行 |
| 不传新增选项、读取旧数据 | 已有行为保留；格式变更按上游规则评审 | 未执行 |

【待补：选定方案后的具体用例、基线/实现对照、实际命令与结果、快照和 GUI 证据。解除条件：第一组需在 `0.2.3-alpha.3` 构建上做（安装版 `0.2.2-rc.5` 无 side origin；ordinary fork 代理已跑）；第二组需维护者确认方向并在固定 commit 的隔离 profile 上执行。GIF 另需 GUI 录制。】

### Proposed direction and points for confirmation

我们建议 Option A：给现有 ordinary side fork 增加可选的 `agentPreset`，第一版先覆盖公共 `fork` 参数与 preset 持久化；不要求同一版把实验性 `/side` 提升为官方稳定 UI。这样陪伴会话沿用普通会话语义，不需要子代理的 catalog、等待和结算路径。下面是我们的建议和希望维护者确认或指正的点，不是请上游替我们完成设计：

1. 我们建议按这个方向推进；如果上游更倾向 Option B、认为还有更合适的公共入口，或认为 fork 不应承载 preset，请指正；我们会按上游选择调整，不要求两条路线同时落地。
2. 我们建议第一版只覆盖“`fork` 参数 + preset 在创建时确定并持久化”，把 `/side` 的官方产品定位留作后续决定；如果范围需要调整，请指正。
3. 若扩展 side fork，我们希望只在该形态增加可选 `agentPreset`。具体记录方式我们不做预设；需要保证的是新 preset 从第一个新轮次起参与实际 composition、冷恢复读取到同一个值、继承历史不被改写。我们提出“继承前缀之后的一条本地选择”只是候选实现；若上游有更合适的记录或投影方式，以维护者判断为准。
4. 若上游选择保留子代理路线，我们建议把 catalog 可见性、树等待和结算通知拆成独立策略，而不是用一个布尔值绑定全部行为。
5. 我们先把上述最小范围整理成实现草图，供维护者评估采纳；是否接受、以及是否需要调整范围，由上游决定。
