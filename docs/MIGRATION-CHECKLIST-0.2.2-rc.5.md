# 迁移执行清单：DSH 0.2.2-rc.5（路线 B）

> 配套设计：[迁移设计](MIGRATION-0.2.2-rc.5.md)　制定日期：2026-12-02
> 用法：在新会话里先读设计文档，再按本清单逐条执行；每条的"验证"是完成判据，不做完不勾。
> 前置事实：宿主 0.2.2-rc.5 已安装；8 个包 peer 仍钉 0.2.1-rc.3；面板当前被兼容门禁用（预期）。

## 阶段 0：准备

- [x] 0.1 记录基线：`& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop ls 2>&1 | Select-String "incompatible"`，确认只剩 5 个 `@local/dsh-guide-*`。
- [x] 0.2 建分支：`git switch -c feat/dsh-0.2.2-rc.5`（从当前默认分支切）。
- [x] 0.3 记录插件版本基线到 `evidence/` 或 CHANGELOG 草稿：`guide-panel 1.2.1 / guide-preset 1.4.7 / guide-manager 1.4.2` 等（以 `dsh plugin ls` 输出为准）。
- [x] 0.4 确认本地能跑通现有检查：`npm test`、`npm run repo:check`、`node scripts/validation/compat-matrix.mjs`（基线应全绿或记录已知失败）。

完成判据：分支建立、基线命令输出已留档。

## 阶段 1：版本门（peer + engines）

- [x] 1.1 八个包 `package.json`：
  - `guide-admission`、`guide-shield`、`guide-panel`、`guide-goal-adapter`、`guide-preset`、`guide-sidebar-adapter`、`guide-manager`、`guide-engine`（有 `dsh` 字段的按实际）。
  - 把 `@deepseek-ai/dsh-*` 的精确 peer（`0.2.1-rc.3` / `4.0.5` 等）改为宽范围：`">=0.2.2-rc.5 <0.3.0"`；`@deepseek-ai/cordis` 按宿主实际版本范围写宽。
  - 每个包增加/更新 `engines: { "dsh": ">=0.2.2-rc.5 <0.3.0" }`。
- [x] 1.2 根 `package.json` 的 `engines.node` 与本地 node 对齐（宿主自带 24.21.0；本机 `node -v` 为准）。
- [x] 1.3 验证：`npm run repo:check`；重新打包后 `dsh plugin ls` 对 8 个包零兼容告警（此步可用临时 profile 或直接安装验证，见 6.2）。
- [x] 1.4（清单外，已确认）`guide-manager` 退役宿主精确钉版：`dshGuide.host` 改版本范围、删除 `build` 与 `dshGuide.artifacts` 逐字节校验；宿主不匹配只在明确冲突时阻断。见 `evidence/migration-0.2.2-rc.5-2026-12-02/stage1/report.md`。

完成判据：8 个包的 manifest 不再钉死单个宿主版本。

## 阶段 2：退役源码哈希 → 特性探测

- [x] 2.1 `guide-admission/index.js`：删除 `sources` 哈希表与 `createHash` 校验；改为探测 `foldSubagentDescriptor`/`SubagentError` 为函数，失败则 `sourceError` 降级。
- [x] 2.2 `guide-shield/contracts.js`：删除 `hashes`/`clientHashes`；改为探测 `foldSubagentDescriptor` 与宿主服务（`agents.get`/`sessions.get`/`sessionQuery.observeSession`）；`baseline` 字符串改成"版本范围 + 探测结果"。
- [x] 2.3 `guide-panel/model-projection.js`：删除 `SUPPORTED_SOURCE` 哈希与 `readFileSync` 校验；改为探测 `tools.get/register/guard`、`subagents.listDescendants/namesOf/resolveName`。（与 3.2/3.3 一次改到位）
- [x] 2.4 `guide-goal-adapter/index.js`：删除 `driverUrl`/`driverHash` 计算；`createAdapter` 改为探测 `apply`/`inject` 形状，并移除 `DRIVER_HASH`/`JOIN_HASH` 比较（改由 4.2 的 `waitForTreeWork` 存在性判定）。
- [x] 2.5 `guide-sidebar-adapter/index.js`：删除 `REVIEWED_CLIENT`/`REVIEWED_MODULES`/better-sidebar 版本判断；`getState` 改为探测 `sidebarRightTabs.register` 是否存在（侧栏改造见阶段 5）。
- [x] 2.6 把探测集中到一处（建议 `guide-*/compatibility.js` 或新文件 `probe.js`），返回 `{ok, missing[], reason}`，供各包复用。→ 各包自己的 compatibility/contracts 模块，admission 导出 `probeService()`。
- [x] 2.7 验证：`npm test`；人为删改一个探测点（临时改代码）确认进入 `unsupported` 且 reason 明确。→ 失败路径由单测覆盖（`tools-guard-unavailable`、`unsupported-subagent-contract`、`identity-contract` 等）；53/53 通过。

完成判据：代码里不再有 `sha256` 源码比较；探测失败路径有测试覆盖。

## 阶段 3：工具面（guard + list_agents）

- [x] 3.1 在 `guide-panel` 宿主侧注册 `ctx.tools.guard`：
  - 仅处理 `send_message`/`interrupt_agent`；
  - 用 `subagents.resolveName(exec.agent, args.agent, exec.signal)` 解析目标；
  - 目标属于指导会话 → 返回 `{ reason: CONTROL_DENY_REASON }`；
  - 解析失败/非指导目标 → 返回 `undefined`（放行）。
  → 实测：0.2.2 的 guard 是**同步**调用，`resolveName` 无法在 guard 内 await；经确认采用“同步 guard（已知指导）+ 一层 async execute 包装（精确 resolveName）”。
- [x] 3.2 删除 `model-projection.js` 里对 `send_message`/`interrupt_agent` 的 `execute` 包装与 `tools.register` 观察者；保留 `list_agents` 的过滤（见 3.3）。→ 观察者已删；按上一条的决定保留一层薄包装。
- [x] 3.3 `list_agents` 过滤改为薄包装：从 `subagents.listDescendants(root.id)` 取行 → 用 `namesOf`/`resolveName` 判定指导 → 过滤后再交给原定义；不再依赖 `/list-agents` 子路径与模块身份。
- [ ] 3.4 验证：
  - [x] `npm test`（工具面单测）；
  - [ ] 隔离 profile 冒烟：让模型调 `send_message` 指向指导 → 被拒且原因可见；调 `list_agents` → 无指导行。（待 6.3）

完成判据：控制拦截走 `tools.guard`；`list_agents` 过滤只依赖公共数据。

## 阶段 4：子代理面（准入 / goal / 盾牌）

- [x] 4.1 `guide-admission/core.js`：
  - 删除 `MATERIALIZE_SHA256`、`manager.materialize` 包装与 `resident/rootPools/materializations` 依赖；
  - 改为包装公共 `subagents.startActivation`（或 provider 内部计数），保留 `reserve=2 / maxGuides=4` 语义与错误码 `ACTIVATION_LIMIT_REACHED`；
  - `shape()` 只探测 `startActivation/registerProvider/listDescendants`。
- [x] 4.2 `guide-goal-adapter/core.js`：`manager.waitForChildren` → `subagents.waitForTreeWork`；门面只覆盖该方法；删除 `functionHash` 比较。
- [x] 4.3 `guide-shield/core.js`＋`identity.js`：保留 `followup/steer/inject` 包装；启动探测三方法存在性，缺失则 `unsupported` 并打日志；身份读取优先用 `subagents.namesOf`，保留 `snapshotEvents` 兜底。
  → 实现为 `probeAgentMethods()` + 启动日志 + 逐父会话 `partial`；身份读取仍以 `snapshotEvents` 为主，`namesOf` 只用于工具面寻址（`namesOf` 不携带 provider 信息，无法判定指导）。
- [ ] 4.4 验证：并发第 5 个指导被拒；goal 续轮不被指导阻塞；冷恢复结算不进主对话（三条都要在隔离 profile 实测）。（待 6.3）

完成判据：四条行为在 0.2.2-rc.5 上实测通过，且不依赖任何私有 manager 字段。

## 阶段 5：侧栏自有 tab

- [x] 5.1 `guide-panel` 客户端：`ctx.sidebarRightTabs.register({ id:'@local/dsh-guide-panel', kind:'guide-panel', title, priority:'extension' })`。→ 已用官方 registry 注册（id/kind 保持 `guide-panel` 以兼容已保存的布局），本轮补显式 `priority: 'extension'`。
- [x] 5.2 `ctx.slots.inject('sidebar.right.pane.tab', …)` 注册 body（key=上面的 id），body 复用现有面板组件；`sidebar.right.pane.tab.title` 注册标题。
- [x] 5.3 打开路径：把现有"打开指导面板"的入口改为 `sidebarRight.openTab('guide-panel')`（或等价的公开入口）；不再调用 better-sidebar 的 `getTab('subagent')`。
- [x] 5.4 `guide-sidebar-adapter` 改为只做"可选分区注入"；若无法在 0.2.2 上稳定注入，先保持 `unsupported` 但不影响主面板。→ 去掉 `dsh.client` 注入，宿主侧只读探测并保持 unsupported。
- [ ] 5.5 验证：面板能打开/关闭；与 better-sidebar 升级解耦（把 better-sidebar 临时升到更高版本不影响面板）。（待 6.3）

完成判据：不再修改第三方 tab 描述符；面板可独立打开。

## 阶段 6：验证与收尾

- [x] 6.1 `npm run repo:check`、`npm test`、`node scripts/validation/compat-matrix.mjs`。→ 53/53、repo:check 通过、C-1…C-8 通过（C-9/C-10 与基线同为设计内 blocked）。
- [ ] 6.2 隔离 profile 安装（沿用现有脚本：`npm run pack:local` + `scripts/install-guide-integration.mjs` 或既有流程），确认 `dsh plugin ls` 零告警。
- [ ] 6.3 隔离 profile 冒烟脚本（按设计文档第 7 节 7 条验收）逐条勾。
- [ ] 6.4 更新 `CHANGELOG.md` 与相关 docs（`LIMITS.md` 的支持范围、`INSTALLATION.md` 的升级步骤）。
- [ ] 6.5 记录回滚点：迁移前 tag + `package.json.bak-*` + 本机 `.guide-manager` tgz 缓存位置。
- [ ] 6.6 本机桌面 profile 受控升级：先停服务/备份，再装新 tgz；失败按 6.5 回滚。

## 阶段 7：完成定义

全部勾选后应满足设计文档第 7 节的 7 条验收；若某条暂不可达（例如宿主缺能力），在 `LIMITS.md` 记录缺口与降级行为，不要用 `allow-version` 掩盖。

## 附：常用命令

```powershell
# 宿主版本
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" --version

# 兼容门
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop ls 2>&1 | Select-String "incompatible"

# 仓库检查 / 单测 / 兼容矩阵
npm run repo:check
npm test
node scripts/validation/compat-matrix.mjs
```
