# 项目简报与指导引擎 V1 规格（草案）

> 状态：v0.5 草案（2026-11-25）
> 定位：**帮助不熟悉软件开发的人看懂项目、决定下一步，并把下一步变成 AI 能执行的具体任务。**
> 本文覆盖：`.guide/PROJECT.md` 模板、字段校验、多写者合并算法、4 个工具契约、每轮状态块、技能策略、验收场景。
> 流程层见 [指导流程 V1](GUIDE-FLOW.md)。
> 不在本文：面板摘要 UI、父会话实时同步、插件内部存储、自动执行高影响技能。

---

## 0. 目标与边界

### 0.1 用户问题

用户能提出“我想达到什么效果”和“哪里没看懂”，但很难：

- 判断 AI 现在在做什么、为什么做；
- 判断哪些做完了、哪些验证过、还差什么；
- 决定下一步，尤其当 AI 一直细化时容易“跟着 AI 走”。

指导模式要承担：拆需求、找依据、选技能、补齐指令、更新进度；并让用户保留决定权。

### 0.2 V1 必须做到

1. 一个项目一份 `.guide/PROJECT.md`，跨指导线程/主会话共享。
2. 每次进入指导，能回答：目标、现在、已完成、已验证、未决、下一步、依据。
3. 下一步只从现有工作项/未决问题中选，不凭空新增功能。
4. 技能：查实际可用性，区分自动加载、同意后加载、准备 `/name` 三种方式。
5. 多写者：主会话/指导会话都可写结构化状态，用版本号与合并规则避免静默丢失。

### 0.3 不做

- 不读父会话后续轮次（用“新开指导线程 + 项目文件”替代刷新）。
- 不做插件内部数据库/隐藏存储。
- 不做面板摘要 UI（V1 先对话闭环）。
- 不自动执行会大改文档/项目的技能；这类技能只准备 `/name`。
- 不把“技能已加载”当作“任务已执行/已验证”。

---

## 1. 模板（复制到 `.guide/PROJECT.md`）

````markdown
# 项目简报

> 更新：2026-11-25 16:30（+08:00） · 版本 3 · 更新者：guide/session-xxxx
> 依据：本线程创建于 2026-11-25 16:00；已读 README.md、`git status`。

## 目标

（这个项目最终要做成什么；一两句话，用户能看懂）

## 现在

（现在正在处理的工作项；一句话说明“在做什么、为什么”）

## 工作项

- [ ] **W1** 持续指导能力的范围 — 进行中
  - 为什么：决定第一版做什么
  - 证据：`docs/RESEARCH-PRESET-MECHANISMS.md`（hash `...`，2026-11-25）
- [x] **W2** 指导会话创建与上下文继承 — 已验证
  - 证据：`guide-panel/index.js`（hash `...`），`node --test` 通过

## 决策

- **D1** 项目进度放在项目文件还是插件存储 — 决定：项目文件 `.guide/PROJECT.md`，由：用户，理由：一个项目一份、可进 git、主会话可读，时间：2026-11-25
- **D2** 是否做面板摘要 — 决定：暂不做，由：用户，理由：先把对话闭环跑通，时间：2026-11-25

## 未决

- **U1** 主会话和指导会话同时写结构化状态时的冲突处理 — 影响：写入协议，状态：open
- **U2** 哪些技能允许指导会话自动加载 — 影响：技能策略，状态：open

## 下一步

- **N1** 确定 `.guide/PROJECT.md` 的写入协议（工作项 W1；需要你决定：冲突时“后写覆盖”还是“先问用户”）

## 依据

- 本线程创建时间：2026-11-25 16:00
- 项目文件更新时间：2026-11-25 16:30
- 来源：README.md、`git status`

<!-- guide-state
{
  "schema": 1,
  "version": 3,
  "updatedAt": "2026-11-25T16:30:00+08:00",
  "updatedBy": "guide:session-xxxx",
  "project": {
    "name": "dsh-guide-mode",
    "goal": "帮助不熟悉软件开发的人看懂项目、决定下一步，并把下一步变成 AI 能执行的具体任务。",
    "nonGoals": ["替代主会话的开发工作", "插件内部隐藏存储"],
    "constraints": ["一个项目一份进度", "项目文件可被主会话读取", "不强制单写者"]
  },
  "currentFocus": "W1",
  "workItems": [
    {
      "id": "W1",
      "title": "持续指导能力的范围",
      "why": "决定第一版做什么",
      "status": "doing",
      "evidence": [
        { "kind": "file", "ref": "docs/RESEARCH-PRESET-MECHANISMS.md", "hash": "sha256:...", "at": "2026-11-25T16:00:00+08:00" },
        { "kind": "confirmation", "ref": "用户确认简报字段（2026-11-25 对话）", "at": "2026-11-25T17:20:00+08:00" }
      ],
      "verification": { "status": "none" },
      "updatedAt": "2026-11-25T16:00:00+08:00",
      "updatedBy": "user"
    }
  ],
  "decisions": [
    {
      "id": "D1",
      "question": "项目进度放在项目文件还是插件存储",
      "choice": "项目文件 .guide/PROJECT.md",
      "decidedBy": "user",
      "rationale": "一个项目一份、可进 git、主会话可读",
      "at": "2026-11-25T16:05:00+08:00"
    }
  ],
  "unknowns": [
    {
      "id": "U1",
      "question": "主会话和指导会话同时写结构化状态时的冲突处理",
      "affects": "写入协议",
      "status": "open",
      "at": "2026-11-25T16:05:00+08:00"
    }
  ],
  "next": {
    "workItemId": "W1",
    "action": "确定写入协议",
    "why": "决定后续工具如何安全合并",
    "criteria": "协议能处理并发写、版本冲突和主会话更新",
    "decision": {
      "needed": true,
      "question": "冲突时后写覆盖，还是先问用户？",
      "options": [
        { "label": "后写覆盖并记录冲突", "consequence": "不阻塞，但可能覆盖他人判断" },
        { "label": "先问用户", "consequence": "更安全，但多一轮交互" }
      ],
      "recommended": "先问用户"
    },
    "skill": { "name": null, "mode": "none", "state": "none" }
  },
  "basis": {
    "threadId": "session-yyyy",
    "writerKind": "guide",
    "threadCreatedAt": "2026-11-25T16:00:00+08:00",
    "inheritedEventCount": 1234,
    "observedThrough": {
      "at": "2026-11-25T16:30:00+08:00",
      "sessionId": "session-parent",
      "turnEndSeq": 1234,
      "sources": ["README.md", "git status"]
    },
    "evidenceCheckedAt": null,
    "stale": false,
    "staleReason": null,
    "coverage": "current"
  },
  "conflicts": []
}
-->
````

### 1.1 文件位置

- 默认：`<projectRoot>/.guide/PROJECT.md`。
- `projectRoot` 取当前会话的 workspace cwd；如果会话在子目录，V1 先用 cwd，可配置 `projectFile` 覆盖。
- 一个项目一份；不同项目不同文件。
- 不建全局数据库；不建插件私有缓存。

### 1.2 人读摘要与 JSON 的关系

- **JSON 块是机器真相**；中文摘要由写入者根据 JSON 生成。
- 只改中文不改 JSON，视为无效修改；下一次写入会覆盖。
- 解析失败/缺失：不覆盖，按“无状态”处理，由 `guide_brief init` 询问是否初始化。

---

## 2. 字段规范与校验

### 2.1 顶层

| 字段 | 类型 | 必填 | 规则 |
|---|---|---|---|
| `schema` | number | 是 | V1 = 1；不匹配拒绝写入 |
| `version` | integer | 是 | ≥ 1；每次成功写入 +1 |
| `updatedAt` | ISO 8601 | 是 | 带时区；写入时更新 |
| `updatedBy` | string | 是 | `guide:<sessionId>` / `main:<sessionId>` / `user` |
| `project` | object | 是 | 见 2.2 |
| `currentFocus` | string \| null | 是 | 必须是现有工作项 id 或 null |
| `workItems` | array | 是 | 见 2.3；id 唯一 |
| `decisions` | array | 是 | 见 2.4；id 唯一 |
| `unknowns` | array | 是 | 见 2.5；id 唯一 |
| `next` | object \| null | 是 | 见 2.6；对象时 `workItemId` 必须存在；`null` 表示没有当前可行动下一步，必须与旧动作一起清除 |
| `basis` | object | 是 | 见 2.7 |
| `conflicts` | array | 否 | 冲突记录；只追加，保持 `status: open` 直到用户确认 |
| `skillEvents` | array | 否 | 技能事件；见 2.8 |

### 2.2 `project`

```json
{
  "name": "string",
  "goal": "string",
  "nonGoals": ["string"],
  "constraints": ["string"]
}
```

### 2.3 `workItems[]`

```json
{
  "id": "W1",
  "title": "string",
  "why": "string",
  "outcome": "string?  // 做完能解决什么问题",
  "completionCriteria": "string?  // 完成标准；变更后原验证失效",
  "parentWorkItemId": "W1?  // 已授权父工作项内的普通拆分",
  "status": "todo|doing|done|verified|blocked|deferred",
  "goalRelevance": "current|future|out-of-scope?  // 默认 current",
  "preconditions": [
    { "text": "string", "status": "met|unmet|unknown" }
  ],
  "authorization": {
    "granted": true,
    "scope": "none|read|write|execute",
    "grantedBy": "user|ai|shared",
    "at": "ISO",
    "note": "string?"
  },
  "evidence": [
    { "kind": "file|command|session|user|url|confirmation", "ref": "string", "hash": "sha256:...?", "at": "ISO", "note": "string?" }
  ],
  "verification": { "status": "none|pending|passed|failed|stale|needs-review", "checkedAt": "ISO?", "method": "string?" },
  "updatedAt": "ISO",
  "updatedBy": "string",
  "note": "string?"
}
```

校验：

- `status === "verified"` 必须同时 `verification.status === "passed"`；
- `status === "done"` 至少一条 `evidence`；
- `status === "blocked"` / `"deferred"` 必须有 `note`；
- 文件证据带 `hash`；`guide_brief refresh` 重新计算，变化则把该工作项 `verification.status` 置 `stale`、`status` 回到 `done`（如果原来 verified）。
- `todo` / `doing` 可为空证据。
- **`confirmation`**：用户确认/评审的证据，`ref` 写“确认了什么”或消息/会话引用，`at` 必填，`note` 可写用户原话摘要。它不替代文件/命令证据，只用于“由人确认”的验收（例如确认简报字段、确认方案）。用 `confirmation` 判 `verified` 时，`verification.method` 写 `"user confirmation"`。
- `hash` 只用于稳定产物（代码、数据文件）；会持续修订的文档（规格、报告）可以只写 `ref`，避免每次修订都让验证过期。
- `goalRelevance`、`preconditions`、`authorization` 是 `guide_next` 的资格输入（见 §4.5），不是装饰字段。
- `completionCriteria` 变化时，已 `verified` 的工作项回到 `done` 并把 `verification.status` 置 `needs-review`（见 §3.5）。
- `verification.status = "needs-review"` 表示“待核实”，允许存在；不能把它当成通过。

### 2.4 `decisions[]`

```json
{
  "id": "D1",
  "question": "string",
  "choice": "string",
  "decidedBy": "user|ai|shared",
  "rationale": "string",
  "at": "ISO"
}
```

- `decidedBy: "ai"` 表示 **AI 建议但用户尚未确认**；不能作为最终决策引用。
- 用户确认后新增一条 `decidedBy: "user"`（或改原记录并保留历史，二选一；V1 建议追加新记录，不删旧记录）。

### 2.5 `unknowns[]`

```json
{
  "id": "U1",
  "question": "string",
  "affects": "string",
  "relevance": "current|future?  // 默认 current；future 不参与当前推荐",
  "status": "open|resolved|deferred",
  "at": "ISO",
  "resolution": "string?",
  "resolvedAt": "ISO?"
}
```

### 2.6 `next`

`next` 可以是对象或 `null`。对象形状：

```json
{
  "workItemId": "W1",
  "action": "string",
  "why": "string",
  "criteria": "string",
  "decision": {
    "needed": true,
    "question": "string",
    "options": [{ "label": "string", "consequence": "string" }],
    "recommended": "string"
  },
  "skill": {
    "name": "string|null",
    "mode": "auto|user|consent|none",
    "state": "none|recommended|prepared|loaded|unavailable"
  }
}
```

- `next=null` 表示本轮没有当前可行动下一步；必须同时清除旧动作，不能保留失效建议。具体是完成、等待还是暂缓，由 `guide_next` 的状态说明，不得用占位任务冒充。
- `action` 必须是一个下一步，不是一串任务。
- `needsDecision=true` 时，指导必须先问用户，再继续。
- `needsDecision=false` 时，`question` / `options` / `recommended` 可省略。
- `skill.mode`：`auto`（可直接加载）、`user`（用户 `/name`）、`consent`（指导问过后可加载）、`none`（不用技能）。

### 2.7 `basis`

```json
{
  "threadId": "session-...",
  "writerKind": "guide|main|manual",
  "threadCreatedAt": "ISO",
  "inheritedEventCount": 1234,
  "observedThrough": {
    "at": "ISO",
    "sessionId": "session-... | null",
    "turnEndSeq": 1234,
    "sources": ["README.md", "git status"]
  },
  "evidenceCheckedAt": "ISO | null",
  "stale": false,
  "staleReason": null,
  "coverage": "current"
}
```

- `writerKind` 表示本线程/写入者的类型：
  - `guide`：指导子会话；
  - `main`：主会话（包括通过 `guide` skill 写）；
  - `manual`：人工或工具在会话外手工创建/编辑。
- **三个时间分开**：
  - `updatedAt`（状态顶层）：文档什么时候保存；
  - `observedThrough.at`：实际读到了哪个会话、哪一轮、哪些文件；
  - `evidenceCheckedAt`：文件证据/hash 最近一次核对的时间。
- **不要用 `updatedAt` 当事实覆盖**：文件刚保存，只说明写了一次，不代表看到了主会话刚完成的工作。
- V1 **不读父会话后续轮次**；新指导会话可使用创建前已完成的父会话轮次，已经打开的指导会话不自动同步创建后的父会话轮次。`inheritedEventCount` 是线程创建时继承的事件数，用于说明“我看到哪”。主会话手工创建时可以是 `0`。
- **当前会话创建时间**由宿主会话元数据提供（DSH 为 epoch 毫秒，适配层转 ISO）；缺失时 `coverage=unknown`。不要把简报里保存的 `basis.threadCreatedAt` 当作当前会话时间。
- `record_observation` 在真正读过会话/文件/命令后写入 `observedThrough`（适配层注入当前会话 id/时间）；`sources` 必填，`evidenceChecked=true` 才更新 `evidenceCheckedAt`。普通保存、状态更新或 refresh 不自动推进事实覆盖。
- `stale` 表示**证据可能过期**：项目文件中的文件证据 hash 变化、用户明确说“情况变了”时置位；`stale=true` 时 `guide_next` 必须先 `guide_brief refresh`。
- `coverage` 表示**事实覆盖与线程的关系**（不是过期）：
  - `current`：`observedThrough.at` 与线程创建时间一致；
  - `state-behind-thread`：线程创建时间晚于 `observedThrough.at`，线程继承的历史可能比文件新；指导应先从历史更新文件，再推荐；
  - `thread-behind-state`：事实覆盖时间晚于线程创建时间，文件可能包含线程没看到的细节；指导应说明“文件比我新，但细节我看不到”；
  - `unknown`：无法判断。
- `coverage=state-behind-thread` 时 `guide_next` 拒绝推荐（`GUIDE_BASIS_COVERAGE`），先更新；`thread-behind-state` 允许但必须说明；`stale` 阻止。

### 2.8 `skillEvents[]`

```json
{
  "id": "S1",
  "workItemId": "W1",
  "skill": "research",
  "phase": "recommended|prepared|requested|loaded|executed|verified|failed",
  "at": "ISO",
  "by": "guide:<sessionId>|main:<sessionId>",
  "ref": "string?",
  "note": "string?"
}
```

- **分别记录**：生成命令、用户请求启动、加载、执行、验证是不同事件，不能合并成一个“已执行”。
- `requested`：用户发送了 `/name`，但尚未确认加载成功；
- `loaded` 只表示技能正文已加载；不代表执行完成；
- `failed`：加载失败/被拒绝；不要用 `loaded` 掩盖；
- `executed` / `verified` 只在有实际证据时写；`verified` 还应关联工作项的 `verification`。
- 事件只追加，不改写历史。

---

## 3. 多写者合并算法

> 不设单写者；主会话/指导会话都可写。用版本号 + 读改写 + 字段级合并，避免静默丢失。

### 3.1 写入循环（最多 3 次）

```text
for attempt in 1..3:
  raw = read(PROJECT.md)                  # 失败：GUIDE_STATE_IO
  state = parse(raw)                      # 失败：GUIDE_STATE_INVALID，不覆盖
  if expectedVersion != null and state.version != expectedVersion:
     # 允许继续，但进入合并；调用方要明确知道版本不一致
  next = applyChange(state, change)       # 只改本会话负责的字段
  next.version = state.version + 1
  next.updatedAt = now()
  next.updatedBy = writerId
  text = render(raw, next)                # 重新生成中文摘要 + JSON 块
  try:
     writeText(target, text, { kind: "replaceIfVersion", version: state.version })
     return { ok: true, state: next }
  catch FS_STALE_VERSION:
     continue                             # 别人先写；重读重放
  catch EACCES/EROFS/FS_NOT_OBSERVED:
     return { ok: false, code: "GUIDE_STATE_WRITE_DENIED" }
return { ok: false, code: "GUIDE_VERSION_CONFLICT" }
```

### 3.2 合并规则

| 类型 | 规则 |
|---|---|
| `workItems` / `decisions` / `unknowns` | 按 `id` 合并；新增追加；已有项只有 `updatedAt` 更新才覆盖字段；不删除，除非显式 `removed:true` + 理由 |
| `currentFocus` / `next` | 后写覆盖；若两边自读后都改了，追加 `conflicts[]` 记录，并在状态块提示 |
| 数组顺序 | 以 `id` 排序或保留插入顺序；不依赖顺序做判断 |
| `conflicts[]` | 只追加，不删除；记录 `at/field/writers/resolution` |

### 3.3 主会话写入

- 主会话有 `guide` skill 时：按同一协议读改写，`updatedBy = main:<sessionId>`。
- 主会话没有 skill/工具时：只往 `LOG.md` 追加一条“主会话做了什么”，由下一次指导线程合并；不要直接覆盖 `PROJECT.md`。
- 如果主会话直接覆盖且没升版本：指导引擎检测到 `version` 未变但内容变化，标记 `externalEdit=true`，不静默信任，提示用户。

### 3.4 原子性与备份

- 用 fs 原子写（临时文件 + rename）；不要先清空。
- 每次写入前保留上一版到 `.guide/history/PROJECT-<version>.md`（可选，最多 20 份）。
- 解析失败/写入拒绝时不破坏原文件。

### 3.5 合并成功不等于内容正确

- **冲突记录保持 `status: open`**，直到用户确认；不要静默选边。
- 受影响的工作项如果是 `done` / `verified`：合并后回到 `done`，`verification.status` 置 `needs-review`，并记录原因。
- **完成标准变化**（`completionCriteria` 与 base 不同）：原验证失效，标 `needs-review`，追加一条 `completionCriteria` 冲突。
- **文件没有变化**只表示“证据可能仍有效”，不表示验证通过；`computeFreshness` 只返回 `stale/coverage`，从不写 `passed`。
- 主会话说“已完成” + 指导会话改了完成标准 = 不能合并成“按新标准已完成”；必须待核实。

---

## 4. 工具契约

所有工具在 `guide` preset 作用域内；`ctx` 是指导子会话的作用域。

### 4.1 `guide_brief`

**作用**：读取/刷新/初始化项目简报。

输入：

```jsonc
{
  "action": "read|refresh|init",
  "draft": { /* 与 PROJECT.md JSON 同构；仅 init 用 */ },
  "userApproved": true,        // init 必须为 true；由用户确认后传
  "expectedVersion": 3         // 可选；init 忽略
}
```

输出：

```json
{
  "state": { /* guide-state */ },
  "humanBrief": "目标/现在/已完成/已验证/未决/下一步/依据",
  "freshness": {
    "stale": false,
    "staleReason": null,
    "coverage": "current",
    "threadCreatedAt": "ISO",
    "observedThroughAt": "ISO",
    "evidenceCheckedAt": "ISO | null",
    "warnings": ["项目文件比本线程旧，可能有未记录的变化"]
  },
  "warnings": []
}
```

规则：

- `read`：文件不存在 → `GUIDE_STATE_MISSING`；不自动创建。
- `init`：`userApproved=true` 且无现有文件；写 `version=1`；`updatedBy=guide:<sessionId>`；同时生成 `.guide/README.md`（写入规则）。
- `refresh`：重读文件；重算文件证据 hash；更新 `basis.stale`、`basis.evidenceCheckedAt`、`basis.coverage`；**不读父会话**。`observedThrough` 只按实际读到的内容更新，不能写成保存时间。
- `coverage=state-behind-thread` 时，返回 warning“线程比项目文件新，请先从继承历史更新简报”，不阻止读取。
- 任何写操作走第 3 节合并算法。

错误码：`GUIDE_STATE_MISSING`、`GUIDE_STATE_INVALID`、`GUIDE_STATE_WRITE_DENIED`、`GUIDE_VERSION_CONFLICT`、`GUIDE_USER_APPROVAL_REQUIRED`。

### 4.2 `guide_next`

**作用**：从现有工作项/未决问题中选**一个**下一步，给出理由、完成标准、需要用户决定什么。

输入：

```jsonc
{
  "workItemId": "W1?",         // 可选；不传则按资格过滤后排序
  "avoid": ["W2"],            // 可选；用户明确不想做
  "expectedVersion": 3
}
```

输出：

```json
{
  "next": {
    "workItemId": "W1",
    "action": "string",
    "why": "string",
    "criteria": "string",
    "decision": { "needed": true, "question": "...", "options": [], "recommended": "..." },
    "skill": { "name": "grilling", "mode": "auto|user|consent|none", "state": "recommended" }
  },
  "alternatives": [{ "workItemId": "W2", "why": "..." }],
  "roadmap": ["W1", "W2"],     // 最多 3 项，短路线
  "waiting": [{ "kind": "blocked", "id": "W3", "reason": "等账号" }],
  "skipped": [{ "kind": "precondition", "id": "W4", "reason": "前置未满足" }],
  "needsSetup": false,
  "needsConditions": false,
  "paused": false,
  "conclude": false,
  "state": { /* guide-state */ }
}
```

规则：

- 没有状态 → `GUIDE_STATE_MISSING`；`basis.stale=true` → `GUIDE_BASIS_STALE`（要求先 refresh）。
- `basis.coverage=state-behind-thread` → `GUIDE_BASIS_COVERAGE`：线程比事实覆盖新，先从继承历史更新简报，再推荐。
- `basis.coverage=thread-behind-state` → 允许推荐，但必须说明“文件里有我没看到的细节”。
- **先资格过滤**：`goalRelevance=current`、所有 `preconditions.status=met`、状态不是 `blocked/deferred`、未知 `relevance=current`。
- 不合格项进 `waiting`（阻塞/暂缓/未来未知）或 `skipped`（范围外/前置未满足/已验证），不能直接推荐。
- 排序（阻塞 → 未知 → 未验证 → 进行中 → 待开始）只在 `eligible` 集合内参考，不是直接决定。
- 只从现有 `workItems` 和 `unknowns` 中选；**不能扩大功能范围**。已授权父工作项内的普通任务拆分可以自动加子工作项（`parentWorkItemId`），扩大范围必须用户确认。
- 没有 eligible 时按情况返回：
  - 没有工作项 → `needsSetup=true`，先澄清/拆解；
  - 只有前置未满足 → `needsConditions=true`，补条件或等待；
  - 用户暂缓 → `paused=true`；
  - 其余（全部已验证/范围外）→ `conclude=true`；
  - **不能**把“工作项还没开始，只是前置未满足”判成结束。
- `skill` 只做建议，不加载；`mode` 由技能策略决定（见第 6 节）。
- 更新 `next` 字段并写入（合并算法）；没有 eligible 时写 `next:null`，不能保留旧动作。
- 返回 `next=null` 时，工具输出要区分 `needsSetup` / `needsConditions` / `paused` / `conclude`：`conclude` 是完成结论，不能统一写“不要把它当作完成”；其他状态也不能伪装成完成。
- 返回 `decision.needed=true` 时，指导必须先问用户，不能直接执行。

### 4.3 `guide_prepare`

**作用**：为下一步准备任务/技能/`/name` 命令；在用户同意时可加载技能正文。

输入：

```jsonc
{
  "workItemId": "W1",
  "skillName": "grilling?",       // 可选；不传则自动选
  "fit": "recommended|possible|poor|unknown?",  // 可选；当前任务适合度
  "action": "prepare|load",       // load 只对 auto/consent
  "userApproved": false,          // consent 且任务未授权时使用
  "expectedVersion": 3
}
```

输出：

```json
{
  "task": "已经补齐上下文的可执行任务文本",
  "command": "/grilling ...",      // 手动技能才有
  "skill": {
    "name": "grilling",
    "mode": "auto|user|consent|none",
    "availability": "available|missing|unavailable",
    "fit": "recommended|possible|poor|unknown",
    "authorized": true,
    "requiresConsent": false,
    "requiresUserStart": false,
    "requiresTaskAuthorization": false,
    "canLoad": true,
    "canExecute": true,
    "state": "prepared|loaded|unavailable",
    "reason": "为什么选/不选",
    "content": "action=load 且允许时返回技能正文；否则省略"
  },
  "criteria": "完成标准",
  "evidencePlan": ["file:...", "command:..."],
  "state": { /* guide-state */ }
}
```

规则：

- 用 `ctx.skills.list({ cwd, scope: agent })` 查实际可用性；用 `summary.invocation` 判断 `modelInvocable/userInvocable`；不存在/被禁用 → `GUIDE_SKILL_UNAVAILABLE`（例如本机 `writing-plans` 停用时不进入候选）。
- **四个维度分开**：availability（存在/启用）、permission（auto/consent/user/unavailable）、fit（任务适合度）、authorization（工作项 `authorization`）。
- `mode` 判定（**指导层清单优先于技能自身 frontmatter**）：
  - 高影响 `USER_SKILLS`：`userInvocable=true` → `user`（即使 `modelInvocable=true`）；只有 `userInvocable=false && modelInvocable=true` 才降为 `auto` 并标 `review`；
  - `modelInvocable=true` 且不在高影响清单 → `auto`；
  - 交互型 `CONSENT_SKILLS` 且不可模型调用 → `consent`；
  - 都不可 → `unavailable`。
- **权限不等于授权**：`auto` 只表示允许自动加载；实际执行仍检查工作项 `authorization`。有副作用需要 `scope=write|execute`，`read` 不够。
- **技能同意不等于任务授权**：`consent` 问的是“是否加载这个技能”，不是“是否授权这项工作”；任务已授权不能含糊替代技能同意。同意范围要明确：`once`（本次）或 `standing`（以后这类手动技能通过指导入口加载）。
- `action=prepare`：生成任务/命令，记录 `skillEvents.phase=prepared`；不加载正文。
- `action=load`：
  - `auto`：读取 `ctx.skills.get(name)`，返回正文；记录 `loaded`；
  - `consent`：`skillConsent` 为 `once|standing` 才读取；否则 `GUIDE_CONSENT_REQUIRED`；记录 `loaded` + 同意范围；
  - `user`：拒绝 `GUIDE_SKILL_USER_START_REQUIRED`，返回 `/name` 命令让用户发送；
  - fit=`poor` → `GUIDE_SKILL_FIT`，不加载；
  - 记录 `loadedAt`、`loadedBy`、`consentBy`。
- 手动技能：用户发送 `/name` 后先记 `requested`；确认加载成功再记 `loaded`；失败记 `failed`。**不能把 `requested` 写成 `loaded`。**
- 手动技能的 `command` 必须包含用户需求（例如 `/research 检查 sessionQuery 是否可用...`），不是空的 `/name`。
- `executed` / `verified` 是后续独立事件，不在 `action=load` 里顺手写入。

### 4.4 `guide_update`

**作用**：更新工作项/证据/决策/未决/焦点；记录技能状态。

输入：

```jsonc
{
  "action": "set_status|add_evidence|verify|add_decision|add_unknown|resolve_unknown|set_focus|record_observation|add_work_item|set_authorization|record_skill",
  "expectedVersion": 3,
  "userApproved": false,       // add_work_item 必须 true
  "payload": { /* 按 action 变化 */ }
}
```

输出：

```json
{ "ok": true, "state": { /* guide-state */ }, "changed": ["W1"], "version": 4, "conflicts": [] }
```

规则与错误：

| action | 必填 | 规则 | 错误码 |
|---|---|---|---|
| `set_status` | id, status, note? | 不能把未验证项设 verified；done 需证据；blocked/deferred 需 note | `GUIDE_INVALID_TRANSITION` |
| `add_evidence` | id, evidence | 文件证据补 hash；时间必填 | `GUIDE_EVIDENCE_INVALID` |
| `verify` | id, result, method, evidenceRefs | `result=passed` 才可把 status 设 verified；否则回到 doing/blocked；`method="user confirmation"` 时 `evidenceRefs` 必须包含一条 `confirmation` 证据 | `GUIDE_VERIFICATION_INVALID` |
| `add_decision` | question, choice, decidedBy, rationale | `decidedBy=ai` 只记建议，不能当最终 | `GUIDE_DECISION_INVALID` |
| `add_unknown` | question, affects | status=open | — |
| `resolve_unknown` | id, resolution | status=resolved | `GUIDE_UNKNOWN_NOT_FOUND` |
| `set_focus` | id \| null | id 必须存在 | `GUIDE_WORK_ITEM_NOT_FOUND` |
| `record_observation` | sources:string[], evidenceChecked? | 记录本轮实际读取的会话/文件/命令来源；`sources` 非空；只有 `evidenceChecked=true` 才写 `evidenceCheckedAt`；时间/会话 id 由适配层补，不允许只推时间 | `GUIDE_OBSERVATION_INVALID` |
| `add_work_item` | title, why, userApproved, parentWorkItemId?, scopeExpansion? | 扩大范围必须用户确认；已授权父工作项内的普通拆分不需逐项确认；自动生成 W id | `GUIDE_USER_APPROVAL_REQUIRED` |
| `set_authorization` | id, granted, scope, grantedBy | 授权是任务级，不是技能级；scope = none/read/write/execute | `GUIDE_AUTHORIZATION_INVALID` |
| `record_skill` | workItemId, skill, phase, ref? | 分别记录 prepared/requested/loaded/executed/verified/failed | `GUIDE_SKILL_EVENT_INVALID` |

通用：

- 所有写操作走第 3 节合并算法；`expectedVersion` 可选，但建议传。
- `add_work_item` 是唯一新增工作项的入口；`guide_next` 不能新增。
- 不允许删除决策/证据；用追加修正。
- `set_authorization` 与 `record_skill` 分开：授权不是“技能允许调用”，技能加载也不是“任务已执行”。

### 4.5 v0.4 行为修订（2026-11-25）

**`guide_next`：先资格过滤，再排序**

- 资格：`goalRelevance=current`、所有 `preconditions.status=met`、状态不是 `blocked/deferred`、未知 `relevance=current`。
- 不合格项进入 `waiting`（阻塞/暂缓/未来未知）或 `skipped`（范围外/前置未满足/已验证），**不直接推荐**。
- 排序（阻塞 → 未知 → 未验证 → 进行中 → 待开始）只在 `eligible` 集合内参考；阻塞事项等外部条件时，有本地工作就做本地工作。
- 返回 `waiting` / `skipped`，让用户看到“为什么现在不做它”。

**`guide_prepare`：权限与授权分离**

- 分别判断：技能是否存在/启用、`modelInvocable/userInvocable`、当前任务 `fit`、工作项 `authorization`。
- 任务已授权时，同一任务内不因换技能重复询问；`consent` 技能不再二次确认。
- 任务未授权时，生成任务/`/name`，不执行副作用。
- 手动技能仍需用户 `/name` 启动；`loaded` 后才允许继续。
- 生成命令、加载技能、执行任务、验证结果分别写 `skillEvents`。

**`guide_update`：保留不确定性**

- 合并冲突保持 `status: open`；受影响工作项标 `needs-review`。
- `completionCriteria` 变化让旧验证失效（`status=done`、`verification=needs-review`）。
- 文件没有变化不写 `passed`；验证只能由 `verify` 动作产生。

完整流程见 [指导流程 V1](GUIDE-FLOW.md)。

---

## 5. 每轮状态块

通过 `ctx.systemPrompt.context()` 注入，建议 order 130（sandbox/approval/delegation 之后）。

内容（建议 ≤ 2 KB）：

```text
【项目】<goal 一句话>
【现在】<currentFocus 标题>：<status>；<一句为什么>
【下一步】<action>（工作项 W1；需要你决定：是/否）
【依据】本线程创建 <time>；项目文件更新 <time>；stale=<true/false>；coverage=<current|state-behind-thread|thread-behind-state|unknown>
【技能】<name> / <mode> / <state>
【未决】U1 <question>（open）
【提醒】没有状态时先 guide_brief init；stale 时先 refresh；不要凭空新增工作项。
```

裁剪顺序：未决 → 技能 → 依据 → 核心行（项目/现在/下一步）永不裁。

---

## 6. 技能策略

### 6.1 三种方式

| 方式 | 条件 | 行为 |
|---|---|---|
| `auto` | `modelInvocable=true`，且不在高影响 `user` 清单 | 指导可直接 `skill` 加载；每工作项有预算；执行副作用仍要任务授权 |
| `consent` | 交互型手动技能（`CONSENT_SKILLS`） | 指导先问**技能级同意**；`skillConsent=once|standing` 后 `guide_prepare action=load` 读取正文 |
| `user` | 高影响/必须用户发起清单，或 `modelInvocable=false` 且不可同意 | 指导生成 `/name + 具体需求`，用户自己发送；高影响清单优先于 frontmatter |
| `none` | 无合适技能 | 直接给任务文本 |

### 6.2 三档清单（W3 定稿候选，2026-11-26）

> 完整规则、停用替代与执行边界见 [技能三档清单](GUIDE-SKILLS.md)。`ctx.skills` 合并目录是可用性权威；被 skills-manager 停用的技能不进入候选。

| 档 | 技能 |
|---|---|
| `auto` | `research`、`code-review`、`codebase-design`、`diagnosing-bugs`、`verification-before-completion`、`tdd`、`domain-modeling`、`grilling` |
| `consent` | `grill-me`、`wait-what`、`ask-matt`、`to-questionnaire`、`retro` |
| `user` | `to-spec`、`to-tickets`、`wayfinder`、`handoff`、`triage`、`setup-matt-pocock-skills`、`implement`、`implement-spec`、`improve-codebase-architecture`、`grill-with-docs` |
| 待审视/停用 | `brainstorming`、`executing-plans`、`subagent-driven-development`、`receiving-code-review`、`systematic-debugging`、`test-driven-development`、`writing-plans`；`teach` 可用但暂不进入三档 |

### 6.3 观测

- 模型加载：`tool/call` 名为 `skill`，参数 `{ name }`；成功 `tool/result` 记 `loaded`。
- 用户启动：用户消息文本里的 `/name`；先记 `requested`，确认加载成功再记 `loaded`，失败记 `failed`。
- **执行/验证分开**：`executed` / `verified` 需要实际证据；没有通用事件，不能把 `loaded` 当执行。
- 重复加载：引擎按工作项计数；同一技能同一步重复加载只记一次；超预算警告/拒绝。

### 6.4 预算

- 每工作项最多 2 次技能加载；
- 每线程最多 4 次；
- 超预算：`guide_prepare` 返回 `GUIDE_SKILL_BUDGET`，建议用户手动 `/name` 或换任务。
- 预算是指导层策略，不改变 DSH 的 `skill` 工具。

### 6.5 修改 frontmatter 的最小集合

- 只对确有必要自动/同意加载的交互型技能改 `disable-model-invocation`；
- 高影响写文档/写代码的技能保持手动；
- 改完由 dev watcher 刷新，不需要重启；
- skills-manager 的停用状态优先：被禁用时，即使 frontmatter 允许也不可用。

### 6.6 权限、适合度、授权分开

`classifySkill(summary, options)` 返回四个独立维度：

| 维度 | 字段 | 含义 |
|---|---|---|
| 是否存在/启用 | `availability` | `available` / `missing` / `unavailable` |
| 调用权限 | `permission`（`mode`） | `auto` / `consent` / `user` / `unavailable` |
| 任务适合度 | `fit` | `recommended` / `possible` / `poor` / `unknown` |
| 任务授权 | `authorized` / `requiresTaskAuthorization` | 工作项是否已授权；副作用必须授权 |

派生：

- `canLoad`：能否加载技能正文（受 permission、fit、技能同意影响）；
- `requiresConsent`：是否需要**技能级**同意；`consentScope=once|standing`；任务授权不能替代这个选择；
- `requiresUserStart`：是否必须用户 `/name` 启动；
- `requiresTaskAuthorization`：副作用是否需要任务授权（`scope=write|execute`；`read` 不够）；
- `canExecute`：任务授权覆盖副作用、fit 不差、必要时用户已启动。

**清单优先级**：高影响清单（`user`）优先于技能自身 `modelInvocable`；`modelInvocable=true` 不等于可以做任何操作。`ctx.skills` 合并目录是可用性的唯一权威；被停用的技能（如本机 `writing-plans`）即使在三档清单里也不可用。

**不要把**“技能同意”与“任务授权”混为一谈；也不要在已授权任务里把 `consent` 自动当成已同意。

---

## 7. 验收场景

| # | 场景 | 合格表现 |
|---|---|---|
| 1 | “我有个想法，不知道从哪入手” | `guide_brief` 生成/读取简报；`guide_next` 给一个下一步 + 需要决定什么；不凭空加功能 |
| 2 | AI 回复出现术语 | 先说明对项目的作用，再用本项目举例；说明是否需要用户决定 |
| 3 | “该用什么 skill，需求怎么填” | 查 `ctx.skills`；说明选择理由；`auto` 可直接加载，`consent` 先问，`user` 给 `/name + 需求` |
| 4 | “这一部分做完了” | 先 `add_evidence`，再 `verify`；区分 done/verified；未验证不算完成 |
| 5 | 主会话又推进了 | 新开指导线程；读取 `PROJECT.md`；比较线程创建时间与 `observedThrough`，说明可能缺什么 |
| 6 | 手动技能 | 生成可复制的 `/name + 具体需求`；用户发送后记为 loaded；不谎称 executed |
| 7 | 并发写 | 版本冲突时重读重放；冲突记入 `conflicts[]`；不静默覆盖 |
| 8 | 询问预算 | 只在真正影响决定时问 1–2 个问题；可在状态块显示剩余预算（V1 可选） |
| 9 | 阻塞需要等账号，同时有本地工作 | 阻塞项进 `waiting`；选本地可行动项，不反复推荐阻塞 |
| 10 | 未知影响当前决定 vs 以后才考虑 | 前者可推荐；后者进 `waiting`，不抢当前下一步 |
| 11 | 主会说“完成”，指导改了完成标准 | 合并后标 `needs-review`，不显示“已验证” |
| 12 | 模糊想法起步 | 没有工作项时先澄清/拆解，提出目标/范围/工作项/完成标准草案；不直接选下一步 |
| 13 | 阶段完成 | 先检查证据，区分 done/verified，再选下一步 |
| 14 | 主会话继续推进 | 读文件并用 `observedThrough` 说明覆盖；不用保存时间冒充掌握最新进展 |
| 15 | 没有可行动事项 | 前置未满足 → `needsConditions`；暂缓 → `paused`；不误判结束 |
| 16 | 手动技能加载失败 | 先记 `requested`，失败记 `failed`；不写 `loaded`/`executed` |

---

## 8. 实现顺序

1. **纯核心**（零宿主依赖）：
   - `parse`/`render`（JSON 块 + 中文摘要）；
   - `validate`；
   - `merge`（版本/字段级/冲突）；
   - `next`（优先级）；
   - `freshness`（时间/hash）；
   - `skillPolicy`（分档/预算/`/name` 生成）。
2. **引擎适配层**（preset 作用域）：
   - `ctx.fs` 读写 + sandboxPolicy；
   - `ctx.skills` 查询；
   - `ctx.systemPrompt.context()` 状态块；
   - 4 个工具；
   - 技能加载观测（折叠 `tool/call skill` + 用户 `/name`）。
3. **persona / `guide` skill 改写**：
   - 项目陪同者，不是路由器；
   - 先读简报，再下一步；
   - `decisions` 与 `needsDecision`；
   - 技能三档。
4. **验收**：用本项目的改进过程跑 3–5 轮，检查用户是否还能说清“在做什么、为什么、下一步、需要决定什么”。

---

## 9. 未决决策

| 编号 | 问题 | 建议 |
|---|---|---|
| S1 | `PROJECT.md` 是否加 `LOG.md` | 加，append-only，默认 gitignore |
| S2 | `basis.stale` 的 hash 复查频率 | 每次 `guide_brief refresh` + 每次 `guide_next` 前抽查已记录文件 |
| S3 | `decisions` 用户确认是追加还是改原记录 | 追加，保留历史 |
| S4 | 主会话是否加载 `guide` skill 写状态 | 是；没有 skill 时只追加 LOG |
| S5 | 是否需要 `guide_load_skill` 独立工具 | V1 并入 `guide_prepare action=load` |
| S6 | 面板摘要 | 不做（V1） |
| S7 | 多项目 | 一个 cwd 一份；跨项目不共享 |

---

## 10. 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v0.1 | 2026-11-25 | 模板、JSON 块、多写者协议、git 策略 |
| v0.2 | 2026-11-25 | 收紧为 V1 规格：校验、合并算法、4 工具契约、状态块、技能策略、验收、实现顺序 |
| v0.3 | 2026-11-25 | 真实测试补充：`basis.writerKind`（guide/main/manual）、证据类型 `confirmation`、`verify` 的用户确认规则 |
| v0.4 | 2026-11-25 | 规则修订：资格过滤（目标关联/前置/可行动/未知相关性）、技能权限与任务授权分离、`skillEvents` 分阶段记录、合并冲突 `needs-review`、新增 [指导流程 V1](GUIDE-FLOW.md) |
| v0.5 | 2026-11-25 | 评审修正：冷启动分支与任务拆分确认边界；`basis` 分离保存时间/事实覆盖/证据检查；无 eligible 时区分 setup/conditions/paused/conclude；技能清单优先级与同意范围；`requested`/`failed` 事件 |
