# 迁移设计：DSH 0.2.2-rc.5（路线 B：收敛到公共扩展点）

> 状态：已执行完成（执行清单 36/36，2026-12-03 收口）　制定日期：2026-12-02
> 目标宿主：DSH **0.2.2-rc.5**（本机已安装）　插件现状：8 个 `@local/dsh-guide-*` 包，peer 钉 0.2.1-rc.3
> 执行任务拆解见 [迁移执行清单](MIGRATION-CHECKLIST-0.2.2-rc.5.md)；当前已知问题入口见 [历轮问题与原因汇总](ISSUE-REVIEW.md)

## 1. 目标

1. 8 个包在 0.2.2-rc.5 上能装、能加载、面板可用；
2. O6 防护（隐藏指导行、拦截控制工具）、准入、结算防护、goal 适配**不静默失效**——失效时必须进入已知的 `unsupported` 降级并留下 reason；
3. **去掉"每次宿主小版本升级都要手改代码"的根源**：运行时不再钉源码字节哈希，改为公共 API 特性探测；
4. 侧栏不再寄生 `dsh-better-sidebar` 的 `subagent` tab，改用官方 `sidebarRightTabs` 注册自有 tab。

## 2. 版本事实（2026-12-02 实测）

- 宿主：桌面 App 与 CLI 均为 `0.2.2-rc.5`，自带 node 24.21.0 / pnpm 11.28.5；
- 兼容门：`dsh plugin ls` 报 5 个包不兼容（`@local/dsh-guide-{admission,goal-adapter,manager,panel,shield}`），其余包干净；
- 插件包 peer 仍钉 `0.2.1-rc.3`；`guide-shield/contracts.js` 的 `baseline` 也写着 0.2.1-rc.3。

## 3. 断点清单（代码为证）

| 文件 | 旧假设 | 0.2.2-rc.5 现实 | 影响 |
|---|---|---|---|
| `guide-panel/model-projection.js` | `import('@deepseek-ai/dsh-tool-subagent-control/list-agents')` | 子路径自 0.2.2-alpha.2 删除 | 导入抛错 → O6 整体 `unsupported` |
| 同上 | 控制工具读 `args.agent_id` | 参数改为 `args.agent`（名字），配 `subagents.resolveName` | 拦截不生效 |
| 同上 | `list_agents` 行含 `id`/`parent` | 行是 `{name, status, description}`，数据源 `subagents.listDescendants` | 过滤不生效 |
| `guide-admission/core.js` | `shape()` 要求 `manager.assertLiveParent`；`MATERIALIZE_SHA256` | `assertLiveParent` 已不存在 | 绑定失败 → 准入 `unsupported` |
| `guide-goal-adapter/core.js` | `manager.waitForChildren` + `JOIN_HASH` | 改名为 `waitForTreeWork` | 适配器回退原生 |
| `guide-sidebar-adapter/index.js` | better-sidebar `0.28.2` + client 哈希 | 本机已升 `0.33.0` | 侧栏适配 `unsupported` |
| 各包 `package.json` | peer `0.2.1-rc.3` | 宿主 0.2.2-rc.5 | 兼容门禁用整行 |

## 4. 目标架构（B 路线）

### 4.1 版本门与探测（替代哈希）

- 每个包 `package.json` 增加 `engines.dsh: ">=0.2.2-rc.5 <0.3.0"`，删除精确 peer 版本（peer 保留包名与宽范围）。
- 删除运行时的源码 sha256 校验：`guide-admission/index.js`、`guide-shield/contracts.js`、`guide-panel/model-projection.js`、`guide-goal-adapter/index.js`、`guide-sidebar-adapter/index.js`。
- 改为启动时**一次**探测（只探公共 API，失败带 reason 降级）：

| 探测点 | 判据 |
|---|---|
| `subagents` | `startActivation/registerProvider/namesOf/resolveName/listDescendants/waitForTreeWork/rootOf` 均为函数 |
| `tools` | `register/get/guard` 均为函数 |
| 工具契约 | `tools.get('list_agents').output.schema` 行字段含 `name`；`send_message.parameters` 含 `agent` |
| 会话 | `session.snapshotEvents/inheritedEventCount/isOwnSeq`；`header.agentPreset` |
| 折叠 | `foldSubagentDescriptor` 为函数（保留最小 fixture 断言） |
| Agent | `agent.followup/steer/inject` 均存在（盾牌用） |
| 宿主服务 | 沿用 `guide-panel/compatibility.js` 现有清单 |
| preset 侧 | `sessionProjections.register/stateOf`、`systemPrompt.context`、`shell.resolve/execute`、`fs.resolve/stat/readText`、`skills.get/list` |

探测只能保证形状，不保证语义；语义靠 `scripts/validation/compat-matrix.mjs` 与隔离 profile 冒烟。

> **实测补充（2026-12-03）**：上表 `tools` 一行写的是"`register/get/guard` 均为函数"，这在 0.2.2 只说明了形状。真实宿主上工具按 **Agent scope** 注册，`tools.get(name)`（不传 scope）只查全局视图、恒为 `undefined`；投影必须遍历 `agents.list()` + `tools.view(agent)`。详见 [迁移清单](MIGRATION-CHECKLIST-0.2.2-rc.5.md) 3.3 与 [限制](LIMITS.md)。

### 4.2 工具面

- **控制拦截**：改用公共 `ctx.tools.guard`。守卫取 `exec.agent` 与 `args.agent`，用 `subagents.resolveName(caller, name, signal)` 解析目标，命中指导会话则返回拒绝原因。删除 `tools.register` 包装与 `registry.get(module)` 依赖。
- **list_agents 过滤**：保留一层薄包装，但改为基于 `subagents.listDescendants` + `namesOf` 的公共数据；宿主没有"隐藏成员"能力，这是必要成本。

### 4.3 子代理面

- **准入**：补丁点从私有 `manager.materialize` 换到公共 `subagents.startActivation`（或 provider 内部计数），策略仍是 `reserve=2 / maxGuides=4`；不再依赖 `resident/rootPools/materializations`。
- **goal 适配**：门面改为覆盖 `waitForTreeWork`；保留"识别 `guide-fork` 子会话"的判定，但只走公共 `foldSubagentDescriptor` + `session.snapshotEvents`。
- **结算防护**：`followup/steer/inject` 包装保留（Agent 方法仍在），启动时探测存在性；缺失则降级并打日志。

### 4.4 侧栏

- 用 `sidebarRightTabs.register({ id: '@local/dsh-guide-panel', kind: 'guide-panel', title, priority: 'extension' })` 注册**页面型** tab（不设 `patterns`），body 沿用现有面板组件；
- 不再修改 better-sidebar 的 `getTab('subagent').component`，相应删除版本与 client 哈希检查；
- 原有"任务页分区"可作为可选的二次注入，但**不作为必需路径**。

### 4.5 本轮不做

- `fork + origin:'side' + agentPreset` 的平级会话形态：`session.fork` 在 0.2.3-alpha.3 仍无 `agentPreset`，等上游结论（issue 草案已备，暂不提交）。
- 不改 `guide-preset` 的 preset 组成与九个工具语义。

## 5. 公共扩展点对照（0.2.2-rc.5 已验证）

| 能力 | API | 状态 |
|---|---|---|
| 子代理 provider | `subagents.registerProvider/startActivation` | 存在 |
| 名字寻址 | `subagents.namesOf/resolveName/listDescendants/rootOf` | 存在 |
| 子代理等待 | `subagents.waitForTreeWork` | 存在（旧 `waitForChildren` 已删） |
| 工具守卫 | `tools.guard(guard)` | 存在 |
| 工具查询 | `tools.get(name, scope?, toolSet?)` | 存在 |
| 描述符 | `foldSubagentDescriptor`、`SubagentError` | 存在 |
| 会话事件 | `session.snapshotEvents/inheritedEventCount` | 存在 |
| 侧栏 tab | `sidebarRightTabs.register` + `sidebar.right.pane.tab` slot | 存在 |
| 宿主服务 | `sessionQuery.observeSession`、`workspaceRegistry.archiveSession`、`sessionTitle.rename`、`webServer.register`、`connection.requestRejection` | 全部存在 |

## 6. 风险与回滚

| 风险 | 应对 |
|---|---|
| 探测通过但语义变化（如结算通知字段） | 保留隔离 profile 冒烟：生成指导、发消息、看结算是否进主对话 |
| 自有 tab 与 better-sidebar 并存冲突 | 先确认当前生效的侧栏服务；保留"仅注册不打开"的开关 |
| 准入换锚点后并发计数偏差 | 以 `listDescendants` 实测计数并打日志，宁严不宽 |
| 升级失败 | 回滚到迁移前 tag；profile 侧保留 `package.json.bak-*` 与 tgz 缓存 |

## 7. 验收标准

1. `dsh plugin ls` 对 8 个包零告警；
2. 面板能在侧栏打开、能建指导会话、能发消息；
3. `list_agents` 不出现指导行；`send_message`/`interrupt_agent` 指向指导时被拒（模型可见原因）；
4. 第 5 个并发指导被拒（`reserve`/`max-guides` 语义不变）；
5. goal 续轮不被指导会话阻塞；
6. 冷恢复后的指导结算不进入主对话；
7. `npm run repo:check`、`npm test`、`scripts/validation/compat-matrix.mjs` 通过。
