# 指导插件 v1.8 / v2.2 收敛设计（草案）

> 状态：草案 · 2026-12-04
> 基线：DSH `0.2.2-rc.5`；preset `1.4.8`；组件 `1.2.2`；manager `1.4.3`；guide skill `5.5`
> 版本号暂定，最终以发布为准。

## 1. 目标与原则

- **先稳定 2–3 个小版本，再收口**：v1.8、v2.0、v2.1 以稳定为主，v2.2 再做删除/合并。
- **旧 schema 4 / 旧 6 组件目录**在窗口内继续可读、可装、可回滚；不提前引入 schema 5。
- **sidebar 先退役，不删除**；**admission 先保持独立**，v2.2 再评估合并。
- 删除“看起来能用、实际不工作”的死路径；保留仍有价值的维护者工具。
- 不改 runtime 核心：panel 创建/继承/归档、shield 结算、goal 并行、preset 九工具与授权/证据链保持。

## 2. 现状与阻断

### 2.1 组件现状

| 组件 | 当前状态 | 说明 |
|---|---|---|
| 指导预设 `guide-preset` | 就绪 | persona、九个 guide 工具、命令、guard、engine |
| 指导面板 `guide-panel` | 就绪 | 创建/继承/归档、`/guide/api`、模型投影 |
| 准入控制 `guide-admission` | 就绪 | 4 个指导 / 保留 2 个名额；隔离 Host 上包装生效（`public-start-activation`），但依赖赋值、per-tree/异步、冷恢复不覆盖 |
| 结算防护 `guide-shield` | 就绪 | 独立 Host 服务，丢弃迟到结算 |
| goal 适配 `guide-goal-adapter` | 就绪 | 与原 driver 成对，父 goal 续轮 |
| 任务页适配 `guide-sidebar-adapter` | 已停用 / 退役候选 | 只剩只读探测；不再提供任务页视图 |
| 指导管理 `guide-manager` | 就绪 | 安装/升级/恢复/卸载/迁移/缓存 |

### 2.2 P0：指导子会话没有 `/guide-mode` 命令

**现象**

从右侧栏进入指导模式后，子会话里有九个 `guide_*` 工具和指导 persona，但 `/guide-mode` 命令不可用；老版本（0.2.1 时代）正常。

**根因**

这不是 Host 没有注册命令。Host 侧 `guide-preset/commands.js` 在 guide preset 挂载时调用 `ctx.commands.register({ name: 'guide-mode', ... })`；行为宿主测试也证明 `ctx.commands.execute(childAgent, '/guide-mode discuss')` 能执行。

问题在客户端：DSH `0.2.2-rc.5` 的 `dsh-client-ui-commands` 在生成命令目录时，对任何带 `subagentAddress` 的会话直接返回空目录：

```text
if (sessions.subagentAddress(sessionId) !== undefined) return []
```

指导子会话是 `subagentchat` 会话，必然带 subagent 地址；因此客户端既不会列出 `/guide-mode`，也不会把输入交给 Host 执行。老版本的成功路径没有经过这条 subagent 会话限制（当时可能不是 subagent 地址，或客户端未做此过滤）；0.2.2 客户端把这条限制加在了所有 subagent 会话上。

**修复选项**

| 方案 | 做法 | 评价 |
|---|---|---|
| **A. 上游修复（推荐）** | 在 `dsh-client-ui-commands` 中允许 `mode === 'continuable'` 的子代理会话加载命令目录；`one-shot` / `unknown` 仍保持无命令面 | 最干净，恢复原生 `/guide-mode`；需要 DSH 源码改动并重新构建/安装 |
| **B. 面板命令控制台（回退）** | 在指导面板增加一个命令入口，调用新的 `/guide/api/command` 路由；路由取子 Agent 后执行 `ctx.commands.execute(childAgent, line)` | 不依赖 DSH 上游；但不是原生斜杠命令，体验略差 |
| **C. 客户端 contribution** | 在 guide presets 的 client 扩展注册 `commandUi` contribution，选中后用 `ctx.remote.commands.execute(childSessionId, line)` 执行 | 可以出现原生菜单项；但带参数命令需要 popupSelect 二次交互，代码量和边界都更大 |

> 2026-12-05 证据更新：仅改客户端过滤不足以恢复命令。通用 `commands.list` / `execute` 的 `agent` lookup 对 `origin: subagent` 返回 `session/agent-busy`（live 子 Agent 也一样）；方案 A 必须同时设计 Host 侧子会话命令入口。详见 [D01](upstream/D01-continuable-commands.md)。

**建议**

- 产品长期走 **A**：允许 continuable 子代理会话拥有命令面，保留 one-shot/unknown 只读。
- 若当前 live 0.2.2 无法改 DSH 源码，v1.8 先用 **B** 保持可用，并在 `LIMITS` 中如实标注“原生 `/guide-mode` 待上游修复”。
- v2.2 前视 A 是否落地，再决定是否移除 B。

**P0 验收**

- 指导子会话中 `/guide-mode discuss`、`/guide-mode plan W1`、`/guide-mode execute W1` 均可用。
- one-shot / unknown 子代理仍不出现命令面。
- 主会话的 `/guide-mode` 不因修复而获得额外权限。

## 3. 决策摘要

| 项 | v1.8 | v2.0 / v2.1 | v2.2 |
|---|---|---|---|
| **P0 命令面** | 修复或提供面板回退 | 验证上游修复 | 收口 |
| **admission** | 保持独立包 | 保持独立 | 评估合并进 panel（建议合并） |
| **sidebar** | 标「已退役」，默认不装，不告警 | 同左 | 从新基线移除 |
| **schema 4 / 6 组件目录** | 完整支持 | 完整支持 | 只读兼容 |
| **schema 5 / 5 组件** | 不引入 | 不引入 | 引入 |
| **auto-archive** | 隐藏入口，删除失效实现 | 观察 | 决定重写或永久移除 |
| **link 迁移** | 从普通 UI 隐藏，保留 API | 观察 | 保留维护者入口 |

## 4. v1.8：稳定清理

### 4.1 P0 命令面

- 若采用 A：在 DSH 源码中放开 continuable 子代理的命令目录，补 one-shot/unknown 不回归的测试。
- 若采用 B：panel 增加命令入口和 `/guide/api/command`，Host 路由校验 receiving agent 是 guide 子会话；不接受任意 agent 或任意命令。
- 两种方案都更新 `LIMITS`、`USER-GUIDE` 和故障说明。

### 4.2 管理页与退役

- sidebar 增加 `deprecated: true` 语义：卡片显示「已退役」，不再显示「不支持」。
- `buildWarnings` 跳过 deprecated/optional 组件；sidebar 不再产生警告。
- 默认安装和 `installRecommended` 不再包含 sidebar；手动选择时标注「已退役，仅用于旧组合」。
- 修复 admission 卡片「服务未知」：manager 读取 async `state` 时等待或改用同步快照，显示 `active` / 实际 `enforcement`（`public-start-activation` 或 `advisory-panel-assert`）。
- 删除无兼容价值的死代码：`ARTIFACT_REQUIREMENTS`、`artifactHealthPasses`、artifact 分支；保留 schema 4 读取所需的 `host.betterSidebar` 字段。

### 4.3 Panel 与 auto-archive

- 删除 `betterSidebar` / `guideSidebarAdapter` 两个 client 注入和旧任务页 face；只保留自有 `sidebarRightTabs` 页签。
- 旧的 tab 清理逻辑保留一个升级版本，之后删。
- 隐藏 auto-archive 入口；删除基于 `native-materialize` / `poolId` / `busyIds` 的调度实现；保留 `archive` 配置解析和状态位，状态明确报 `unsupported`，不保留“能开但不工作”的假开关。

### 4.4 Link 迁移

- 从普通安装页隐藏；保留 `/migration/*` API 和「维护者工具」入口，或移到 `scripts/dev/link-migrate.mjs`。
- 文档说明：它迁移的是依赖来源 `link:` → `file:` tgz 缓存，不是运行时数据。

### 4.5 文档与测试

- README / LIMITS / ARCHITECTURE 收敛为“当前事实”，0.2.1 内容移入 HISTORY。
- 新增：干净 profile 安装、旧 profile 升级/回滚、sidebar 退役告警、admission 显示、panel/shield/goal 回归。
- 新增：指导子会话命令面回归（P0）。

### 4.6 明确不做

- 不删 sidebar 包；不合并 admission；不改 schema 4/6；不删旧 release 资产。

### 4.7 验收

- sidebar 禁用/退役后，管理页不再出现 sidebar 警告。
- admission 卡片显示真实 enforcement，不再「未知」。
- 指导子会话能用 `/guide-mode`（或明确的面板回退入口）。
- panel 创建、继承、归档正常；shield 结算、goal 并行正常。
- 旧 6 组件 profile 可升级、可回滚。

## 5. v2.0 / v2.1：稳定窗口

- 内部组件模型改为数据驱动（`order`、`required`、`recommended`、`deprecated`、`service`、`state`），但 **release 仍读写 schema 4/6**。
- 新增旧 profile 升级、回滚、缓存重建、link 迁移的回归测试。
- 增加「退役组件清理」dry-run：只生成计划，不执行。
- 不删除包、不合并 admission、不引入 schema 5。
- 用两个小版本观察真实使用，收集退役/合并的阻断点。

## 6. v2.2：收口

### 6.1 admission

- 若确认合并：把准入策略（4 个指导、保留 2 个名额、`assertAvailable`、state）移入 panel 内部模块；删除 `guide-admission` 包、依赖、bundle、patch 行、manager 行。
- 若不合并：保持 5 个运行组件，仅完成 sidebar 移除和 schema 5。

### 6.2 sidebar 与 schema 5

- 新 release 目录 schema 5：显式组件列表，不再要求“正好 6 个”；新安装默认 5 个组件（不含 sidebar）。
- sidebar 从新基线移除；旧 release 资产和 package cache 保留，用于旧组合恢复。
- schema 4/6 只读兼容：可恢复旧组合，不再用于新安装。

### 6.3 清理

- 退役组件清理事务：检测旧 profile 的 sidebar/admission，备份四文件，移除依赖、bundles、patch 行；保留会话、`.guide`、skill；失败可恢复。
- v2.3 再删除 schema 4 读取器和旧包残留。

## 7. 兼容与回滚

- v1.8–v2.1：schema 4/6 完整支持；旧 release 资产、缓存、回滚链保持。
- v2.2：新安装走 schema 5；旧组合只读恢复；至少保留一个版本的过渡窗口。
- `.guide` 项目 schema 1 只保留 `migrate` 路径，不做完整旧读。
- P0 修复不改变命令的授权语义；只恢复“命令能在指导子会话被接收”。

## 8. 风险

- **P0 上游修复**依赖 DSH 客户端改动；若上游不接受，长期保留面板回退会增加一处并行入口。
- 删死代码可能影响隐藏旧路径：以旧 profile 回归测试兜底。
- admission 显示修复涉及 manager 读取方式：只改显示，不改准入判定。
- 用户可能仍手动安装已退役 sidebar：卡片明确标注“仅用于旧组合”。
- auto-archive 被隐藏后，已开启的用户会看到“不支持”：文档说明并在 v2.2 决定是否重写。
- 旧 schema 4/6 的兼容代码在窗口内会增加测试矩阵，但这是稳定优先的必要成本。

## 9. 开放问题

- P0 走 A（上游）还是先 B（面板回退）？需要确认 live 0.2.2 能否接受 DSH 源码补丁。
- v2.2 是否确定合并 admission？（建议是，v2.1 结束再拍板）
- schema 4 读取器是 v2.3 删除，还是再留一个小版本？
- auto-archive 永久移除，还是保留接口等重写？
- link 迁移放隐藏 manager 入口，还是 `scripts/dev/`？
- 设计文档最终放 `docs/` 还是 `openspec/`？
