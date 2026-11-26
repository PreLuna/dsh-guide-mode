# 研究报告：DSH 预设的“强度”来源与指导模式演进

> 版本：v1.3（2026-11-25；评审修正冷启动、依据覆盖、结束判定、技能分档）
> 适用基线：DSH `0.2.1-rc.3`、Cordis `4.0.5`、better-sidebar `0.28.2`
> 本机事实：`DSH_HOME=C:\Users\wang\.dsh`；live manager `1.4.2`；六组件 `1.2.1`；`@michengai/dsh-skills-manager` `1.2.21`
> 性质：**研究记录 + 设计提案**，不是产品契约；实现行为以代码为准。
> V1 规格：[项目简报与指导引擎 V1 规格](GUIDE-PROJECT-TEMPLATE.md)。
> 流程层：[指导流程 V1](GUIDE-FLOW.md)。
> 维护：修改第 7、8 节时，同步更新第 8 节决策记录和第 10.E 节变更记录。

---

## 0. 摘要（TL;DR）

1. **强力预设不是“长提示词”**。DSH 自带的四个预设（`standard` / `ptc` / `minimal` / `cordis`）的人设都只有一句话；`minimal` 甚至用 `complete: true` 让系统提示词只剩一句话。它们的强度来自**工具面、状态、模式、技能、审批、呈现方式**的组合。
2. **也不是“靠命令行”**。shell 只是工具之一。真正起作用的是：类型化工具 schema、调用守卫、运行时上下文、用户命令、按需技能、状态持久化、审批门、成本预算。
3. **教练模式是“机制优先”的完整样本**：persona 约 9.5 千字符，但 9 个自定义工具、11 相状态机、每轮状态块、`write`/`edit` 守卫、243 个单测。它自己的结论是：“把能写成 `if` 的都写成 `if`；提示词只负责‘怎么说话’。”
4. **指导模式目前是“薄人设 + 零机制 + 宽工具面”**：persona 约 465 字符，`guide` preset 31 行声明、0 个自定义工具；判断规则全在用户级 `guide` SKILL.md（约 4.3 千字符）。没有状态、没有名册数据、没有输出契约、没有度量。
5. **V1 演进方向（2026-11-25 修订）**：从“技能推荐器”转为“项目陪同者”——项目文件 `.guide/PROJECT.md`（人读摘要 + JSON 状态块）+ 4 个工具（`guide_brief` / `guide_next` / `guide_prepare` / `guide_update`）+ 每轮状态块；不读父会话、不做面板摘要。详见 §7.12 和 [V1 规格](GUIDE-PROJECT-TEMPLATE.md)。

**对三个问题的直接回答**

| 问题 | 回答 |
|---|---|
| 强预设是不是靠工具/命令组合？ | 是“机制组合”，不是“命令行组合”。命令（slash command）是用户控制面的一种，shell 只是工具面的一格。 |
| DSH 默认预设什么样？ | 四个形状：全功能标准、PTC 代码调用、极简单句人设、创造模式（随包技能 + 运行时检查）。详见第 3 节。 |
| 教练模式怎么做到强约束和准确？ | 提示词定“怎么说”，代码定“能不能”；状态从会话日志折叠，工具前置条件 + 守卫 + 状态块 + 预算 + 测试。详见第 5 节。 |
| V1 先做什么？ | 项目简报（目标/现在/已完成/已验证/未决/下一步/依据）+ 一个下一步 + 任务准备 + 完成后更新；技能路由降为下游。详见 §7.12。 |

---

## 1. 研究问题与方法

### 1.1 研究问题

1. “模型预设”里的指导模式和“侧边栏指导会话”是怎么落到同一个预设上的？
2. DSH 默认预设是如何组成的？为什么它们“看起来提示词很少但很强”？
3. 教练模式（`D:\files\Project\DSH教练模式`）如何实现强约束与准确功能？
4. 指导模式当前的差距在哪？按什么顺序补，才能既稳又不僵硬？

### 1.2 范围

覆盖：

- 预设声明、安装、注册、挂载、冷恢复；
- 预设内可用的机制面（工具、守卫、提示词段落、命令、技能、审批、呈现、预算）；
- 教练模式的架构、状态机、工具、守卫、状态块、预算、测试与已知限制；
- 指导模式的现状与演进提案。

不覆盖：

- `guide-panel` 的完整 UI 与生命周期细节（另行见 `docs/ARCHITECTURE.md`）；
- 发布/升级事务的完整流程（见 `docs/MAINTENANCE.md`）；
- 第三方插件的内部实现细节（skills-manager 只做只读接口分析）。

### 1.3 证据来源

| 类别 | 位置 | 用途 |
|---|---|---|
| 本仓库源码 | `guide-preset/`、`guide-panel/`、`guide-manager/`、`guide-sidebar-adapter/`、`guide-shield/` | 指导模式现状 |
| 本机 live profile | `C:\Users\wang\.dsh\profiles\desktop\package.json`、`node_modules/@local/*` | 安装形态与版本 |
| DSH 内置文档/源码 | `app.asar` 内 `@deepseek-ai/dsh-web-app/presets/*.patch.yml`、`@deepseek-ai/dsh-agent-preset*`、`dsh-tools`、`dsh-plan-mode`、`dsh-commands`、`dsh-persona`、`dsh-skill-filesystem`、`dsh-tool-skill`、`dsh-tool-goal`、`dsh-plugin-manager`、`dsh-subagent` | 预设机制与官方约定 |
| 教练模式仓库 | `D:\files\Project\DSH教练模式\DSH-Coach-mode\coach-mode-bundle` | 强约束案例 |
| 本机技能数据 | `C:\Users\wang\.dsh\skills\`、`skills-manager\state.json`、`skills-guide\` | 技能名册与分组 |
| skills-manager 包 | `C:\Users\wang\.dsh\profiles\desktop\node_modules\@michengai\dsh-skills-manager\lib\` | 分组 schema、禁用覆盖、HTTP 路由 |

> 行号与文件内容以报告生成时的本机状态为准。DSH 内部包路径位于 `app.asar`，升级后需重新核对；本报告用“包名 + 文档名”作为稳定锚点。

### 1.4 术语

| 术语 | 含义 |
|---|---|
| preset / 模型预设 | `@deepseek-ai/dsh-agent-preset` 声明的一组子插件；会话按 id 选择并挂载 |
| bundle patch | 插件包内的 `cordis.patch.yml`，安装到 profile 后在 Loader 组合中生效 |
| preset 作用域 | 挂载在某 preset 下的插件上下文；其工具/提示词/服务只对该 preset 的 agent 生效 |
| 运行时上下文（runtime context） | `ctx.systemPrompt.context()` 注册的段落：每次模型请求重新装配，语义是“本快照取代上一份” |
| 状态块 | 教练模式用运行时上下文渲染的每轮事实摘要（阶段/步骤/证据/预算） |
| guard | `ctx.tools.guard(fn)`：同步、单调的调用拒绝；后续监听器不能翻案 |
| command | `ctx.commands.register()` 注册的斜杠命令；用户侧执行，不进入模型消息 |
| skill | 磁盘上的 `SKILL.md`；模型按需用 `skill` 工具加载，正文不常驻 |
| 折叠（fold） | 从会话日志事件按顺序重算状态；不新增存储、不新增事件类型 |
| 强约束 | 违反规则时**必然失败**，而不是“通常会被提醒” |

### 1.5 方法局限

- 教练模式的效果数据（5 个会话、1 次核查、判定漂移）来自其 README/验收记录，本次研究**未独立复现**；
- DSH 内部机制来自 `app.asar` 文档与源码阅读，未逐条做运行时实验；
- 技能名册/分组是本机快照（2026-11-25），换机器或改分组后会变；
- 指导模式尚无量化基线（P0 才建立），第 6 节的问题是结构性判断，不代表已量化的偏差；
- 本报告不构成对第三方插件（skills-manager、better-sidebar）行为的保证。

---

## 2. DSH 预设模型：一个预设到底是什么

### 2.1 生命周期

```text
声明（bundle patch 中的 @deepseek-ai/dsh-agent-preset 行）
  → 安装（profile package.json dependencies + dsh.profile.bundles）
  → 注册（Host 启动时 agentPresets.register；每个声明拥有独立 scope 与内存 Loader 树）
  → 挂载（顶层会话按预设 id；子会话按 startActivation 的 request.agentPreset）
  → 恢复（会话日志中的 agent-preset/selected；冷恢复按当前定义重新挂载）
```

关键事实（来自 DSH 内置文档与源码）：

- 声明行 id 是 Loader 编辑地址；`config.id` 才是会话保存的预设标识符。
- 新预设或覆盖内置预设都是 bundle patch：插入一行 `@deepseek-ai/dsh-agent-preset`，或按行 id 写覆盖 patch；Web 端不创建、不编辑预设，只读展示。
- 每个声明启动时创建 registry 拥有的 scope + 内存 Loader 树；Agent、子 Agent、临时历史各自持有代际引用。
- 独立选择 preset 的子会话会在首条自有 `subagent/descriptor` 之前记录 `agent-preset/selected`；冷恢复挂载该 id，**缺失或损坏时拒绝恢复**，不回退父级或部署默认。
- 子会话使用独立 preset 需要 provider 满足 `capabilities.agentPreset === true` 且 `inheritsParentContext === false`（`@deepseek-ai/dsh-subagent` 的能力闸门）。

### 2.2 Web 面的“agent 平面下沉”

`@deepseek-ai/dsh-web-app/cordis.patch.yml` 里有一整段注释说明：base 里的 agent 工具行在 Web 上被**禁用而非删除**，改由每个会话挂载 preset 来组合。注册表、goal 服务、skill 注册表等仍留在 Host 平面。

这解释了两件事：

1. preset 不是“配置项”，而是**一个 agent 的完整组成**；
2. preset 作用域的插件只能影响选它的会话——这正是教练模式“只在教练会话里存在 9 个工具和守卫”的原理。

### 2.3 一个预设的四层组成

| 层 | 内容 | 典型载体 |
|---|---|---|
| 身份层 | 人设、语气、边界 | `@deepseek-ai/dsh-persona` 的 `prefix` |
| 宣示层 | 工具描述、技能目录、模式段落、运行时上下文 | 工具 schema、`tool-skill`、`plan-mode` section、`systemPrompt.context()` |
| 机制层 | 状态、守卫、前置条件、预算、审批、命令 | 自定义工具、`tools.guard`、`tools.restrict`、`ctx.commands`、goal/todo/plan |
| 呈现层 | 工具结果渲染、UI 卡片、PTC | `output.render`、`presentationMeta`、`present`、PTC presentation |

### 2.4 评价“预设强度”的五个维度

本报告用这五个维度比较不同预设：

| 维度 | 问题 | 强预设的表现 |
|---|---|---|
| 事实可查询 | 模型能否拿到真实数据而不是记忆？ | 有只读取证工具/状态块；数据来自文件、命令、会话日志 |
| 规则可执行 | 违规会不会必然失败？ | 工具前置条件、schema、guard、模式闸门 |
| 状态可持久 | 多轮/重启后状态是否还在？ | 从日志折叠或持久服务；有版本化 |
| 输出可校验 | 结果是否结构化、可回放？ | 输出 schema、UI 卡片、决策记录 |
| 成本可控 | 上下文/调用是否有限额？ | 状态块预算、检索上限、结果裁剪、compaction |

---

## 3. DSH 默认预设解剖

四个预设由 `@deepseek-ai/dsh-web-app/presets/*.patch.yml` 声明，默认值是 `standard`（`agent-preset-registry config.default: standard`）。行清单见附录 A。

### 3.1 总览

| 预设 | order | persona | 工具/机制 | 状态与模式 | 技能 | 特点 |
|---|---|---|---|---|---|---|
| `standard` | 1 | `You are a coding agent powered by the {{model}} model.` | bash/pwsh、fs、fs-search、jobs、schedule、web、present、ask-user、todo、goal（命令 + 工具）、subagent + workflow、compaction + pruner、plan-mode | 持久 goal、todo、plan mode + 审批 | 本地 `skill-filesystem` + `tool-skill` | 全能编码 agent |
| `ptc` | 2 | 同 `standard` | 同 `standard`，但 `dsh-agent-tool-presentation mode: ptc`；workflow 两行禁用 | 同 `standard` | 同 `standard` | 模型只看到 `run_code` + SDK，写代码调工具 |
| `minimal` | 3 | `You are a helpful software engineer assistant.` + `complete: true` + `includeRuntimeContext: false` | 只读 fs（仅 `readImage`）+ 持久 PTY shell（terminal/persistent bash/pwsh）+ compaction | 无 goal/todo/plan/subagent | 无 | 极小系统提示词，强状态（持久 shell） |
| `cordis` | 4 | 同 `standard` | `standard` + `tool-cordis`（只读运行时检查）+ plugin-manager/market | 同 `standard` | 本地技能 + **随包技能目录**（`agent-experience`、`cordis-plugin-development` 等） | 创造模式：先查 API，再装插件（有审批） |

### 3.2 `standard`

- 人设一句话；真正的操作细节由工具描述、plan-mode 段落、技能目录承担。
- 工具面覆盖“读写文件、跑命令、搜文件、后台任务、定时、联网、提问、待办、goal、子代理、工作流、交付物呈现（present）”。
- 状态/模式：`tool-goal`（持久目标、Round、人类直请求门槛）、`tool-todo`、plan mode（`/plan` + `exit_plan_mode` 审批）。
- 插件管理/市场两行 `disabled: true`——标准模式不能装插件。
- 技能：`skill-filesystem` 默认根（项目 `.dsh/skills`、`.agents/skills`、用户 `DSH_HOME/skills`、`AGENTS_HOME/skills`）+ `tool-skill` 渲染目录与加载工具。

### 3.3 `ptc`

- 与 `standard` 相同的工具组成，但增加 `@deepseek-ai/dsh-agent-tool-presentation` `mode: ptc`。
- 文档说明：`ptc` 只向模型呈现 `run_code` 传输、一份生成的 SDK，以及“只有 `run_code` 可被直接调用”这条规则；模型写代码编排工具。
- 同预设里 `workflow-ptc` 与 `tool-workflow` 被禁用——避免“代码里再套工作流”的双层编排。
- 意义：**工具面可以换一种“呈现方式”而不换能力**；这是 preset 级别的选择，同一个进程里 native 与 PTC 可以并存。

### 3.4 `minimal`

- `persona.complete: true`：渲染后的前缀成为**唯一**系统提示词段落；`includeRuntimeContext: false` 抑制可选运行时上下文。没有 AGENTS.md、没有技能、没有 goal/todo/plan/subagent。
- `tool-fs` 配置 `read: false`、`write: false`、`edit: false`、`readImage: true`——**能力面被物理裁剪**，不是靠提示词禁止。
- `persistent-shell` 组：PTY + terminal-bash/terminal-pwsh + persistent bash/pwsh；工具描述里写明持久状态、路径风格、长命令放后台。
- 意义：**极小提示词 + 极窄工具面 + 持久状态**也能成为一个强形状。它证明“强度”不必来自长人设。

### 3.5 `cordis`

- 人设同 `standard`。
- 增加 `tool-cordis`：两个只读检查工具（`cordis_inspect_list` / `cordis_inspect_query`），查询 Host/Client 运行时 API、运行中的 Loader entry 及其 Config JSON Schema。
- `skill-filesystem` 通过 `customSkillDirs` 指向 `@deepseek-ai/dsh-agent-preset` 包内的 `skills/`：`agent-experience`、`cordis-plugin-development`、`editing-cordis-compositions`、`cordis-composition-reference`。
- `plugin-manager` / `plugin-market` 在 `profileContext` 存在时启用；安装/启停有审批。
- 意义：**知识随包 + 事实可查询 + 变更需审批**。它的“准确”来自“先查再写 + 安装审批”，不是人设里的嘱咐。

### 3.6 对比结论

| 观察 | 含义 |
|---|---|
| 四个人设都极短 | 人设不是强度来源；它是身份与边界 |
| `standard` 与 `minimal` 工具面差异极大 | preset 的核心选择是“给 agent 什么能力”，而不是“让它记住什么” |
| `ptc` 只换呈现方式 | 能力与呈现解耦；preset 可控制模型看到的工具形态 |
| `cordis` 随包发技能 | 流程知识可以版本化、随发布走，而不是依赖用户目录 |
| plan mode 是软约束 + 审批 | 第一方也不假装“硬拦截”；它用状态、工具、人审组合 |

---

## 4. 让预设“强”的机制清单

### 4.1 工具面

- 工具是**类型化 schema**：参数、输出、`additionalProperties: false`、enum 约束。
- `output.render` 把结构化结果渲染成模型可见文本；可以携带“下一步做什么”的确定性指令。
- `output.presentationMeta` 给 UI 提供结构化卡片数据。
- 工具数量不是越多越好：`minimal` 的工具面比 `standard` 小一个数量级，但更稳。

### 4.2 调用策略

| API | 语义 | 用途 |
|---|---|---|
| `tools/pre-execute` | 可重排的允许/拒绝/询问 waterfall | 审批、策略询问 |
| `ctx.tools.guard(fn)` | 在 pre-execute 之后注册的**单调**同步守卫；返回理由即拒绝，后续监听器不能翻案 | 不可逆动作、越权动作 |
| `ctx.tools.restrict(filter)` | 按 agent 的可见工具掩码（交集） | 只读模式、角色裁剪 |
| `tools/post-execute` | 检查或替换结果、阻止并附反馈、附加有序上下文 | 结果校验、证据注入 |
| `tools/result` | 观测冻结的最终结果 | 审计、展示 |

关键差异：

- **能力裁剪**（不挂载 / `disabled: true` / `tool-fs` 的 `write:false`）：模型看不到工具，最干净；
- **运行守卫**（`guard`）：工具可见但调用必失败，可以给解释性拒绝理由，能覆盖未来新增工具，但模型可能浪费一次调用；
- **可见掩码**（`restrict`）：折中，模型目录里看不到被掩码的工具。

### 4.3 提示词面

| 机制 | 时机 | 特点 |
|---|---|---|
| `persona.prefix` / `suffix` | 每次请求 | 身份层；`complete: true` 时独占系统提示词；空 suffix 会遮蔽部署后缀 |
| `systemPrompt.section()` | 静态段落 | 模式策略（如 plan-mode） |
| `systemPrompt.context()` | 每次请求重算 | 状态块、环境事实；不进入历史、不累积；语义是“本快照取代上一份” |
| 工具 description | 每次请求 | 工具何时用、边界；官方文档明确“工具描述已说明何时调用，不再贡献段落” |
| skill catalog | 首次请求前 + 变化时 | 只有名称 + 截断描述；正文按需 `skill` 工具加载 |
| AGENTS.md | 每次请求 | 项目级纪律；`agent-instructions` 读取，有大小上限 |

### 4.4 命令面

- `ctx.commands.register()` 注册斜杠命令；命令及其输出**不进入模型消息**。
- 挂载在 agent 上下文下的命令生产插件可注册**精确限定到该 agent** 的命令，只遮蔽同名全局命令。
- 命令可以声明输入提示、附件支持；执行器负责附件准入。
- 典型用法：`/plan`、`/goal`、`/compact`——用户侧确定性控制，不依赖模型理解。

### 4.5 技能面

- `skill-filesystem` 发现 `<project>/.dsh/skills`（100）、`<project>/.agents/skills`（200）、`customSkillDirs`（300）、`DSH_HOME/skills`（400）、`AGENTS_HOME/skills`（500）。
- `tool-skill` 渲染目录（名称 + 不超过 500 字符的描述）并提供加载工具；正文进入工具历史，按需加载。
- `disable-model-invocation: true` 从模型目录和加载器中排除；`user-invocable: false` 从用户命令面排除。
- 随包技能（`customSkillDirs`）让流程知识随版本发布，不依赖用户手装。

### 4.6 审批与用户门

- `ask_user_question`：结构化提问，选项 + 自定义回答；子 agent 被拒绝，必须在最终结果里带未决决定。
- `exit_plan_mode`：计划以 Markdown 提交，用户 Approve / Keep planning；批准后下一轮才退出模式。
- `plugin_manager`：每次工具操作要求 `danger-full-access` 或本次审批；批准不改变会话权限模式。
- `tool-goal`：创建/编辑/暂停/恢复要求顶层轮次中存在人类直接消息；子 agent 与非人类生产方不能创建或编辑 goal。

### 4.7 状态与持久化

| 形态 | 例子 | 恢复方式 |
|---|---|---|
| Host 服务 + settings | `agent-preset-registry` 的默认预设、goal 服务 | 进程重启后由服务恢复 |
| 会话日志 + 运行投影 | goal 的 Round、plan mode 状态、教练状态 | 从事件折叠；重启/恢复/fork 后重算 |
| 会话头 | 子会话 descriptor、`agentPreset` | 会话恢复读取 |
| 外部文件 | skill、`state.json` | 只读取证 |

教练模式选择了“会话日志折叠 + 进程内缓存”：不新增事件类型、不用 storage、不注册投影单元，换来重启后可重算。

### 4.8 呈现与 UI

- `present` 工具可以把文件/图片/Office 文档声明为交付物，UI 渲染卡片。
- `output.render` 决定模型看到的文本；`presentationMeta` 决定 UI 看到的结构。
- PTC 呈现方式决定模型看到“每个工具 schema”还是“只有 run_code + SDK”。

### 4.9 成本与隔离

- `tool-result-pruner`：工具结果超过阈值时保留头尾；
- `compaction-basic`：长会话压缩；
- `isolate`：group 级别的隔离（`planMode`、`compaction`、`workflowEngine`、`terminals`）；
- 状态块/检索/截图预算：由插件自己控制；
- KV 缓存友好：保持工具目录稳定（教练模式的决策 D6）、运行时上下文不累积。

### 4.10 规则归属表（本报告的核心方法论）

| 规则类型 | 应放位置 | 原因 |
|---|---|---|
| 身份、语气、职责边界 | persona | 每次都在，必须短 |
| 工具何时用、参数语义、拒绝语义 | tool description + schema | 模型随工具看到；可校验 |
| 长流程、领域知识、示例 | skill（按需加载） | 不占常驻上下文；可独立维护 |
| 当前事实、进度、名册摘要 | `systemPrompt.context()` 状态块 | 每轮刷新；权威事实压过模型记忆 |
| 不变量（阶段、顺序、证据、次数） | 工具前置条件 / 状态机 / guard | 违规必然失败 |
| 不可逆或越权动作 | `tools.guard` / 不挂载 / `restrict` | 物理拒绝 |
| 需要用户决定 | `ask_user_question` / 审批 UI | 人审是不可绕过的门 |
| 用户直接控制 | `ctx.commands` | 不进模型消息；确定性 |
| 展示 | `present` / `presentationMeta` | 结构化、可回放 |
| 成本 | 预算配置 + 裁剪 | 可观测、可调 |

---

## 5. 案例：教练模式

来源：`D:\files\Project\DSH教练模式\DSH-Coach-mode\coach-mode-bundle`（本机 live 以 `link:` 安装，见 profile `package.json`）。

### 5.1 它为什么存在（作者自己的证据）

README 第一节记录：

- 档 0 纯提示词两轮实机冒烟：5 个会话里真正核查用户机器的工具调用**只有 1 次**；
- 同一情形两次给出「无法判断」和「通过」，判定漂移。

结论：“档 1 的核心不是‘再写更好的提示词’，而是**让插件持有状态并强制转移**。关键规则全部落在代码里的 `if`，不是提示词里的嘱咐。”

根 README 的表述更短：“**把能写成 `if` 的都写成 `if`**——阶段、前置条件、证据失效、失败阈值、检索预算，全部由插件持有；提示词只负责‘怎么说话’。”

### 5.2 架构

```text
preset-coach（@deepseek-ai/dsh-agent-preset）
├── persona.prefix          约 9.5 千字符：人设、意图分流、固定格式、工具使用规则
├── coach-engine            @local/coach-mode（preset 作用域）
│   ├── index.js            注册状态块、守卫、9 个工具
│   ├── inject.js           ctx.systemPrompt.context({ name: 'coach:state', order: 130, text })
│   ├── guard.js            ctx.tools.guard()：write/edit/apply_patch 拒绝；read 完整版记录重定向
│   ├── projection.js       从 live Session 事件折叠 CoachState；按 seq 缓存
│   ├── config.js           默认值 + 归一化（不导出 Config schema）
│   ├── core/               纯核心：状态机、计划、判定、跳过、回退、暂停、检索、摘要、支撑等级、渲染、折叠
│   └── tools/              9 个工具 + 本地 defineTool
├── tool-ask-user / tool-fs / tool-fs-search / tool-web / tool-pwsh|bash
└── compaction 组
```

设计纪律：

- `core/` 零 `@deepseek-ai/*` import、零 IO、零时间、零随机；
- 适配层与工具层是唯一接触 DSH 服务的地方；
- **任何 `.js` 都不许 import `@deepseek-ai/*`**——profile bundle 解析不到 `app.asar` 里的包，会整行加载失败、preset 显示“加载失败”。这是踩过的坑。

### 5.3 状态机（11 个状态）

```text
INIT ──coach_plan(可用性未知)──▶ CHECK_TOOL_AVAILABILITY ──coach_plan(补齐)──▶ PLAN
INIT ──coach_plan(可用性已知)──────────────────────────────────────────────▶ PLAN
PLAN ──受理(可用)──▶ WAIT_FEEDBACK
PLAN ──受理(不可用)──▶ INSTALL_TOOL
WAIT_FEEDBACK / INSTALL_TOOL ──coach_check / coach_verify──▶ VERIFY_DONE
VERIFY_DONE ──通过──▶ NEXT_STEP ──coach_advance──▶ WAIT_FEEDBACK / COMPLETE / INSTALL_TOOL / PLAN
VERIFY_DONE ──不通过──▶ WAIT_FEEDBACK / INSTALL_TOOL（失败次数 +1）
INSTALL_TOOL（任意一步）──coach_plan(可用性 yes)──▶ WAIT_FEEDBACK / PLAN（受控早退）
VERIFY_DONE ──无法判断且无证据──▶ DEGRADED
WAIT_FEEDBACK / INSTALL_TOOL / VERIFY_DONE / DEGRADED ──coach_skip──▶ NEXT_STEP
WAIT_FEEDBACK / VERIFY_DONE / DEGRADED / COMPLETE ──coach_back──▶ 更早步骤（旧证据/结论失效）
INIT / CHECK / INSTALL_TOOL / WAIT_FEEDBACK / VERIFY_DONE / DEGRADED ──coach_research──▶ RESEARCH（过渡态）
INIT / CHECK / INSTALL_TOOL / WAIT_FEEDBACK / VERIFY_DONE / DEGRADED ──coach_pause(pause)──▶ PAUSED
PAUSED ──coach_pause(resume)──▶ 回暂停前阶段（证据不作废）
```

- 过渡态：`PLAN`、`NEXT_STEP`、`RESEARCH`（同一次工具调用内进出）；
- 驻留态：其余 8 个（含 `PAUSED`）；
- 状态全部从会话日志折叠，`stateVersion` 当前为 12。

### 5.4 九个工具与拒绝条件

| 工具 | 作用 | 拒绝条件（代码里的 if） |
|---|---|---|
| `coach_plan` | 写入板块/步骤（含合格标准与证据类型） | 计划已受理后再调用（安装分支受控早退除外）；`file`/`command`/`screen` 缺 `check`；`evidence` 与 `check.kind` 不配对；步数超 `maxPlanSteps`；`PAUSED` |
| `coach_check` | 只读取证（路径/目录/文件/白名单命令/截图） | 阶段不对；`stepKey` 不是当前步骤；命令不在白名单；截图未开启/超张数/非 Windows/`sameMachine:false` |
| `coach_verify` | 提交核查结论 | 六条硬前置（见 5.4.1） |
| `coach_advance` | 进入下一步 | 上一步没有「通过」或「跳过」记录 |
| `coach_skip` | 明确跳过 | `INIT` / 确认环境阶段（物理前提不许跳过） |
| `coach_research` | 联网检索并写缓存 | `COMPLETE`/过渡态；宿主 `web` 不可用；`query` 为空 |
| `coach_back` | 回到更早步骤重做 | `INIT`/确认环境/`PLAN`；目标不存在；目标不是更早步骤 |
| `coach_pause` | 暂停/恢复 | `pause` 只在驻留阶段（`COMPLETE` 除外）；`resume` 只在 `PAUSED` |
| `coach_note` | 生成学习记录（预览/保存） | 阶段不对；`save` 无同标题预览或预览后用户没说话；路径越界；只读会话；超预算/图片上限 |

#### 5.4.1 `coach_verify` 的六条硬前置

1. `evidence` 为 `file`/`command`/`screen` 且本步没有 `coach_check` 记录 → 直接失败；
2. `evidence` 为 `none` 时只允许判「无法判断」；
3. `evidence` 为 `user_artifact` 判「通过」却没给工质 → 失败；
4. 同一步重复核查必须引用**新的** `coach_check` 证据（新证据序号大于上一条结论）；
5. `screen`：最近一张截图必须成功且**晚于用户这条反馈**，否则只能判「无法判断」；
6. `user_artifact`：`evidenceRef` 不能指向本会话自己抓的截图。

### 5.5 每轮状态块

- 通过 `ctx.systemPrompt.context()` 注入，`order: 130`（sandbox 110 / approval 115 / delegation 120 之后）。
- 每次请求重新装配，语义是“本快照取代上一份”；不进入历史、不累积。
- 字段：当前阶段/学习工具/工具可用性/可跑命令/当前板块/当前步骤/请执行/合格标准/所需证据/本步失败次数/核查证据/核查结论/用量/位置关系/环境核查/可截图/安装分支/回退记录/进度摘要/支撑等级/记录/暂停位置/降级提示/强制出口/跳过提醒。
- 预算：`maxStateBlockChars`（默认 4000）；超预算按“检索缓存 → 回退/跳过 → 历史证据 → 环境核查/可跑命令/位置关系”裁剪；**当前步骤/请执行/合格标准/核查结论/错误提示永不裁**。
- 状态块里有“只在正文写【核查结果】不算”的明确提示——把“判定必须落盘”摆在模型眼前。

### 5.6 守卫

- `ctx.tools.guard(createCoachGuard(config))`：
  - `write` / `edit` / `apply_patch` → 拒绝，理由要求把步骤给用户；
  - `read` 学习记录完整版 → 拒绝并指向 `-text.md`；
  - `pwsh` / `bash` 不守卫（命令副作用难判定），由人设明确禁止用 shell 代写。
- guard 是单调的：`tools/pre-execute` 之后执行，返回字符串即拒绝，后续监听器不能改回允许。

### 5.7 折叠与恢复

- `projection.js` 用 live `Session.snapshotEvents()` 同步读取；`stateFor(session)` 按 `seq` 缓存。
- `core/reduce.js` 只吃 `tool/call` + `tool/result`，且只吃成功结果（失败调用不推进状态）。
- 不新增事件类型；`stateVersion` 不符时从空状态重折。
- 结果：重启、恢复、fork 后状态仍正确；代价是每次 `seq` 变化重算一次（工具调用量小，可忽略）。

### 5.8 预算与配置

`coach-engine.config` 的主要字段（完整表见 README 第八节）：

| 字段 | 默认 | 作用 |
|---|---|---|
| `failureThreshold` | 3 | 同一步失败到阈值后状态块给出强制出口 |
| `maxPlanSteps` | 12 | 计划最大步数 |
| `allowCommands` | 8 条只读命令 | 命令核查白名单（整串精确匹配；`[]` 关闭） |
| `sameMachine` | true | 远端部署时状态块改写 |
| `readFileMaxChars` / `readFileMaxBytes` | 1200 / 1 MiB | 文件核查回传与读取上限 |
| `maxResearchPerStep` | 3 | 同一步检索上限（失败也计数） |
| `maxStateBlockChars` | 4000 | 状态块预算 |
| `researchContentMaxChars` | 2000 | 存进状态的检索正文上限 |
| `screenshotEnabled` / `screenshotMaxPerStep` | false / 2 | 截图取证总开关与张数 |
| `notesDir` / `noteMax*` | `.coach/notes` / 5 份等 | 学习记录写入边界 |

配置没有 schema 校验（不导出 `Config`，避免宿主包 import），写错静默回落默认值——这是“不许 import 宿主包”的代价，README 明确记录。

> 本机 live 的 `coach-mode-bundle/cordis.patch.yml` 把 `screenshotEnabled` 显式改为 `true`（用户同意截图取证）；随包默认仍是 `false`。两者差异不影响本报告的结构结论。

### 5.9 测试与验收

- 243 个单测（纯核心 + 工具 + 状态块 + 预算 + 守卫 + 解耦）；
- 零宿主依赖装配冒烟（真磁盘 fs、守卫、检索、预算、回退、暂停）；
- 会话日志回放脚本（重折真实会话，查看“每个状态块应该长什么样”）；
- `decoupling.test.js` 扫全包，拦截 `@deepseek-ai/*` import；
- 验收报告记录真实会话 id + 事件 seq。

### 5.10 为什么有效（因果链）

```text
计划表单（goal/action/expected/standard/evidence/check）
  → 把“合格标准”和“取证方式”提前定死
  → coach_check 只做只读取证，拿到真实数据
  → coach_verify 无新证据不能判、判定必须落盘
  → coach_advance 是最后一道闸
  → 状态块每轮把插件事实摆在模型眼前
  → 守卫把“不代做”从嘱咐变成拒绝
```

要点：**模型负责措辞，插件负责事实和合法性。**

### 5.11 已知限制与代价

- `pwsh` / `bash` 未守卫，“不代做”在命令行这一项仍靠提示词；
- 配置无 schema，写错静默回落；
- 状态只做同会话，不跨会话；
- 截图仅 Windows，默认关闭；图片会随历史重复计费；
- 固定格式仍依赖模型遵守（实测漏空行会把字段挤成一行）；
- 按名字守卫是 fail-open 的：宿主新增写工具不会自动覆盖；
- `coach_check` 的读取不受 fs 沙箱写策略影响（读本身不构成边界）；
- preset 不是安全沙箱。

### 5.12 可复用的模式（指导模式可直接借用）

1. **preset 作用域引擎**：只影响选该预设的会话；
2. **状态从日志折叠**：不新增事件类型，重启/恢复/fork 安全；
3. **每轮状态块**：用 `systemPrompt.context()` 放“权威事实”，不放进历史；
4. **工具前置条件**：把阶段/证据/顺序写成 `if`；
5. **guard**：不可逆动作物理拒绝；
6. **输出 render**：工具结果携带“下一步”，减少对记忆的依赖；
7. **预算**：状态块/检索/结果长度都有上限；
8. **纯核心 + 单测 + 回放**：规则可测，改动能验收。

---

## 6. 指导模式现状诊断

### 6.1 现状事实

| 项 | 现状 | 位置 |
|---|---|---|
| 预设声明 | `id: guide`，名称「指导模式」，`order: 5`，31 行声明 | `guide-preset/cordis.patch.yml` |
| persona | 约 465 字符；只写身份、加载 `guide` skill、不执行建议、缺失降级、其它请求当普通助手 | `guide-preset/cordis.patch.yml` |
| 工具面 | 与 `standard` 基本相同（去掉 `plugin-manager` / `plugin-market`）：bash/pwsh、fs、fs-search、jobs、schedule、skill-filesystem + tool-skill、goal、plan-mode、compaction、subagent/workflow、ask-user、todo、web、present | 同上 |
| 自定义工具 | **0 个** | — |
| 状态 | 无；仅聊天历史 | — |
| 判断规则 | 在用户级 `C:\Users\wang\.dsh\skills\guide\SKILL.md`（约 4.3 千字符） | 用户目录，不随插件分发 |
| 与 skills-manager 联动 | manager 读 `SKILL.md` + `disabledSkills.dsh` + `skills-guide/`；UI 深链打开设置 → 技能 | `guide-manager/core.js`、`guide-manager/client.js` |
| 侧边栏会话 | `subagents.startActivation({ provider: 'guide-fork', request: { agentPreset: 'guide' } })`；seed 父会话已完成轮次；首条消息 = 边界句 + 问题 | `guide-panel/index.js` |
| 输出 | 自由文本卡片（阶段/依据/推荐/前置/别做/置信度） | `guide` SKILL.md |
| 度量 | 无 | — |

### 6.2 问题清单（按严重度）

| 编号 | 问题 | 严重度 | 影响 |
|---|---|---|---|
| G1 | 技能名册、分组、启用/停用、项目覆盖没有进入上下文 | 高 | 推荐停用技能、不知道整组停用、遗漏项目覆盖 |
| G2 | 没有状态/决策记录 | 高 | 追问漂移；上次推荐与依据丢失 |
| G3 | 没有输出契约 | 高 | 卡片无法校验、无法回放、无法统计 |
| G4 | persona 说“不执行”，工具面却有完整写权限，且无守卫 | 中高 | 行为张力；不利的指令遵循场景下可能直接代做 |
| G5 | 规则全在散文里 | 高 | 无法保证前置检查、无法拒绝非法阶段 |
| G6 | 没有度量基线 | 高 | 任何 prompt 改动都无法判断好坏 |
| G7 | 依赖用户级 `guide` skill（可能缺失/禁用/被项目覆盖） | 中 | 行为在“有/无/禁用”三种状态下不同 |
| G8 | 没有用户控制面（无 `/guide` 命令） | 中低 | 只能从面板进入；用户无法直接查询名册/状态 |
| G9 | 工具面过宽 | 中 | 目录大、注意力分散；与“只判断”目标不一致 |
| G10 | 预设是 data-only，加机制会改变打包/契约 | 中 | 需要版本与组件表调整 |

### 6.3 根因

1. **把“流程知识”当成“运行时约束”**：SKILL.md 能教模型怎么做，但不能在它做错时拒绝。
2. **把“每次都要的事实”交给模型记忆**：名册、分组、前置、上次推荐，本应由插件计算。
3. **没有“结构化的中间产物”**：没有 plan/route/card 这样的结构，就无法校验、测试、回放。
4. **没有度量**：没有基线，就没有“改进”的定义。

### 6.4 为什么“再加强提示词”无效

- 提示词无法保证**事实正确**：模型不知道 `state.json` 里的分组与禁用列表；
- 提示词无法保证**必然执行**：前置条件、输出格式、阶段顺序都可能被跳过；
- 提示词无法**回放/度量**：自由文本卡片无法自动比对；
- persona 越长，越容易出现“规则互相冲突、注意力被稀释”。

### 6.5 用户的真实痛点：失去方位感（2026-11-25 补充）

用户反馈的实际场景不是“不知道选哪个技能”，而是：提出问题和方案 → 让 AI 细化/检查 → 越走越深 → 作者已经不知道现在在干什么，只能跟着 AI 走。

拆开看是三个缺口：

1. **目标没有被反复锚定**：每一步都在细化，但“这一步服务于哪个目标”没有被说清；
2. **AI 的建议和用户的决定没有分开**：AI 自己决定后继续往前跑，用户没有在分叉点做选择；
3. **“做过了 / 验证过了 / 还差什么”没有被区分**：完成和验证混在一起，用户无法判断当前状态。

因此 V1 把“项目简报 + 决策记录 + 一个下一步”放在第一位；技能选择是下游。详见 §7.12 和 [V1 规格](GUIDE-PROJECT-TEMPLATE.md)。

---

## 7. 演进蓝图

> **2026-11-25 修订**：§7.2–7.11 记录的是机制调研阶段的方案（名册/路由/卡片）；V1 已改为“项目陪同者”方向。路线图 7.10 已重写，新方案摘要见 7.12，完整规格见 [GUIDE-PROJECT-TEMPLATE.md](GUIDE-PROJECT-TEMPLATE.md)。旧工具契约保留作为参考，不代表 V1 范围。

### 7.1 设计原则

1. **薄 persona，厚机制**：身份与边界留在 persona；事实、流程、约束下沉。
2. **把能写成 `if` 的写成 `if`**：阶段、名册、前置、证据、次数、预算。
3. **事实由插件计算，措辞由模型负责**。
4. **先度量，再改规则**。
5. **小步上线**：每个阶段都能独立验收、独立回退。

### 7.2 目标架构

```text
preset-guide（现有）
├── persona.prefix            收短：身份、边界、工具使用说明
├── guide-engine              新增：preset 作用域插件（只影响指导会话）
│   ├── 状态块                systemPrompt.context()
│   ├── guide_roster          技能名册/分组/启用状态（只读）
│   ├── guide_preflight       前置取证（tracker/GLOSSARY/ADR/.scratch/git）
│   ├── guide_route           确定性路由（决策树 + 名册过滤）
│   ├── guide_card            结构化卡片（落盘 + UI）
│   ├── guide_mode            建议/执行模式 + guard
│   └── 命令面                /guide、/guide groups、/guide status
├── 现有工具面                按模式裁剪（advise 模式隐藏写工具）
└── guide skill               降级为“无引擎时的兜底流程”或“详细手册”
```

### 7.3 组件职责

| 组件 | 职责 | 不负责 |
|---|---|---|
| `guide-preset` | 预设声明 + persona + 挂引擎行 | 运行时逻辑 |
| `guide-engine`（新） | 状态块、工具、守卫、命令、折叠/状态 | 面板 UI、安装事务 |
| `guide-panel` | 创建子会话、容量/归档、打开对话页 | 判断质量本身 |
| `guide-manager` | 安装/升级/状态检查、技能状态展示 | 技能名册的运行时读取 |
| skills-manager | 技能与分组数据的唯一写入方 | 被指导模式写入 |

### 7.4 工具契约（草案）

#### 7.4.1 `guide_roster`

```jsonc
{
  "group": "string?",         // 只返回某一组
  "includeDisabled": "boolean?" // 默认 false
}
```

输出（示意）：

```json
{
  "groups": [
    { "id": "a7c1ee3c6db5455c", "name": "00-core", "members": ["grilling", "tdd"], "disabledMembers": [] },
    { "id": "d5338612b8f68fc9", "name": "90-alt-superpowers", "members": ["brainstorming"], "disabledMembers": ["brainstorming"] }
  ],
  "ungrouped": ["guide", "dsh-toolchain"],
  "disabled": ["brainstorming"],
  "provenance": { "source": "state.json", "version": 1, "readAt": "..." },
  "warnings": ["categoryMembers 引用了不存在的技能：foo"]
}
```

约束：

- 组本身没有启停字段；`disabledMembers` 由 `disabledSkills` 派生，整组停用 = 全部成员都在停用列表里（与 skills-manager 的“分类级一键启停 = 逐个写入”一致）；
- 只读 `state.json` 与技能目录；不写；
- 容忍 schema 漂移：缺字段按空处理并给 `warnings`；
- 缓存按文件 mtime/size；单次输出有长度上限（建议 ≤ 4 KB）。

#### 7.4.2 `guide_preflight`

输入：`{ paths?: string[], fixedPoint?: string }`。

输出：tracker 文档存在性、`GLOSSARY.md`/`docs/adr`/`.scratch`、git 状态、项目级技能覆盖、`fixedPoint` 解析结果。

约束：只读；不猜路径；解析不了要写“未知”。

#### 7.4.3 `guide_route`

输入：

```jsonc
{
  "stage": "想法|澄清|规格|实现|审查|交付|故障|边界",
  "situation": "string",
  "evidence": ["string"],
  "constraints": ["string?"]
}
```

输出：

```json
{
  "recommended": { "skill": "diagnosing-bugs", "command": "/diagnosing-bugs", "reason": "...", "confidence": "高|中|低" },
  "alternatives": [{ "skill": "research", "reason": "..." }],
  "preconditions": ["..."],
  "avoid": ["..."],
  "unknowns": ["..."]
}
```

约束：

- 纯函数路由表（代码常量），不调用模型；
- 未知阶段/技能直接拒绝；
- 无证据不得给「高」；`confidence` 规则写进代码；
- 名册过滤：停用/不存在的技能不能被推荐。

#### 7.4.4 `guide_card`

输入：`{ stage, evidence[], recommendation, preconditions[], avoid[], confidence }`。

输出：结构化卡片 + 可复制文本；写入工具结果 meta（决策记录）。

约束：

- `recommendation` 必须来自 `guide_route` 的候选（或显式说明为何不用）；
- `preconditions` 必须来自 `guide_preflight`/`guide_roster` 的事实（或标“未验证”）；
- 渲染固定 6 段 + 可选行。

#### 7.4.5 `guide_mode`

输入：`{ mode: "advise" | "execute" }`。

约束：

- `advise`：guard 拒绝 `write`/`edit`/`apply_patch`；建议用 `restrict` 隐藏 shell；
- 切换需要用户确认（`ask_user_question` 或面板按钮）；
- 模式写入会话日志（可折叠），不新增事件类型。

### 7.5 状态块字段（草案）

```text
【指导模式】mode=advise
【技能名册】37 skills / 6 groups；停用组：90-alt-superpowers（7）；项目覆盖：无
【上次推荐】/diagnosing-bugs（置信度 中，seq 42）；状态：未采纳
【前置】docs/agents 缺失；GLOSSARY.md 缺失；git 干净
【取证预算】本会话已用 3/8
【可用工具】guide_roster / guide_preflight / guide_route / guide_card
```

预算建议 2–4 KB；裁顺序：名册摘要 → 上次推荐 → 前置 → 核心行永不裁。

### 7.6 命令面

| 命令 | 作用 | 备注 |
|---|---|---|
| `/guide` | 用当前上下文进入路由 | 可带一句处境 |
| `/guide groups` | 打印分组/停用/未分组 | 用户可见，不进模型消息 |
| `/guide status` | 当前模式、上次推荐、预算 | 便于排障 |
| `/guide advise` / `/guide execute` | 切换模式 | 需确认 |

命令按 agent 限定（挂载在 preset 作用域），只对指导会话生效。

### 7.7 守卫与模式

| 模式 | 工具面 | 守卫 | 适用 |
|---|---|---|---|
| `advise` | 只读工具 + 指导工具 | `write`/`edit`/`apply_patch` 拒绝；建议 `restrict` 隐藏 shell | 只想听建议 |
| `execute` | 现有工具面 | 无额外限制 | 用户明确要求执行 |

短中期建议：一个 preset + `guide_mode`；如果“建议模式”必须物理只读，则拆两个 preset（`guide` / `guide-exec`），由面板选择。

### 7.8 skills 分组读取规范

数据源优先级：

1. `<DSH_HOME>/skills-manager/state.json`（只读；运行时真相）；
2. 技能目录 frontmatter（补全未分组、项目覆盖、描述）；
3. `skills-guide/`（仅兜底/人读，不参与判定）。

合并规则：

```text
categories[source]      → 组 id/name
categoryMembers[source] → 技能 → 组
categoryOrder[source]   → 组内顺序；"" = 未分组
disabledSkills[source]  → 停用
enabledSkills[source]   → 显式启用
sources[source]         → 来源开关
```

容错：

- 文件缺失/不可读 → `provenance: missing`，名册为空，明确告知；
- schema 版本未知 → 只读已知字段，给 warning；
- 成员引用不存在的技能 → 忽略并记 warning；
- 不写回，不修复，不迁移。

> 不要在 persona 里放名册；不要在 skill 里硬编码组名；不要读 `skills-guide` 当运行时真相。

### 7.9 打包与版本

三种形态，按成本从低到高：

| 形态 | 做法 | 优点 | 代价 |
|---|---|---|---|
| A. 同包 subpath | `guide-preset` 增加 `engine.js` + `exports["./engine"]`；preset 行引用 `@local/dsh-guide-preset/engine` | 不新增包；安装形态不变 | `guide-preset` 不再是 data-only；产物校验/契约要改 |
| B. 独立组件包 | 新增 `@local/dsh-guide-engine`，preset 行引用它 | 职责清晰；可独立版本 | manager 组件表/发布清单/安装事务都要加一项 |
| C. Host 侧（panel） | 逻辑放 `guide-panel`，按会话判断 | 不加 preset 行 | 工具 schema 会泄漏到非指导会话，除非做投影/限制；不推荐 |

硬约束（来自教练模式的踩坑）：

- **preset 作用域内的 `.js` 不得 import `@deepseek-ai/*`**；工具定义自己写；
- 只用 `ctx.tools.register` / `ctx.tools.guard` / `ctx.systemPrompt.context` / `ctx.commands.register` 这些服务面；
- 配置不导出 `Config` schema 时，自己归一化并容忍错误值；
- 新增 preset 行后，既有会话冷恢复会用**当前定义**重新挂载；要版本化、要测试。

### 7.10 路线图（2026-11-25 重写）

#### P0：项目简报与协议（当前）

- 冻结 `.guide/PROJECT.md` 模板与 JSON schema；
- 冻结多写者合并算法（版本 + 读改写 + 字段级合并）；
- 冻结 4 个工具契约（`guide_brief` / `guide_next` / `guide_prepare` / `guide_update`）；
- 用本项目做一次手工简报，验证字段是否够用。

退出标准：模板能描述“目标 / 现在 / 工作项 / 决策 / 未决 / 下一步 / 依据”，且主会话/指导会话都能按协议读写。

#### P1：`guide_brief` + `guide_next` + 状态块

- 实现 `guide_brief`（read / refresh / init）和 `guide_next`；
- 每轮状态块（项目、现在、下一步、依据、技能、未决）；
- 纯核心 + 单测：parse / validate / merge / next / freshness；
- 验收：用户能看懂“现在在哪、下一步为什么”。

#### P2：`guide_prepare` + `guide_update`

- `guide_prepare`：技能三档（auto / consent / user）、`/name` 命令、同意加载；
- `guide_update`：证据、决策、verified、未决、新增工作项（用户确认）；
- 技能加载观测（`tool/call skill` + 用户 `/name`）与预算；
- 验收：手动技能准备、完成回看、并发写。

#### P3：主会话联动与体验

- 主会话读 `PROJECT.md`（通过 `guide` skill 或用户指令）；
- 新线程刷新策略（比较线程创建时间与 `observedThrough`；`evidenceCheckedAt` 只表示证据核对时间）；
- `LOG.md` 与 git 策略；
- **不在 V1 做**：面板摘要、父会话实时同步、自动执行高影响技能。

### 7.11 验收指标（建议）

| 指标 | 定义 | 建议目标（先测基线再定） |
|---|---|---|
| 简报完整性 | 目标/现在/已完成/已验证/未决/下一步/依据是否齐全 | 100% |
| 依据新鲜度 | `stale` 是否有原因、是否在推荐前刷新 | 100% |
| 决策可追溯 | 关键决策是否有 `decidedBy` 和理由 | 100% |
| 下一步可解释 | 是否说明“为什么是它”和完成标准 | 100% |
| 技能误用 | 推荐不可用/停用技能，或把手动技能说成已执行 | 0 |
| 用户方位感（人工） | 3–5 轮后用户能否说清“在做什么、为什么、下一步、要决定什么” | 人工 rubric |
| 状态块大小 | 字符 | ≤ 2 KB |

---

### 7.12 V1 修订：项目陪同者（2026-11-25）

**定位**：帮助不熟悉软件开发的人看懂项目、决定下一步，并把下一步变成 AI 能执行的具体任务。不是“技能推荐器”。

**共享记忆**：`.guide/PROJECT.md`，一个项目一份；人读摘要 + `<!-- guide-state -->` JSON 块。JSON 是机器真相；不设单写者；版本号 + 读改写 + 字段级合并；主会话/指导会话都可写。

**刷新**：V1 **不读父会话后续轮次**。用户在新需求点新开指导线程；新线程继承父会话最新完成轮次 + 读取项目文件。代价是旧线程自己的对话不继承，所以决策/未决/证据必须及时写进项目文件。

**四个工具**：

| 工具 | 作用 |
|---|---|
| `guide_brief` | 读取/刷新/初始化项目简报；返回目标、现在、工作项、决策、未决、下一步、依据新鲜度 |
| `guide_next` | 从现有工作项/未决项中选**一个**下一步；给理由、完成标准、需要用户决定什么；不能新增工作项 |
| `guide_prepare` | 查实际可用技能；生成任务/`/name` 命令；`auto` 可直接加载、`consent` 需用户同意、`user` 只准备命令 |
| `guide_update` | 更新工作项状态/证据/verified/决策/未决/焦点；新增工作项必须用户确认 |

**技能三档**：

- `auto`：`modelInvocable=true`，指导可直接加载；有每工作项/每线程预算；
- `consent`：手动但低影响（如 `grill-me`），指导先问，用户同意后加载；
- `user`：高影响/写文档/写代码（如 `to-spec`、`to-tickets`、`wayfinder`、`implement*`、`grill-with-docs`），指导只生成 `/name + 具体需求`。

**资格优先的下一步（2026-11-25 修正）**：先判断是否属于当前目标、前置是否满足、现在能否行动、做完能解决什么；“阻塞 → 未知 → 未验证”只是 eligible 集合内的排序参考。阻塞/暂缓/未来未知进 `waiting`；前置未满足/范围外/已验证进 `skipped`；有本地可行动工作时，不反复推荐阻塞项。

**技能权限与任务授权分开（2026-11-25 修正）**：分别判断技能是否存在/启用、`modelInvocable/userInvocable`、任务适合度 `fit`、工作项 `authorization`。任务授权不等于技能同意；`consent` 的同意范围要明确（本次/standing）；高影响清单优先于 frontmatter；副作用只认 `write|execute`。

**技能事件分阶段**：`recommended` / `prepared` / `requested` / `loaded` / `executed` / `verified` / `failed`；`requested` 不等于 `loaded`，`loaded` 不等于 `executed`；`executed/verified` 需证据。

**冷启动与结束判定（2026-11-25 评审）**：没有工作项时先澄清/拆解；扩大范围需确认，已授权父工作项内的普通拆分不需逐项确认；没有 eligible 时区分 `needsSetup` / `needsConditions` / `paused` / `conclude`，前置未满足和暂缓都不能当结束。

**依据覆盖**：`updatedAt`（保存）/ `observedThrough`（实际读到的会话/轮次/文件）/ `evidenceCheckedAt`（证据核对）分开；保存时间不能冒充掌握最新进展。

**合并不等于正确**：冲突保持 `open`；受影响的工作项标 `needs-review`；完成标准变化让旧验证失效；文件没有变化不等于验证通过。

**不做**：面板摘要 UI、父会话实时同步、插件内部存储、自动执行高影响技能、重写现有技能的专业方法。

**完整字段、校验、合并算法、工具输入输出、验收场景**见 [项目简报与指导引擎 V1 规格](GUIDE-PROJECT-TEMPLATE.md)；八步流程见 [指导流程 V1](GUIDE-FLOW.md)。

---

## 8. 决策记录（待确认）

| 编号 | 决策 | 选项 | 建议 | 状态 |
|---|---|---|---|---|
| D1 | 引擎放哪 | preset 作用域 / Host 侧 | preset 作用域 | 待确认 |
| D2 | 打包形态 | A 同包 subpath / B 独立组件 | 先 A 验证，稳定后评估 B | 待确认 |
| D3 | 建议模式是否硬只读 | 软提示 / guard / 不挂载 | guard（write/edit/apply_patch）；shell 用 restrict | 待确认 |
| D4 | 一个 preset + mode，还是两个 preset | 一个 / 两个 | 短中期一个 + mode；硬只读诉求强时拆两个 | 待确认 |
| D5 | 路由表放哪 | 代码常量 / skill 文档 | 代码常量；skill 只做解释与兜底 | 待确认 |
| D6 | 分组数据源 | state.json / HTTP / skills-guide | state.json 只读为主；HTTP 仅 UI；skills-guide 兜底 | 待确认 |
| D7 | 卡片字段 | 6 段 / 可扩展 | 6 段 + 可选行（随后/备选/边界/一句话） | 待确认 |
| D8 | 是否记录决策 | 不记录 / 工具结果 meta / 新事件 | 工具结果 meta（不新增事件类型） | 待确认 |
| D9 | 评测口径 | 人工 / 回放 / LLM 评审 | 回放 + 人工抽样；LLM 只做辅助 | 待确认 |
| D10 | 版本与契约 | 保持 contract 1 / 升 2 | 引擎上线时升 contract，写迁移说明 | 待确认 |

### 8.1 2026-11-25 修订后的决策

| 编号 | 决策 | 结论 | 状态 |
|---|---|---|---|
| D11 | 项目进度存储 | `.guide/PROJECT.md`（人读摘要 + JSON 块）；一个项目一份；不建插件内部存储 | **已定** |
| D12 | 多写者 | 不设单写者；版本号 + `replaceIfVersion` + 字段级合并；冲突记 `conflicts[]` | **已定** |
| D13 | 父会话刷新 | V1 不读父会话；新开指导线程 + 读项目文件；旧线程对话不继承 | **已定** |
| D14 | 面板摘要 | V1 不做 | **已定** |
| D15 | 技能分档 | `auto` / `consent` / `user` 三档；高影响手动；另分 availability / fit / authorization | 待确认清单 |
| D16 | 主会话读写 | 读：直接读文件；写：按协议读改写，或只追加 `LOG.md` | 待确认 |
| D17 | `guide` skill 归属 | V1 用户级；随插件发布后续评估 | 待确认 |
| D18 | 技能状态记录 | 分阶段：recommended / prepared / requested / loaded / executed / verified / failed；requested ≠ loaded | **已定（2026-11-25 修正）** |
| D19 | 下一步选择 | 先资格过滤（目标关联/前置/可行动/未知相关性）；排序只作参考 | **已定（2026-11-25 修正）** |
| D20 | 合并与不确定性 | 冲突保持 open；done/verified 冲突或完成标准变化标 `needs-review` | **已定（2026-11-25 修正）** |
| D21 | 流程层 | 八步流程写进文档 + guide skill/persona；不新增接口；复用现有技能 | **已定（2026-11-25 修正）** |
| D22 | 冷启动与拆分 | 无工作项先澄清/拆解；扩大范围需确认，已授权父工作项内拆分不需逐项确认 | **已定（2026-11-25 评审）** |
| D23 | 依据覆盖 | `updatedAt` / `observedThrough` / `evidenceCheckedAt` 分开；保存时间不冒充覆盖 | **已定（2026-11-25 评审）** |
| D24 | 无 eligible 判定 | 区分 `needsSetup` / `needsConditions` / `paused` / `conclude` | **已定（2026-11-25 评审）** |
| D25 | 技能分档边界 | 高影响清单优先；技能同意与任务授权分开；副作用只认 write/execute | **已定（2026-11-25 评审）** |

> 旧决策状态：D1（引擎在 preset 作用域）、D2（打包形态）、D10（契约版本）仍有效；D5（路由表）、D7（卡片字段）、D8（决策记录方式）被 §7.12 取代；D3/D4（模式/守卫）、D6（分组数据源）降为后续。

---

## 9. 风险与未决问题

| 编号 | 风险/问题 | 缓解 |
|---|---|---|
| R1 | `state.json` 是 skills-manager 私有 schema，可能变 | 只读已知字段；容错 + warning；不写；以 provenance 标明 |
| R2 | 路由表固化后可能过时 | 版本化 + 单测 + 定期回放；skill 作为补充 |
| R3 | preset 加 JS 后安装/契约复杂度上升 | 先形态 A；contract 版本化；manager 组件表同步 |
| R4 | 守卫/restrict 漏掉新工具（fail-open） | 按类别守卫 + restrict 白名单；测试覆盖已知写入口 |
| R5 | 评测成本高 | 先小样本（20–30 条）；只测关键指标 |
| R6 | 模型仍可能跳过工具直接输出 | 卡片只能由工具产出 + 状态块提示 + 面板校验；必要时拒绝纯文本卡片 |
| R7 | `guide` skill 与引擎规则重复/冲突 | 明确“引擎优先，skill 解释/兜底”；skill 里删掉可执行规则 |
| R8 | 多版本共存（旧会话/新引擎） | stateVersion + 折叠；旧会话按当前定义挂载，测试覆盖 |
| R9 | 中文/英文混用导致格式漂移 | 卡片字段固定在 schema；文案由 render 产出，不靠模型拼 |
| R10 | 过度机制化导致“僵硬” | 保留回退/暂停/跳过/模式/命令；固定格式只约束输出，不约束探索 |

未决问题：

1. `guide_route` 的候选集要不要包含“普通对话/不推荐技能”？
2. 决策记录是否需要跨会话（当前教练模式不做）？
3. 面板是否需要展示名册/路由历史？
4. 是否要把 `skills-guide` 的组级路由并入代码路由表，还是保持文档独立？

---

## 10. 附录

### A. 预设行清单（本机当前状态）

> 按顶层行归并；组内子行用 `组/子行` 表示。行数为 YAML 中 `- id:` 条目数（含 `preset-*` 行与 group 行）。`disabled` 为声明值。

**standard**（33 行）：`persona`、`agent-instructions`、`time-context`、`tool-bash`、`tool-pwsh`、`tool-fs`、`tool-fs-search`、`tool-jobs`、`tool-schedule`、`skill-filesystem`、`tool-skill`、`command-goal`、`tool-goal`、`planning/plan-mode`、`compaction/{compaction-basic,command-compact,tool-result-pruner}`、`delegation/{tool-subagent-control,tool-subagent-list-agents,tool-subagent,tool-subagent-fork,workflow-ptc,tool-workflow}`、`tool-ask-user`、`tool-todo`、`tool-web`、`present`、`tool-plugin-manager`(disabled)、`tool-plugin-market`(disabled)。

**ptc**（34 行）：同 standard，另有 `tool-presentation`（`dsh-agent-tool-presentation` `mode: ptc`）；`workflow-ptc` 与 `tool-workflow` 为 disabled。

**minimal**（12 行）：`persona`（complete + 无运行时上下文）、`tool-fs`（read/write/edit=false，readImage=true）、`compaction/{compaction-basic,command-compact}`、`persistent-shell/{pty,terminal-bash,persistent-bash,terminal-pwsh,persistent-pwsh}`。

**cordis**（34 行）：同 standard，另有 `tool-cordis`；`skill-filesystem` 配置 `customSkillDirs` 指向随包技能；`tool-plugin-manager` / `tool-plugin-market` 在 `profileContext` 存在时启用。

**guide（现状，31 行）**：同 standard 去掉 `tool-plugin-manager`、`tool-plugin-market`；`persona` 为指导人设；无自定义引擎行。

**coach（13 行）**：`persona`、`coach-engine`（`@local/coach-mode`）、`tool-ask-user`、`tool-fs`、`tool-fs-search`、`tool-web`、`tool-pwsh`、`tool-bash`、`compaction/{compaction-basic,command-compact,tool-result-pruner}`。

### B. 教练模式配置项（摘要）

见 `coach-mode-bundle/README.md` 第八节；本报告只保留与“机制设计”相关的项：`failureThreshold`、`maxPlanSteps`、`allowCommands`、`sameMachine`、`maxResearchPerStep`、`maxStateBlockChars`、`screenshotEnabled`、`screenshotMaxPerStep`、`notesDir` 与 `noteMax*`。

### C. 文件地图

**本仓库**

| 内容 | 位置 |
|---|---|
| 预设声明与 persona | `guide-preset/cordis.patch.yml` |
| 预设包元数据（bundle、externalSkills） | `guide-preset/package.json` |
| 子会话创建、seed、preset 传递 | `guide-panel/index.js`（preamble、GuideForkProvider、startThread） |
| 面板 UI、打开对话页、legacy | `guide-panel/client.js` |
| 身份判定（不看 preset） | `guide-shield/identity.js` |
| manager 组件表 / preset locked | `guide-manager/core.js` |
| guide skill 状态读取 | `guide-manager/core.js`（`readSkillsState` 等） |
| manager 的 skills.manager、external 行 | `guide-manager/index.js` |
| 技能卡与深链 | `guide-manager/client.js` |
| sidebar 过滤与专区 | `guide-sidebar-adapter/core.js`、`client.js` |
| V1 规格（模板/校验/合并/工具契约） | `docs/GUIDE-PROJECT-TEMPLATE.md` |
| 指导流程 V1（八步流程） | `docs/GUIDE-FLOW.md` |

**DSH 内置（`app.asar`）**

| 内容 | 包/文件 |
|---|---|
| 四个默认预设 | `@deepseek-ai/dsh-web-app/presets/{standard,ptc,minimal,cordis}.patch.yml` |
| 默认值 | `@deepseek-ai/dsh-web-app/cordis.patch.yml`（`agent-preset-registry default: standard`） |
| 预设注册/挂载/恢复 | `@deepseek-ai/dsh-agent-preset`、`@deepseek-ai/dsh-agent-preset-registry` |
| 子会话 preset 能力闸门 | `@deepseek-ai/dsh-subagent` |
| 工具策略 | `@deepseek-ai/dsh-tools` |
| plan mode | `@deepseek-ai/dsh-plan-mode` |
| 命令注册 | `@deepseek-ai/dsh-commands` |
| goal | `@deepseek-ai/dsh-tool-goal` |
| 技能 | `@deepseek-ai/dsh-skill-filesystem`、`@deepseek-ai/dsh-tool-skill` |
| 插件安装 | `@deepseek-ai/dsh-plugin-manager` |
| PTC 呈现 | `@deepseek-ai/dsh-agent-tool-presentation` |

**教练模式**

| 内容 | 位置 |
|---|---|
| 声明与 persona | `coach-mode-bundle/cordis.patch.yml` |
| 引擎入口 | `coach-mode-bundle/index.js` |
| 状态块注入、守卫、折叠 | `inject.js`、`guard.js`、`projection.js` |
| 状态机与判定 | `core/machine.js`、`core/verify.js`、`core/plan.js`、`core/skip.js`、`core/back.js`、`core/pause.js` |
| 渲染与预算 | `core/render.js`、`core/summary.js`、`core/support.js` |
| 工具 | `tools/coach-*.js`、`tools/define-tool.js` |
| 设计与限制 | `README.md`（第一、五、七、十、十一节） |

**本机技能数据**

| 内容 | 位置 |
|---|---|
| guide skill | `C:\Users\wang\.dsh\skills\guide\SKILL.md` |
| 技能状态（分组/禁用） | `C:\Users\wang\.dsh\skills-manager\state.json` |
| 路由文档（人读快照） | `C:\Users\wang\.dsh\skills-guide\` |
| skills-manager 包 | `C:\Users\wang\.dsh\profiles\desktop\node_modules\@michengai\dsh-skills-manager\` |

### D. 术语表

见 1.4。

### E. 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-11-25 | 首版：DSH 默认预设解剖、机制清单、教练模式案例、指导模式诊断与蓝图、决策记录 |
| v1.1 | 2026-11-25 | V1 方向修订为“项目陪同者”：新增 §6.5 方位感痛点、§7.12 V1 摘要、重写 §7.10 路线图与 §7.11 指标、新增 §8.1 修订决策；新增 [V1 规格](GUIDE-PROJECT-TEMPLATE.md) |
| v1.2 | 2026-11-25 | 三处规则修正：资格优先的下一步、技能权限/适合度/授权分开、合并保留 `needs-review`；新增 [指导流程 V1](GUIDE-FLOW.md) 与 D19–D21 |
| v1.3 | 2026-11-25 | 评审修正：冷启动/拆分确认边界、`observedThrough` 依据覆盖、`needsSetup/needsConditions/paused/conclude`、技能清单优先级/同意范围/授权范围、`requested/failed` 事件 |

### F. 如何刷新本报告

1. **DSH 内部文档**：`app.asar` 结构变化时，用 Node 读取 asar header 并解出目标文件（header 后 16 字节起为 JSON 索引，文件数据从 `16 + headerSize` 开始）。重点核对：四个预设 YAML、`dsh-tools`、`dsh-plan-mode`、`dsh-commands`、`dsh-subagent` 的能力闸门。
2. **教练模式**：优先读 `coach-mode-bundle/README.md` 的“已知限制”与“改哪里”两节；源码行号会随版本漂移，用函数名/文件名做锚点。
3. **指导模式**：核对 `guide-preset/cordis.patch.yml` 的行集合、`guide-panel/index.js` 的 `startThread`、`guide-manager/core.js` 的 `readSkillsState`。
4. **技能数据**：读 `skills-manager/state.json` 的 `categories` / `categoryMembers` / `categoryOrder` / `disabledSkills`；不要手工编辑。
5. 更新第 6–8 节时同步本表 changelog，并在第 8 节记录决策状态变化。

### G. V1 验收基线（待填，P0/P1 产出）

> 本节由真实会话填充；在填写之前不要根据“感觉”调整简报或路由规则。

| 日期 | 样本数 | 简报完整性 | 依据新鲜度 | 决策可追溯 | 下一步可解释 | 用户方位感（人工） | 备注 |
|---|---|---|---|---|---|---|---|
| 待填 | | | | | | | |

失败样本表（建议每条一行）：

| 会话/序号 | 用户处境 | 期望结果（简报/下一步/技能/验证） | 实际结果 | 失败类型（简报/依据/决策/技能/验证/其它） | 备注 |
|---|---|---|---|---|---|
| | | | | | |

> 旧版 top-1 技能命中率指标保留在 §7.11 的历史方案中；V1 不再把“技能推荐准确率”作为主指标。
