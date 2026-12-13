# Design

## Context

见 `proposal.md` 的 Why。当前约束：

- DSH `0.2.2-rc.5` 的 `ctx.skills.list()` 返回 `path?`、`name`、`description`、`whenToUse?`、`invocation`、`source`、`provider`、`resourceBase?`；`ctx.skills.get()` 返回同一 summary 加 `content`。DSH 不做效果/适配元数据，也没有自动预选。
- `get()` 每次重新读取正文；正文是去掉 frontmatter 并 `trim()` 后的 provider 输出。BMAD provider 还会把 `{project-root}` 改写成安装/工作区绝对路径，因此“文件字节哈希”不能作为通用身份。
- 指南 preset 的 `guide_prepare` 当前只把 `name/description/path/invocation` 投影给模型，且未知模型可见技能默认 `auto`（`guide-engine/core/skill-policy.js` 的 `permissionOf` 兜底）。
- 指导会话没有子代理/workflow/后台入口；`plan` 只允许写 `openspec/` 与 `_bmad-output/`，shell 与测试属 `execute`。

## Goals / Non-Goals

**Goals:**

- 只对 auto 候选维护一张可人工复核的小效果表（19 个条目），不维护用户手动技能。
- 自动加载必须同时满足：已审查身份、`modelInvocable`、fit 不为 poor、当前工作项授权级别满足技能要求。
- 未知效果、同名覆盖、pending 技能默认失败关闭；用户 `/name` 保持逃生门。
- 省略 `skillName` 时只返回 1–3 个按任务适配排序的候选。
- 拒绝和失败都返回可继续的 fallback，同一轮次不重试。

**Non-Goals:**

- 不新增宿主协议字段、不注册第二套技能目录、不解析用户 `/name`。
- 不引入按工作项限时信任，不让 `fit`/`sideEffect`/技能正文产生授权。
- 不覆盖用户手动技能（`userInvocable` 且模型不可见）——它们不进入 auto 表。
- 不把效果表做成五维全手工清单：来源、调用声明、正文加载和去重仍由 DSH 提供。

## Decisions

### D1 副作用技能按“已授权模式”放行，而不是一律降级为 `/name`

`mode` 为技能要求的最低授权级别：

| 要求 | 含义 | 典型技能 |
|---|---|---|
| `discuss` | 只读方法，任何模式可自动加载 | `codebase-design` |
| `plan` | 产出规划/研究/评审材料；写入落在 `openspec/` 或 `_bmad-output/`，或只读评审 | `research`、`grilling`、`domain-modeling`、`openspec-propose`、`openspec-explore`、`openspec-update-change`、`code-review`、`bmad-prd` 等 |
| `execute` | 需要改源码/测试、跑命令或改仓库指令文件 | `tdd`、`diagnosing-bugs`、`verification-before-completion`、`bmad-qa-generate-e2e-tests`、`bmad-project-context` |

`classifySkill` 比较 `MODES.indexOf(currentMode)` 与 `MODES.indexOf(requiredMode)`。未满足时返回 `authorization-required`，不调用 `ctx.skills.get()`，并返回任务文本与“发送 `/guide-mode plan|execute <工作项>`”的降级路径。选择它而不是“副作用一律 consent”的原因：W1/W2 已经把 plan/execute 作为用户可撤销的工作项授权，副作用技能在用户已授权的范围内自动选中有实际价值；选择它而不是“效果只做展示”的原因：discuss 下不应仅凭名字自动加载会写文件/跑命令的方法。

效果类别（`effects[]`）仍完整记录，供审查和候选展示；`mode` 是审查结论，不是机械取 `effects` 的最大值——例如 BMAD 会 `uv run` 辅助脚本，但产物属于 `_bmad-output/` 的规划材料，仍按 `plan` 审查（`bmad-project-context` 因改 `AGENTS.md` 单独定为 `execute`）。

### D2 身份 = 审查来源（source）+ 可选 provider；只有插件自带技能附内容哈希

用户技能经 `dsh-skills-manager` 的 `dsh-skills-manager-external` 或内置 filesystem provider 出现，`source` 为 `user-dsh`/`user-agents`；BMAD 为 `bundled` + provider `bmad`；OpenSpec 为 `bundled` + provider `guide-openspec`。效果表记录审查时允许的来源集合和提供方集合：

- 用户技能：来源 `['user-dsh','user-agents']`，provider `['dsh-skills-manager-external','filesystem']`（两种已审查的承载方式）。
- BMAD：来源 `['bundled']`，provider `['bmad']`。
- OpenSpec：来源 `['bundled']`，provider `['guide-openspec']`。

同名技能若从 `project-dsh`/`project-agents`、其它 provider 或未知第三方 provider 出现，身份不匹配 → `consent`，用户必须 `/name`。这覆盖“同名覆盖”的默认失败关闭，也避免第三方 provider 只伪造 `source` 标签就通过审查。

不在通用条目上钉内容哈希：`get()` 返回的是 provider 处理后的正文（去 frontmatter、`trim()`，BMAD 还会改写路径），文件字节哈希不可移植且会在换工作区时误报。OpenSpec 三件技能的正文由本包固定、provider 也不改写，因此附 `sha256` 作为“审查版本”校验：加载后哈希不符 → `review-required`，不返回正文。将来宿主若暴露稳定正文哈希，可把同一字段扩展到更多条目。

### D3 未知、pending、覆盖统一失败关闭为 `consent`

- 不在效果表的模型可调用技能 → `consent`（不是 `auto`）。用户 `/name` 后宿主记录 `skillInvocation`，`guide_prepare` 才允许加载。
- `PENDING_SKILLS`（`executing-plans`、`subagent-driven-development`、`brainstorming`、`teach`）→ `consent`，保留 `review: true`。
- 身份/来源不匹配 → `consent`，理由写明审查来源与实际来源。
- 仅 `userInvocable` 的技能 → `user`，只生成 `/name`。
- 不可用/禁用 → `unavailable`，直接返回 fallback，不重试。

### D4 适配预选只做“候选排序”，不做权限

从工作项标题、why、完成标准、验收条目和 `context` 文本推断标签（explain / research / review / plan / test / implement / verify），与效果表 `fit` 求交集打分，最多返回 3 个候选；没有命中时返回少量通用候选并标注“无强匹配”，连通用候选都没有时返回空并说明。候选只展示 reviewed 条目；未审查技能不进入候选，只在消息里说明数量。模型传入的 `fit` 仍只用于“poor 拒绝”和排序提示，不能把 `consent`/`user` 变成 `auto`。

### D5 每轮一次、fallback、`/name` 逃生门

- `runtime` 投影增加 `turnSeq`（真实用户消息与 `/name` 注入更新）和 `userSkillSeq`；`guide_prepare` 用 `session + turnSeq + 授权状态 + skill` 记录已尝试的 load。同一轮次再次 load 同一技能直接返回 `fallback`，不再调用 `get()`。
- 只有在会阻止加载或实际调用 `get()` 时记录尝试；`action=prepare` 不记录，允许先准备再加载。
- 所有拒绝/失败返回 `task`（真实任务文本）和 `fallback`（继续只读推理的步骤），不循环、不伪造加载成功。
- 用户 `/name` 是新的一轮输入 → `turnSeq` 变化；但它只是**当轮**逃生门：`userStarted` 要求 `userSkillSeq === turnSeq`，下一轮的用户消息会让它失效。`/name` 也不能绕过同名覆盖审查——`identity === 'override'` 时即使 `userStarted` 也失败关闭；宿主已经注入的正文由宿主策略负责，插件不会声称自己审查过它。
- 模型唯一可调用的高影响技能（`USER_SKILLS` 但 `userInvocable: false`）返回 `unavailable`，不再沿用旧的 “auto + review” 回退。

### D6 复用宿主，不重写技能子系统

`guide_prepare` 继续只调用 `ctx.skills.list(lookup)` / `ctx.skills.get(name, lookup)`；`lookup` 保持 `{cwd, scope: exec.agent, signal}`。不调用私有 API，不缓存正文，不监听目录。summary 投影补 `whenToUse/source/provider`，以满足“按身份而非名字”的要求。

原始 `skill` 工具在指导会话被守卫拒绝（`GUIDE_SKILL_USE_PREPARE`）：它只拿到 name，看不到 `source`/`provider`/授权级别，允许它会成为绕过效果表的第二条加载路径。用户 `/name` 注入在 `agent/pre-step` 由宿主完成，不经过这个工具，仍是逃生门。

`get()` 之后重新做一次 `reviewSkill`：目录在 `list()` 与 `get()` 之间可能变化，DSH 只校验 name 一致，不校验来源/提供方。身份变了 → `review-required`，不返回正文。

### D7 技能正文的文件读取也纳入守卫

如果 `read`/`glob`/`grep` 可以直接读取 `~/.dsh/skills/**/SKILL.md`，效果表就只是建议。守卫因此对技能路径做三件事：

1. **路径规范化**：反斜杠转正斜杠、折叠重复分隔符、解析 `.`/`..`、大小写归一；相对路径按会话 cwd 解析。`glob` 模式取第一个通配符之前的字面前缀，避免宽模式绕过。
2. **技能路径识别**：命中已知技能根（`.dsh/**/skills/`、`.agents/**/skills/`、`node_modules/*/skills/`、本 preset 的 `skills/`）或文件名 `SKILL.md`/`skill.yaml`/`skill.yml` 的目标视为技能正文/资源。`glob`/`grep` 还拒绝可能到达技能内容的祖先搜索根（`~`、`~/.dsh`、`~/.agents`、`node_modules`、任一 `.dsh`/`.agents` 段）；省略 `path` 时把会话 cwd 当作默认搜索根检查。
3. **会话授权**：本会话经 `guide_prepare` 成功加载过的**目录型技能**，其目录可读（跟读 references/scripts 需要）；**扁平 `<name>.md` 技能只放行该文件本身**，不把整个技能根目录变成可读。其它技能路径返回 `GUIDE_SKILL_READ_BLOCKED`。

未加载结果不再返回 `path`，减少把模型直接引到文件的提示。这是**尽力而为的边界**：自定义 provider 把技能放在上述根之外、符号链接指向根外时，插件不能枚举/解析所有目录；宿主沙箱和用户自己的文件权限仍是最终边界。`docs/LIMITS.md` 如实记录这个残余。

### D8 预选可以是 0 个

`rankSkillCandidates` 最多返回 3 个已审查候选；没有命中标签时返回少量通用候选，连通用候选都没有已审查项时返回空数组并说明原因。W3 的“1–3 个候选”是能力上限与常见情况，不应为了凑数把未审查技能或整份目录塞回模型。

## Risks / Trade-offs

- [关键词适配会误判] → 只影响候选排序，不产生权限；无命中时退回通用候选并明说；`fit-poor` 可被模型显式拒绝，用户仍可 `/name`。
- [模式门槛会让 discuss 下的 `research` 等技能不可自动加载] → 这是“副作用默认失败关闭”的代价；用户可 `/name`，或先 `/guide-mode plan <工作项>`；文档写明。
- [用户技能的正文漂移不被哈希发现] → 身份至少要求用户来源；同名覆盖和项目覆盖会被拦住；正文漂移属于用户自有内容，保留 `/name` 与审查表更新路径，写进 `LIMITS.md`。
- [BMAD 的 provider 名或来源变化会导致自动加载降级为 consent] → 失败方向是安全侧；效果表以 `provider: 'bmad'` 精确匹配，变化时需重新审查，这是有意的。
- [把 19 个技能标成侧效应会让候选看起来“都要授权”] → 候选会显示 `requiredMode` 和当前模式，模型可先 `prepare`/只读推进；`codebase-design` 保持 discuss 可用。
- [同轮一次可能挡住合法的第二次尝试] → 新用户消息（含 `/name`）会重置；只有同一轮重复调用被挡，且返回 fallback 继续任务。

## Migration Plan

1. 先加纯核心效果表与策略，再改适配层；`npm run engine:sync` 同步副本。
2. 行为只影响 `guide_prepare` 与候选输出，不改项目 schema；旧项目文件无需迁移。
3. 新状态是增量字符串；旧调用方按 `status !== 'loaded'` 视为未加载，语义不变。
4. 回滚：删除 `skill-effects.js`、恢复 `skill-policy.js`/`guide-prepare.js`/`runtime.js` 与同步副本即可；无持久化数据变更。

## Open Questions

无。唯一需要用户确认的策略（副作用技能按已授权模式放行）已在 W3 决策中确认。
