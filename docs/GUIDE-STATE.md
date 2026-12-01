# 指导模式当前数据与工具契约

> 2026-12-01 · 冻结本机 preset 1.4.7 / guide 5.5，当前仅整理文档与研究。本文说明代码事实；实际显示缺口和复发解释统一见 [问题汇总](ISSUE-REVIEW.md)，轮次证据见 [测试记录](INTEGRATION-TEST.md)。模型工具契约 2 · 项目 schema 2。

## 职责与来源

| 负责方 | 唯一负责的内容 |
|---|---|
| `.guide/PROJECT.md` | 目标、范围、项目级工作包、决定、未决、来源与证据索引 |
| 宿主会话日志及投影 | 当前授权、模式、暂停、失败预算、实际调用和原始回执 |
| OpenSpec | 一次变更的规格、设计、具体任务和归档 |
| BMAD | 需求、架构、审查等专业方法及其产物 |

项目 JSON 和模型参数均不是权限证明。原始宿主记录是回执来源；项目文件只保存定位信息。组件与 manager 的握手 `dshGuide.contract` 仍为 1；`modelToolContract=2` 和 `projectSchema=2` 是不同的版本概念，不修改 manager 数据协议。

## 字段处置

| 字段 | 当前处理 |
|---|---|
| `schema/version/updatedAt/updatedBy` | 保留；schema 为 2，写入时程序递增版本及更新时间 |
| `project` | 保留 name、goal、nonGoals、constraints |
| `workItems` | 保留 id、title、why、outcome、完成标准、状态、前置、关联、证据与验证；只记录项目级工作包 |
| `currentFocus` | 保留明确选择；推荐工具不自动改变它 |
| `next` | schema 2 落盘固定 null，作为旧格式兼容槽；实际建议由 guide_next 计算 |
| 工作项 `authorization` | 迁移时移除；原文备份保留旧值，但不恢复为会话授权 |
| `decisions/unknowns/conflicts` | 保留业务事实、取舍和待核实。冲突不能被当作已解决 |
| `basis` | 保留保存、观察、核查三个概念；观察 sources 是记录，不是独立真实性证明 |
| `skillEvents` | 兼容历史；当前加载入口自动记录准备、加载、失败。模型没有公开写入口 |

工作项状态仍兼容 todo/doing/done/verified/blocked/deferred。模型不能直接设置 verified；插件仅在验收通过时产生它。schema 2 的已通过验证包含源码 snapshot：只读查看发现源码变化时，在视图中显示 stale/待验证，不为刷新改写文件。历史验收标注 legacy，不伪造新版回执。

## 新增的必要字段

`acceptanceCriteria[]` 是逐条验收标准：

```json
[
  { "id": "C1", "text": "原有功能测试通过", "method": "test", "required": true,
    "check": { "kind": "node-test", "path": "sum.test.mjs" } },
  { "id": "C2", "text": "用户能说明当前进度及下一步", "method": "user", "required": true }
]
```

- method 为 test/user/review；required 默认 true。test 需要绑定 node-test 文件或 npm 的 test/test:xxx 脚本。review 由用户审查并确认。
- id 稳定且唯一。文字摘要 completionCriteria 保留，但不能独立代替条目。空条目或没有必需项时不能验收通过。
- 条目和检查之间的对应关系需在授权前审阅；程序保证运行并覆盖声明的检查，不自动证明测试质量或业务完整性。
- `changeRefs[]` 保存 OpenSpec 变更名，create 成功时自动绑定。具体任务仍只维护在 OpenSpec。
- `evidenceEpoch` 是插件维护的证据代次。已登记的不通过检查结果（含失败或未完成）会推进代次，影响旧成功证据适用性；守卫拒绝启动不等于已登记检查。成功检查不推进，新授权不重置。它不是证据条数，0 也不能证明所有历史标准从未变化。
- `scopeRevision` 是程序维护的范围修订号，set_project/revise_work_item 等目标、工作项、标准或前置修订分支会增加，参与授权及回执摘要；即使后来把文字改回原样，也不会复活旧授权。它与 evidenceEpoch 独立，不能互换解释。
- 证据索引保留 `ref/sessionId/criterionIds/evidenceEpoch/at/hash?`。验证记录保存原始 `sourceRef`、标准结果及源码 snapshot。索引里的自述值不能代替原始宿主记录。

## 九个模型工具

| 工具 | 契约 |
|---|---|
| guide_brief | 优先 action=read；refresh 为同义兼容入口，均重读并计算新鲜度、不写回。view=full/overview（默认 full）。没有 init，建档由真人 setup |
| guide_next | 根据当前工作包、前置与未决计算推荐；不写 next、不改焦点、不造任务 |
| guide_prepare | action=prepare/load/context/handoff。handoff 仅 workItemId、context?，只读生成接续消息，不加载技能、不写文件、不转移授权；其他参数维持原契约 |
| guide_update | 只改业务事实，见下表 |
| guide_check | kind=file/node-test/npm-test；workItemId、path 或 script。测试必须绑定条目，file 只证明内容；追加会话回执，授权内自动写入项目核查索引 |
| guide_verify | workItemId、receiptIds?、change?、note?。不接收 result；逐条计算所有必需项，通过时写入项目验收结果并追加回执 |
| guide_control | action=status/pause。status 只读重读项目并刷新缓存，返回项目/运行状态及 blockedReason；pause 追加暂停记录，不能自我授权或恢复执行 |
| guide_openspec | doctor/init/create/status/instructions/validate/archive。规划写入需授权；归档需同工作包的当前完整验收 |
| guide_probe | kind=project/changes。project 不接附加参数；changes 默认 summary，diff 需相对单文件 path，stage=worktree/index。固定只读诊断，无自由命令和验收签发 |

### 诊断、概览与核验范围（1.4.6）

guide_probe 不依赖项目建档或 execute 授权：project 只读取固定清单，package.json 上限 256 KiB，最多展示 20 个脚本声明；其他语言仅标记清单存在。宿主 Node 版本明确标注为宿主运行时，不是项目实际环境或依赖已安装的证明。changes 只在当前目录有 .git 且根目录匹配时工作，不向父目录查找仓库；使用 PATH 中工作区外的 Git 2.49+，拒绝链接、越界和不适配配置。不编译、不装依赖、不启动服务，也不签发验收回执或修改运行权限。

Git 查询使用固定参数，清除继承的 GIT_* 路由/配置/跟踪变量，禁用全局和系统配置、可选索引写入、自动取回远程对象、fsmonitor、外部 diff/textconv 和内容过滤器。过滤器键先完整枚举，最多 32 个 ASCII 名称驱动；不支持的键或截断结果直接拒绝。每个子查询请求 10 秒、受宿主上限约束；最多展示 100 条状态记录或 24000 字符的单文件差异，截断标 partial。禁用内容转换可能影响常规 Git 的展示效果，不能把诊断无差异解释为功能通过。这是有限诊断适配器，不承诺隔离任意宿主程序或并发外部篡改。

overview 从同一份项目记录和新鲜度计算，展示当前、候选下一步、待决定与等待事项；超过八项明确说明省略数量，依据未知或过期时保留待核对标记，不生成额外任务状态。handoff 引用项目路径、版本、原有标准和 OpenSpec 来源，提示未决、范围与证据索引的限制；仅返回消息，不建立另一份文档，也不向接收会话授予权限。

**当前显示限制（IR-11）**：full 简报和 handoff 的标准摘要会显示 id、文字、method 与必需性，但未完整展示 test 的 check 绑定。E1 已证明“JSON 中已绑定、摘要未显示”同时成立。摘要没有显示字段不代表未配置；判断绑定需读取原始 acceptanceCriteria，不能据摘要要求补写标准。本轮只修正文档说明，尚未修改这些渲染。

guide_verify 返回 evidenceScope（selected/indexed）和 criterionEvidence。指定 receiptIds 时通过与否仍只由选定候选计算；范围外最多核对近 32 条索引，只有原始回执通过当前来源、标准、代次和快照检查才作为补充说明。补充信息不参与本次验收。missing 表示本次没有对应可用证据；其他回执可能表明已执行并失败，也可能无法核实，不能由 missing 推断从未执行。必要条目未覆盖仍拒绝通过，可选条目未通过不升级为必要条目。

### 工具后的最新状态（1.4.5）

1.4.7 只读返回补充 readReport：computedAt 是本次计算时间，recordedEvidenceCheckedAt 是文件里已有时间，fileEvidence 统计可比较文件引用及未能核对项，indexedCount 仅是指定项目/工作项的索引数；receiptHistoryChecked=false、persisted=false。不新建存储字段或验收来源。概览/交接复用同一份报告；状态及缓存摘要也限定索引范围。0 条、代次 0、时间未登记都不证明历史从未执行。read/refresh 都调用同一计算；旧内部写回 refresh 已删除。needs-refresh 状态名保留兼容，含义为依据待核对，不表示必须调用某个特殊写回入口。

新鲜度没有按“保存时间距现在多久”判定的 TTL。stale 来自已保存标记及可比较的已登记文件哈希变化；派生 coverage 比较 observedThrough 与当前会话创建信息。项目保存的 coverage 与本次派生值可能不同，不能把计算时刻、保存时刻和会话创建时刻混作同一输入。只读调用及返回在本机原生日志中可追溯，不写回项目不等于没有日志。

| 动作 | 确认会发生的关键变化 | 不自动发生 |
|---|---|---|
| read / refresh | 重新读取与计算，返回 computedAt | 核查时间、观察覆盖、项目版本写回 |
| 成功 guide_check | 原始回执、授权内证据记录、evidenceCheckedAt 和项目版本更新 | evidenceEpoch 推进、observedThrough 更新、正式验收 |
| 已登记的失败/未完成检查 | 保留结果、推进证据代次；按 outcome 更新核查/暂停及预算 | 未完成结果当作功能失败、自动重试或通过；把守卫拒绝启动当成测试已运行 |
| 公开 record_observation | sources 与观察覆盖等记录写回 | 证据核查时间、测试回执、清除已存 stale 的保证 |
| guide_verify 满足必需项 | 程序判定并写项目验收与原生回执 | 由模型参数指定结果、用人工确认替代必需测试 |

这是代码语义表，不是新增状态或已安装的工具返回内容；未来如何最小呈现见 IR-09/10/12。

guide_check/guide_verify 返回只读派生的 currentState 与 effects，不新增项目、授权或会话状态字段，不改变工具输入。currentState 包含当前项目版本、工作项与验收状态、运行权限、失败预算、最近检查和恢复条件；effects 区分本工具未尝试写入、已写入的版本、写入未获确认，以及是否追加了运行记录。结果来自工具结束后的重新读取；读失败明确 available=false，清除旧缓存，不用旧版本填充未知值。仅发现源码变动导致的验收失效视图不自动落盘。

guide_control 保留结构化 runtime，同时将模型可见文本改为当前事实优先、最多六条近期回执摘要，避免长历史挤掉失败次数和暂停原因。回执仅展示已记录的 ok/outcome/invalidatedBy/证据代次；没有失效标记不意味着已经通过快照、来源、标准和代次的完整核验。

说明以最新 currentState 和实际 effects 为准。不能把“模型未直接编辑代码”说成“插件未写项目文件”，不能把一次检查通过说成工作项已验收，不能从运行时长接近推断源码没变。guide_verify 的成功写入和同一会话恢复边界必须如实说明。

### guide_update 公开动作

| action | payload |
|---|---|
| set_project | name?、goal?、nonGoals?、constraints? |
| revise_work_item | id、title?、why?、completionCriteria?、acceptanceCriteria?、outcome?、preconditions?、goalRelevance? |
| set_status | id、status（不含 verified）、note?；blocked/deferred 要说明，done 要真实证据 |
| add_work_item | title、why、parentWorkItemId、完成标准及前置等可选字段；只能拆分当前授权父包，不能复制 OpenSpec 任务 |
| add_decision | question、choice、rationale、decidedBy=user/ai/shared；AI 建议不得冒充用户决定 |
| add_unknown | question、affects 字符串、relevance? |
| resolve_unknown | id、resolution |
| set_focus | id 或 null |
| record_observation | sources 非空字符串数组；没有 evidenceChecked 参数 |

顶层支持 expectedVersion；payload 按 action 严格检查。已删除 userApproved/userStarted/skillConsent 等模型授权参数，以及 add_evidence、verify、set_authorization、record_skill 公共写动作。内部核心保留必要函数供可信适配层或旧格式处理，不等于向模型开放。

## 授权、阶段与预算

只读解释与覆盖限制：guide_next 先检查 fresh.stale；为 true 时返回 needs-refresh 提醒，当前不附候选（包括已保存待核实标记，不仅文件变化）。stale 为 false 且 coverage=state-behind-thread 时返回 needs-coverage 和已存记录的候选。handoff/overview 在待核实时仍可展示带限制的候选，两条路径当前不同，归为 IR-13 的设计差异。候选不证明事实覆盖，也不授予权限；只读核对和解释不要求先写回观察。

schema 2 的人读“下一步”提示实时计算，不再把持久化 next=null 呈现为“暂无下一步”；空值不是项目完成的结论。自然对话中的理解证据与宿主人工确认回执分开，正式 accept/guide_verify 机制不变。

- 模式：discuss/plan/execute。阶段：aligning/ready/executing/checking；阶段只由程序操作产生，没有模型设置入口，executing 要求 execute 授权。
- 讨论只读。plan 文件写入仅限 openspec/、_bmad-output/；execute 在当前工作包内执行。未知工具默认拒绝。
- 授权绑定目标、完成标准、结构化条目、范围关联及前置条件的摘要。变化后旧授权失效。
- 本次真人授权累计三次实际测试失败后停止；仅真人 plan/execute 重新授权重置本轮预算。成功检查、验收、回执失效及未完成检查均不清零，不恢复旧证据。
- deferred 需用户 resume；blocked 可以规划处理条件，条件未满足不能执行或验收。
- 子代理、workflow、后台任务、独立 todo、原生计划模式和模型 goal 操作不在当前预设工具面；普通会话不变。真人 /goal 管理入口保留。

## 证据与跨会话

### 检查时限与未完成结果

guide-engine 的可信配置 testTimeoutMs 默认 300000 毫秒，支持 60000–1800000 的整数；非法值拒绝加载。模型工具没有此参数，不能关闭时限或自行延长。宿主 resolve 后的有效值必须为正数、有限且不大于请求值，并以 kill 模式运行；其他 OpenSpec/BMAD 命令保持 120000 毫秒请求。当前 DSH 原生执行器默认上限为 600000 毫秒，以实际宿主配置为准。

回执和工具结果记录 requestedTimeoutMs、timeoutMs、elapsedMs、cleanupConfirmed 及保留的 stdout/stderr。完整通过为 checked，明确非零退出为 failed 并累计一次功能失败；timed-out、cancelled、execution-error、incomplete 均不计功能失败。输出截断、缺少有效退出结果、检查期间源码/标准/授权/证据代次变化不能签发成功回执。

未完成检查使 evidenceEpoch 增加，验证标 needs-review，旧成功依据不再用于当前验收；evaluateAcceptance 将相应条目视为 incomplete。宿主模式退回 discuss、撤销授权并暂停，lastCheck 保存原因和时限。新的人类 plan/execute 授权可继续，但不恢复旧证据。若进程清理未确认，即使新授权也不开放执行，先确认残留进程停止并重启宿主，在新会话继续。同一会话一次只允许一个测试运行。

只读 read_image 已列入允许集合，仍依赖宿主读图工具本身的路径、附件与图片处理能力；读图不提供执行权限。

guide_check 签发带工作项、标准摘要、条目、会话、源码快照及代次的回执。人工确认只覆盖 user/review 条目。guide_verify 根据这些原始事实计算结果，不能挑一条通过的无关测试来替代整个工作项。

新会话通过宿主 sessionQuery.readSession 读取原始事件，核对项目 cwd、原会话 id、非继承记录、签发来源、标准摘要、证据代次和当前源码。热投影中旧回执被淘汰时仍可追溯原日志。读取失败、日志被删除、工作区不符或证据过期时拒绝通过，要求重新检查；不会自动启用新权限。

归档还核对当前 OpenSpec 规格快照、all_done 和严格 validate。修改源码、标准、规格，或发生后续失败，都不能凭旧依据归档。

## 迁移与兼容

1. schema 1 只读时不改文件，不恢复其中的授权。
2. 真人 migrate、授权或首次授权写入触发 schema 2。写入前原文保存在 `.guide/migrations/schema-1-v版本-摘要.md`。
3. 备份失败则不写项目、不授予新权限。相同备份已存在时核对原文；迁移幂等。
4. 保留历史工作项、证据、决定和结论；历史已验证项标为 legacy。没有结构化标准的旧工作项需要补标准，不能凭旧结论生成新版验收。
5. 版本冲突仍使用 CAS 与三向合并；失败代次取较大值，不能被另一会话的旧成功覆盖。完成标准或合并冲突需要复核。

实际测试与使用顺序见 [集成测试](INTEGRATION-TEST.md)，体验确认见 [W5 体验验收](W5-EXPERIENCE-TEST.md)。
