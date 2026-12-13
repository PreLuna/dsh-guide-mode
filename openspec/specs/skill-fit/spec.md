# skill-fit Specification

## Purpose

定义指导模式如何复用 DSH 技能目录，用一张只覆盖 auto 候选的小效果表、授权级别门槛与任务适配预选，决定“能否自动加载、现在该选哪个技能”，并在未知、同名覆盖或副作用未授权时失败关闭。

## Requirements

### Requirement: Host skill catalog reuse
指导模式 SHALL 从 `ctx.skills.list()` 获取技能摘要、从 `ctx.skills.get()` 按需加载正文，并使用宿主提供的 `name`、`description`、`whenToUse`、`invocation`、`source`、`provider` 与 `path`。插件 MUST NOT 新增宿主协议字段、重复注册技能目录、自行扫描技能文件或解析用户 `/name` 注入。

#### Scenario: Summary projection keeps host facts
- **WHEN** `guide_prepare` 展示或返回一个技能
- **THEN** 投影包含该技能的 `name`、`description`、`whenToUse`（存在时）、`invocation`、`source` 和 `provider`，不伪造缺失字段

#### Scenario: Path is exposed only after loading
- **WHEN** 技能尚未加载（候选、未授权、需同意或失败结果）
- **THEN** 结果不返回该技能的绝对文件路径；只有 `loaded` 结果带 `path`，供模型读取该技能已获准使用的资源

#### Scenario: Body comes from the host loader
- **WHEN** 一次加载被允许
- **THEN** 正文来自 `ctx.skills.get(name, lookup)` 的当次返回，插件不缓存、不自行读取 `SKILL.md`

#### Scenario: User invocation stays host-owned
- **WHEN** 用户发送 `/技能名`
- **THEN** 由宿主注入正文并记录技能调用事件，插件只读取该记录，不解析或伪造用户命令

### Requirement: Reviewed effect table scope
自动加载策略 SHALL 由一张只覆盖 auto 候选的效果表驱动。每个表项 MUST 记录效果类别、要求的最低授权级别、任务适配标签和审查来源；未进入该表的技能 MUST NOT 自动加载。

#### Scenario: Table covers reviewed auto candidates
- **WHEN** 一个 auto 候选技能被审查
- **THEN** 表项包含 `read-only`、`plan-write`、`code-write`、`execute`、`delegate` 或 `network` 效果、`discuss`/`plan`/`execute` 授权级别、适配标签和审查来源/日期

#### Scenario: Manual skills are not tabled
- **WHEN** 一个技能只能由用户 `/name` 启动
- **THEN** 它不进入 auto 效果表，也不参与自动候选排序

### Requirement: Fail-closed automatic loading
自动加载 SHALL 同时满足：来源/提供方与审查身份一致、`modelInvocable` 为真、适配不为 `poor`、当前工作项授权级别不低于技能要求。未知效果、同名覆盖、`pending` 技能和模型唯一可调用的高影响技能 MUST 默认失败关闭；失败时 MUST 返回原因与可继续的任务文本，且 MUST NOT 返回技能正文。

#### Scenario: Reviewed read-only skill loads in discuss
- **WHEN** 已审查的只读技能、适配合适、当前为 `discuss`
- **THEN** 返回 `loaded` 与正文

#### Scenario: Side-effect skill needs its authorized mode
- **WHEN** 技能要求 `plan` 或 `execute`，而当前授权级别更低
- **THEN** 返回 `authorization-required`，提示用户发送对应 `/guide-mode plan|execute <工作项>`，不调用 `ctx.skills.get()`

#### Scenario: Unknown skill does not auto-load
- **WHEN** 一个模型可调用技能不在效果表中
- **THEN** 返回 `consent-required` 并给出 `/技能名` 路径，不返回正文

#### Scenario: Same-name override fails closed
- **WHEN** 技能名称相同但 `source` 或 `provider` 与审查表项不一致
- **THEN** 返回失败关闭结果（`review-required` 或 `consent-required`）并说明审查身份与实际身份，不返回正文

#### Scenario: Override is not rescued by a user start
- **WHEN** 同一轮次里用户曾 `/name` 过该名称，但当前目录胜出的是未审查来源的同名技能
- **THEN** 仍然不自动加载、不返回该正文；用户 `/name` 的宿主注入不等同于插件已审查该技能

#### Scenario: Model-only high-impact skill stays unavailable
- **WHEN** 高影响技能只声明 `modelInvocable` 而没有 `userInvocable`
- **THEN** 权限为 `unavailable`，不能回退成 auto，也不能由模型伪装成用户启动

#### Scenario: Content drift fails closed where a reviewed hash exists
- **WHEN** 表项包含审查哈希，而本次加载的正文哈希不一致
- **THEN** 返回 `review-required`，不记录 `loaded`、不返回正文

#### Scenario: Identity is re-checked after get
- **WHEN** `list()` 时身份已审查，但 `get()` 返回的胜出技能来源或提供方已经变化
- **THEN** 返回 `review-required`，不返回新正文

#### Scenario: The raw skill tool cannot bypass the review
- **WHEN** 模型在指导会话里调用宿主原始 `skill` 工具
- **THEN** 守卫拒绝这次加载并提示改用 `guide_prepare`；用户 `/技能名` 注入不受影响

#### Scenario: Read tools cannot fetch an unreviewed skill body
- **WHEN** 模型用 `read`、`glob` 或 `grep` 直接访问技能根、`SKILL.md`，或能到达它们的祖先搜索根（包括省略 `path` 时的会话 cwd）
- **THEN** 守卫拒绝，除非该技能已在本会话通过 `guide_prepare` 加载；目录型技能加载后其目录内资源可读，扁平技能只放行该文件本身

### Requirement: Skill authorization separation
加载技能 SHALL 只表示可以读取方法，MUST NOT 产生写入、执行、验收或授权。技能副作用仍需工作项已有的 `plan`/`execute` 授权；`fit`、`sideEffect` 与技能正文都不能提升权限。

#### Scenario: Loading does not grant side effects
- **WHEN** 一个副作用技能被允许加载，但工作项没有覆盖该副作用的授权
- **THEN** 返回的技能状态标出 `requiresTaskAuthorization: true` 与 `canExecute: false`

#### Scenario: Fit cannot escalate permission
- **WHEN** 模型传入 `fit: recommended`
- **THEN** `consent`/`user` 权限与授权级别不因此改变，也不产生任何 grant

### Requirement: Task-fit candidate preselection
省略 `skillName` 时，`guide_prepare` SHALL 根据工作项与上下文推断任务标签，只返回最多 3 个已审查候选及其适配理由与所需授权级别；没有可用已审查候选时返回空列表并说明原因。它 MUST NOT 把整个技能目录返回给模型。

#### Scenario: Matching candidates are ranked
- **WHEN** 工作项文本命中研究/规划/审查等标签
- **THEN** 返回最多 3 个按适配得分排序的已审查候选，并标注每个候选的所需授权级别

#### Scenario: No strong match stays small
- **WHEN** 没有候选命中标签
- **THEN** 返回少量通用候选并说明没有强匹配，同时说明未审查技能的数量而不展开整表

#### Scenario: No reviewed candidate at all
- **WHEN** 当前目录里没有可用的已审查候选
- **THEN** 返回空候选列表并说明原因，而不是退回整份目录或未审查技能

### Requirement: Deadlock downgrade and user escape hatch
同一用户轮次内，同一技能 SHALL 最多尝试一次加载；被拒绝后 MUST NOT 自动重试。拒绝或失败 MUST 返回真实任务文本与只读 fallback 步骤。用户显式 `/name` 调用 SHALL 只在该调用发生的轮次内作为逃生门，并且不能绕过同名覆盖审查。

#### Scenario: Repeated attempt returns fallback
- **WHEN** 同一用户轮次内第二次请求加载同一技能
- **THEN** 返回 `fallback`，不再次调用 `ctx.skills.get()`，并携带任务文本与继续步骤

#### Scenario: New user turn resets the attempt
- **WHEN** 用户发送新的消息或 `/技能名`
- **THEN** 该技能在新轮次可以再次尝试，用户显式调用时允许加载

#### Scenario: The escape hatch expires with the turn
- **WHEN** 用户在上一个轮次 `/name` 过某技能，当前轮次没有新的显式调用
- **THEN** `consent`/`user` 技能重新要求用户动作，`userStarted` 不跨轮次保留

#### Scenario: Fallback always exists
- **WHEN** 加载因不可用、适配差、未授权或审查失败被拒绝
- **THEN** 返回值包含任务文本和可继续的只读/通用步骤，模型不需要卡死或假装加载成功
