# 上游 issue 草案：本地子代理的 `internal` 标记

> **2026-12-04 历史标注**：本文保留原始论据，不再作为可直接提交的当前正文。后文“New issue / gh issue create”、自动 Feature 类型、预定 catalog v4 等属于旧计划，不能直接沿用。当前上游暂不接受外部 PR，改按 [D02：陪伴会话架构草案](upstream/D02-companion-session.md)在同一 Discussion 中比较 fork 与 internal；证据、兼容性和测试仍需逐项补齐。本文提及的 2026-12-02 fork 草案仅为历史引用，当前替代材料见 D02。

> 目标仓库：`deepseek-ai/deepseek-harness`　类型：Feature（模板自动带 `type: Feature`）
> 草案日期：2026-12-03　依据：本机安装的 **DSH 0.2.2-rc.5**（`resources/app.asar/dsh` 内的 `@deepseek-ai/dsh-subagent` 源码）
> 关联草案：`上游issue草案-session-fork-agentPreset-2026-12-02.md`（二者解决同一类需求，见文末取舍）

## 一、提交前准备（10 分钟）

1. **查重**：GitHub 搜索 `subagent task list`、`waitForTreeWork internal`、`hide subagent catalog`、`internal subagent`。注意：本机 `gh` 的 token 已失效（`gh auth status` 401），提交前请先在网页上确认没有同类 issue。
2. **版本口径**：用 `0.2.2-rc.5`（本机安装版）作为证据版本；正文里的行号来自安装包内源码，正式提交时替换成 `master` 或对应 tag 的永久链接。
3. **代码链接**：只引用下面列出的 4 个文件（`types.ts` / `catalog.ts` / `manager.ts` / `index.ts`），不要贴我们的插件实现。
4. **提交方式**：
   - 网页：New issue → 选 **Feature** 模板 → 粘贴第二节正文；
   - 或 CLI：`gh issue create --repo deepseek-ai/deepseek-harness --title "..." --body-file <本文件第二节>`，提交后到网页把 Type 设为 Feature。
5. **不要附带**我们插件仓库的完整代码；用一个最小场景 + 两段 API 对照即可。

---

## 二、可直接粘贴的正文（中文）

### 标题

```
为本地子代理增加 internal 标记：陪伴型长驻会话不应进入任务列表，也不应被 waitForTreeWork 当作任务等待
```

### Motivation

我们维护一个"指导模式"插件：它需要一条**长期存在、可续接**的会话，用独立 preset（专用 persona、自己的工具与权限口径），和主对话并排使用。实现方式是用 `subagents.startActivation({ provider, agentPreset })` 起一个本地 continuable 子代理。

这条路径在 0.2.2-rc.5 上产生三个副作用，且都只能靠包装公共 API 绕过：

1. **任务列表必然出现**。`delivery` 的文档明确写着 "Local children always enter the parent catalog"，所以客户端的任务视图会把它当成一个子代理任务列出来。它不是任务，是陪伴式会话。
2. **`waitForTreeWork` 会等它**。该方法的语义是"join 正在进行中的子树工作，只放过 idle parked inbox"；指导会话只要在跑一轮，join 就不会返回。我们实测：起 2 个 running 指导会话后调用 `subagents.waitForTreeWork(root)`，2.5 秒仍未返回。现在只能在 goal driver 的私有作用域里包一层假 `subagents` 来过滤——这是对公共服务的替换，不是宿主认可的模式。
3. **结算通知会进主对话**。首次激活可以用 `delivery: 'caller'` 避免通知，但会话闲置/宿主重启后再追问会冷恢复，结算走 `delivery: 'parent'`，宿主会向主对话注入一条 `Background subagent …`。我们只能去包装父 Agent 的 `followup/steer/inject` 来吞掉它。

这类需求不只属于我们：任何"陪伴/审查/教学"型插件都会想要一条不属于任务树的常驻会话。0.2.1-rc.3 → 0.2.2-rc.5 的升级中，我们为上述三点写的 5 个补丁里有 3 个因私有契约删除/改名前功尽弃（`assertLiveParent` 删除、`waitForChildren` → `waitForTreeWork`、`/list-agents` 子路径删除）。这说明"用包装模拟内部成员"不是可持续的集成方式。

### Behavior

给 `SubagentStartRequest`（`SubagentActivationSpec` 继承它）增加**可选** `internal?: boolean`，并要求 provider 通过 `SubagentCapabilities.internal` 声明支持：

- 省略 / `false`：行为完全不变；
- `true`：
  - 父会话的 **catalog 记录**带 `internal: true`（catalog 事件加字段或升到 v4，读侧兼容 v0–v3），客户端任务视图默认不展示（可折叠成"内部会话"组）；
  - `subagents.waitForTreeWork(root)` **不把 internal 成员计为进行中的任务工作**；它仍然是 resident、仍随 root 释放、仍可 cold resume；
  - 默认 `delivery: 'caller'`（显式传 `'parent'` 时仍按原语义通知，便于需要时使用）；
- `list_agents` / `namesOf` / `resolveName` 的模型可见行为**保持不变**（是否对模型隐藏由应用自己用 `tools.guard`/投影决定，见下）。

期望的调用形态：

```ts
await ctx.subagents.startActivation({
  provider: 'guide-fork',
  parent,
  prompt,
  agentPreset: 'guide',
  internal: true,        // 新增：不是任务
  delivery: 'caller',
})
```

### 证据（0.2.2-rc.5）

- `packages/subagent/subagent/src/types.ts:44-45`：
  `/** Parent delivery notifies the model; caller delivery only returns the result. Local children always enter the parent catalog. */`
- `types.ts:144-190` `SubagentStartRequest` 字段：`cwd / agentPreset / label / prompt / parent / signal / agentOptions / outputSchema / maxDepth` —— 没有 `internal` 或等价 kind。
- `types.ts:132-138` `SubagentCapabilities`：`agentOptions / agentPreset / outputSchema / depthLimit` —— 没有 `internal`。
- `catalog.ts`：`SUBAGENT_CATALOG_VERSION = 3`；`SubagentCatalogEvent` 只有 `one-shot / continuable / external / unknown` 四种模式。
- `manager.ts:246-251`：`waitForTreeWork` 注释 "Join progressing subagent tree work for its root, leaving idle parked inboxes resident."
- `index.ts:351-353`：服务把 `waitForTreeWork` 直接委托给 manager。
- 实测（隔离真实宿主 + 确定性模型，不调用外部模型）：
  - 两个 running 指导会话存在时，`subagents.waitForTreeWork(root)` 2.5s 未返回（超时）；
  - 客户端任务视图出现 `指导: …` 子代理条目（catalog 渲染）；
  - `tools.view(agent)` 能看到 `list_agents`/`send_message`，模型可以列到这些会话（我们已用逐 Agent 包装 + `tools.guard` 自行隐藏，但那属于应用层成本）。

### Alternatives considered

1. **继续用包装**（现状）：goal driver 里替换 `subagents` 门面、shield 包装父 Agent 的三个方法、模型侧逐 Agent 包装工具。可用，但每个小版本都要重新核对私有行为；0.2.1→0.2.2 已经坏过 3 处。
2. **客户端接管第三方侧栏 tab**：在旧版里靠替换 `dsh-better-sidebar` 的 `subagent` tab 组件隐藏会话。它把插件和第三方组件的内部结构绑死，正是我们这次想摆脱的。
3. **`session.fork({ agentPreset })`**（另一份草案）：如果 fork 能换 preset，我们的场景可以完全不做子代理，上述三个副作用一起消失。这是我们更偏好的形态；`internal` 标记则是给"确实需要子代理语义（冷恢复、inbox、树内工具）"的插件兜底。
4. **什么都不做**：任务列表出现非任务条目、goal 轮次可能被陪伴会话卡住，只能由每个插件各自打补丁。

### Scope

小到中：一个可选字段 + 一个 capability + catalog 版本兼容 + 客户端过滤 + `waitForTreeWork` 过滤 + 测试。默认行为不变，向后兼容；不涉及私有 manager 字段。

### 补充

我们已在 0.2.2-rc.5 上核对过公共面（`startActivation/registerProvider/listDescendants/namesOf/resolveName/waitForTreeWork`、`tools.guard`、`sidebarRightTabs` 都在，`tools.get(name)` 只查全局视图、需按 Agent scope 读）。如果 `internal` 可用，我们会删掉 goal facade 与 shield 对 wait/通知的补丁，只保留模型可见性的守卫。

---

## 三、可选的英文摘要（放在正文末尾或评论区）

> **Summary.** A Host plugin can start a long-lived companion conversation as a local continuable subagent (custom `agentPreset`), but 0.2.2-rc.5 forces three workarounds: every local child enters the parent catalog (task list), `waitForTreeWork(root)` joins it while it runs, and a cold-resumed settlement with `delivery: 'parent'` injects a `Background subagent …` notice into the main conversation. We currently patch a private `subagents` facade in the goal driver and wrap the parent Agent's `followup/steer/inject`; three of five such patches broke between 0.2.1-rc.3 and 0.2.2-rc.5. Request: add optional `internal?: boolean` to `SubagentStartRequest` plus `capabilities.internal`, with the catalog recording it (clients hide by default), `waitForTreeWork` ignoring internal members, and `delivery` defaulting to `caller`. Default behavior unchanged.

---

## 四、如果维护者接受、要提 PR（备查）

改动面（按 0.2.2-rc.5 的包结构）：

1. `packages/subagent/subagent/src/types.ts`：`SubagentStartRequest.internal?: boolean`；`SubagentCapabilities.internal: boolean`；`SubagentActivationSpec` 自动继承。
2. `packages/subagent/subagent/src/catalog.ts`：catalog 事件加 `internal?: true`（`SUBAGENT_CATALOG_VERSION` 升到 4，读取侧兼容 v0–v3）。
3. `packages/subagent/subagent/src/manager.ts`：`startLocal/startExternal` 把 `internal` 写进 catalog；`waitForTreeWork` 跳过 internal 成员（仍保留 resident 与 disposal 语义）。
4. `packages/subagent/subagent/src/index.ts`：`assertCapabilities` 接受 `internal`，并要求 provider 声明；`startActivation` 透传。
5. `packages/subagent/subagent/src/projection-types.ts`：`SubagentCatalogEntry.internal?: boolean`。
6. `packages/client/ui-subagent`：任务视图默认过滤 internal 条目（或折叠分组）。
7. 测试：internal 子代理运行时不阻塞 `waitForTreeWork`；任务视图不显示；cold resume 仍可用；不传 `internal` 时行为与旧版一致；catalog v0–v3 仍可读。
8. 文档：`docs/upgrade-guide/` 视情况补一条（默认行为不变）。

## 五、我们自己的验收标准（issue 被实现后）

- 指导会话不出现在客户端任务视图；
- 有指导会话在跑时 `waitForTreeWork(root)` 立即返回 false/不阻塞；
- 冷恢复后的结算不注入主对话，无需包装父 Agent；
- 可以删除 goal driver 里的 `subagents` 门面和 shield 的三个方法包装；
- 模型可见性（`list_agents` 隐藏、控制工具拒绝）仍由插件用 `tools.guard` + 逐 Agent 包装自行决定。
