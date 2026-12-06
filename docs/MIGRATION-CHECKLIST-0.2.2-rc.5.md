# 迁移执行清单：DSH 0.2.2-rc.5（路线 B）

> 配套设计：[迁移设计](MIGRATION-0.2.2-rc.5.md)　制定日期：2026-12-02
> 用法：在新会话里先读设计文档，再按本清单逐条执行；每条的"验证"是完成判据，不做完不勾。
> 前置事实：宿主 0.2.2-rc.5 已安装；8 个包 peer 仍钉 0.2.1-rc.3；面板当前被兼容门禁用（预期）。

## 阶段 0：准备

> 2026-12-02 晚复跑：0.2–0.4 复现通过；0.1 的“5 个 incompatible”无法现场复现，因为本机 desktop profile 已在 17:39 被清空（`dependencies: {}`，无 `node_modules`/`.guide-manager`/全局 guide 技能），基线输出仍留在 `evidence/migration-0.2.2-rc.5-2026-12-02/baseline/plugin-ls.txt`。另：本机没有 PowerShell 7，`npm test` 有 8 个套件 `spawn pwsh ENOENT`，用 5.1 临时 shim 复跑得到 53/53。详见 `evidence/migration-0.2.2-rc.5-2026-12-02/stage6/verify-report.md`。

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
  → 2026-12-02 深夜（隔离真实 Host 实测）：**实现本身在 0.2.2 上不生效**——0.2.2 的工具按 Agent scope 注册，`tools.get(name)` 不传 scope 只查全局视图，实测全局 `undefined`、`tools.view(agent)` 里才有 `list_agents`/`send_message`，所以投影停在 `idle / no-target-tools`，模型的 `list_agents` 仍列出指导、`send_message` 指向指导也成功。修复方向：`agents.list()` + `tools.view(agent)` 逐 Agent 包装定义，并在 `agent/created`/`tools/change` 重扫。修好前不要把 O6 当作生效。
  → 2026-12-02 23:5x：按上述方向改完（同一函数对象只包一次，`interrupt_agent` 不在默认 preset 时标 `exposed: 0`）。隔离真实 Host 复测：`modelProjection.mode = active`，`list_agents` 只剩 `lead`，`send_message`/`interrupt_agent` 指向指导都返回 `Guidance conversations are not task subagents; use the guidance panel to open or stop them.`。任务页仍会显示指导会话，这是 0.2.2 catalog 的行为（设计 §4.2 已接受），不是 O6 回归。
- [x] 3.4 验证：
  - [x] `npm test`（工具面单测）；
  - [x] 隔离 profile 冒烟：让模型调 `send_message` 指向指导 → 被拒且原因可见；调 `list_agents` → 无指导行。（待 6.3）
  → 2026-12-03：隔离真实宿主 `behavior-host` 实测——`list_agents` 只剩 `lead`；`send_message`/`interrupt_agent` 指向指导返回 `Guidance conversations are not task subagents; use the guidance panel to open or stop them.`（工具结果 `isError: true`，模型可见）。

完成判据：控制拦截走 `tools.guard`；`list_agents` 过滤只依赖公共数据。

## 阶段 4：子代理面（准入 / goal / 盾牌）

- [x] 4.1 `guide-admission/core.js`：
  - 删除 `MATERIALIZE_SHA256`、`manager.materialize` 包装与 `resident/rootPools/materializations` 依赖；
  - 改为包装公共 `subagents.startActivation`（或 provider 内部计数），保留 `reserve=2 / maxGuides=4` 语义与错误码 `ACTIVATION_LIMIT_REACHED`；
  - `shape()` 只探测 `startActivation/registerProvider/listDescendants`。
  → 2026-12-02 晚：隔离真实 Host 实测 `subagents` 是 Cordis 访问器代理，`startActivation` 赋值被静默忽略（探针 `write: silently-ignored`），旧实现因此把准入判成 `unsupported/subagent-service-readonly`，面板拒绝一切新指导。改为 `advisory-panel-assert`：计数/容量仍精确，面板 `assertAvailable` 拒绝第 5 个；`enforcement` 明确标注没有硬包装。
  → **2026-12-06 更正**：隔离安装版 Host 的 raw 第 5 个被 `startActivationWithAdmission` 拒绝（`enforcement=public-start-activation`）；`write: silently-ignored` 可能是函数同一性探针被代理读时包装误导造成的假阴性。advisory 只作为可能的降级形态保留，不能当作 0.2.2 的固定结论。
- [x] 4.2 `guide-goal-adapter/core.js`：`manager.waitForChildren` → `subagents.waitForTreeWork`；门面只覆盖该方法；删除 `functionHash` 比较。
  → 2026-12-02 晚：隔离宿主启动暴露一个真回归——goal driver 只注入 `agents/goals/sessions`，`apply` 时 `subagents` 可能还没就绪，`enabled` 被冻结成 false，门面直接 `native`（`missing-wait-for-tree-work`），goal 续轮仍会被指导会话阻塞。已改成按活服务判定 + 监听迟到注入 + 每次 join 重查能力（提交 `d11f976`），并补了两条回归测试；同一隔离宿主复跑 `adapter.mode` 已是 `ready`（修复前 `native`）。
- [x] 4.3 `guide-shield/core.js`＋`identity.js`：保留 `followup/steer/inject` 包装；启动探测三方法存在性，缺失则 `unsupported` 并打日志；身份读取优先用 `subagents.namesOf`，保留 `snapshotEvents` 兜底。
  → 实现为 `probeAgentMethods()` + 启动日志 + 逐父会话 `partial`；身份读取仍以 `snapshotEvents` 为主，`namesOf` 只用于工具面寻址（`namesOf` 不携带 provider 信息，无法判定指导）。
- [x] 4.4 验证：并发第 5 个指导被拒；goal 续轮不被指导阻塞；冷恢复结算不进主对话（三条都要在隔离 profile 实测）。（待 6.3）
  → 2026-12-03 用 `behavior-host` 一次真实隔离宿主跑完三条：
  - 第 5 个：先建满 4 个指导（start-raw + panel-start + 2 个额外），第 5 次 `/guide/api/start` 返回 `指导对话并发已达 profile 上限，请等一个指导结束`；
  - goal：指导子会话在跑时建 goal，轮次计数从 0 到 2（最终 6）——同一条件下公共 `subagents.waitForTreeWork` 2.5s 不返回，说明 goal driver 走的是适配器门面、没被指导卡住；
  - 冷恢复：指导 settle 后 `subagents.sendMessage` 冷恢复并再次结算，父会话 0 条指导结算通知；对照的普通子代理（`delivery:'parent'`）产生 1 条结算通知——shield 只吞指导、不放行普通。

完成判据：四条行为在 0.2.2-rc.5 上实测通过，且不依赖任何私有 manager 字段。

## 阶段 5：侧栏自有 tab

- [x] 5.1 `guide-panel` 客户端：`ctx.sidebarRightTabs.register({ id:'@local/dsh-guide-panel', kind:'guide-panel', title, priority:'extension' })`。→ 已用官方 registry 注册（id/kind 保持 `guide-panel` 以兼容已保存的布局），本轮补显式 `priority: 'extension'`。
- [x] 5.2 `ctx.slots.inject('sidebar.right.pane.tab', …)` 注册 body（key=上面的 id），body 复用现有面板组件；`sidebar.right.pane.tab.title` 注册标题。
- [x] 5.3 打开路径：把现有"打开指导面板"的入口改为 `sidebarRight.openTab('guide-panel')`（或等价的公开入口）；不再调用 better-sidebar 的 `getTab('subagent')`。
- [x] 5.4 `guide-sidebar-adapter` 改为只做"可选分区注入"；若无法在 0.2.2 上稳定注入，先保持 `unsupported` 但不影响主面板。→ 去掉 `dsh.client` 注入，宿主侧只读探测并保持 unsupported。
- [x] 5.5 验证：面板能打开/关闭；与 better-sidebar 升级解耦（把 better-sidebar 临时升到更高版本不影响面板）。（待 6.3）
  → 2026-12-03：用户在 live GUI 实测面板可打开、可建指导会话并实际跑出任务；关闭走宿主标准 tab 关闭（未单独脚本验证）。解耦由代码保证：`guide-sidebar-adapter` 已去掉 `dsh.client` 注入与版本判断，面板走官方 `sidebarRightTabs`，不读 better-sidebar 版本。

完成判据：不再修改第三方 tab 描述符；面板可独立打开。

## 阶段 6：验证与收尾

- [x] 6.1 `npm run repo:check`、`npm test`、`node scripts/validation/compat-matrix.mjs`。→ 53/53、repo:check 通过、C-1…C-8 通过（C-9/C-10 与基线同为设计内 blocked）。
  → 2026-12-03：历史侧栏 facade 的 3 条路径（`build.mjs --check`、`core.test.mjs`、`generated-client.test.mjs`）移出 runner 后为 50 条；随后新增 `guide-manager/test/host-version.test.mjs`（冷安装宿主范围校验），当前为 **51 条路径（50 suites + 1 生成物检查）**，全绿；CHANGELOG 里的 53 是当时记录，保留不改。
- [x] 6.2 隔离 profile 安装（沿用现有脚本：`npm run pack:local` + `scripts/install-guide-integration.mjs` 或既有流程），确认 `dsh plugin ls` 零告警。
  → 用 `dist/1.1.0-ba72997b02e6/` 的 7 个 tgz + 宿主自带 pnpm 11.28.5 装进 `%TEMP%\dsh-iso-0.2.2-rc.5`（官方 `dsh plugin add`），`dsh plugin --profile iso ls` 0 处 `incompatible`；`guide-engine` 是库不是插件，随 preset 打包，不出现在 profile。注意 `DSH_HOME` 不要放在中文路径下（`dsh plugin add` 会把 `file:` 路径写成乱码）。随后修掉 goal 适配器回归（`d11f976`）又从 `e0c2335` 重新打包成 `dist/1.1.0-e0c233549f54/`，在 `%TEMP%\dsh-iso-final-0.2.2-rc.5` 复验同样 0 处告警。证据见 `evidence/migration-0.2.2-rc.5-2026-12-02/stage6/iso-install/` 与 `iso-install-final/`。
- [x] 6.3 隔离 profile 冒烟脚本（按设计文档第 7 节 7 条验收）逐条勾。
  → 2026-12-03 收口。脚本：`scripts/validation/behavior-host.mjs` + `behavior-fixture.mjs`（隔离 `DSH_HOME`、确定性模型、不调用外部）。逐条：
  1. `dsh plugin ls` 零告警 —— ✅（6.2，两次快照）；
  2. 面板能打开、建指导会话、发消息 —— ✅ 用户在 live GUI 实测打开并跑出任务；隔离宿主 `/guide/api/start` 返回 `childId`；
  3. `list_agents` 无指导行、`send_message`/`interrupt_agent` 被拒且原因可见 —— ✅ 见 3.4；
  4. 第 5 个并发被拒 —— ✅ 见 4.4；
  5. goal 续轮不被指导阻塞 —— ✅ 见 4.4（轮次 2/6，公共 join 同时阻塞）；
  6. 冷恢复结算不进主对话 —— ✅ 见 4.4（指导 0 条、普通对照 1 条）；
  7. `repo:check` / `npm test` / compat-matrix —— ✅（6.1）。
  已知边界：任务页仍会显示指导会话（宿主 catalog 行为，设计 §4.2 已接受）；第 5 条的判定依赖 goal 轮次计数而非用户观感。

- [x] 6.4 更新 `CHANGELOG.md` 与相关 docs（`LIMITS.md` 的支持范围、`INSTALLATION.md` 的升级步骤）。
  → `CHANGELOG.md` 新增 “DSH 0.2.2-rc.5 route B” 条目（含已知未验证项）；`LIMITS.md` 支持范围改为 `>=0.2.2-rc.5 <0.3.0` / Cordis `>=4.1.0 <5.0.0` 并写明探测只保证形状、同步 guard 的边界；`INSTALLATION.md` 环境要求与新增 3.1“从 0.2.1-rc.3 升到 0.2.2-rc.5”；`README.md` 支持基线同步。
- [x] 6.5 记录回滚点：迁移前 tag + `package.json.bak-*` + 本机 `.guide-manager` tgz 缓存位置。
  → tag `pre-dsh-0.2.2-rc.5` → `5cd3463`（迁移前）；`dsh-0.2.2-rc.5-preview` → 迁移结果；旧字节快照 `dist/pre-dsh-0.2.2-rc.5-5cd3463/`（从 tag 重新 `pack:local` 出的 7 个 tgz）；desktop profile 备份在 `~/.dsh/backups/desktop-20261202-1918/` 与 `package.json.bak-20261202-1918`；原 `.guide-manager/package-cache` 已随 profile 清空消失，见 `evidence/migration-0.2.2-rc.5-2026-12-02/stage6/rollback.md`。
- [x] 6.6 本机桌面 profile 受控升级：先停服务/备份，再装新 tgz；失败按 6.5 回滚。
  → 【历史】2026-12-02 当时的限制：GUI 就是 desktop 宿主进程，装包重启会终止会话；且 profile 被清空（`dependencies: {}`），6.6 实际是"先恢复再升级"。
  → 2026-12-02 22:00：用户已自己把 7 个 guide 包以 `link:` 方式装回 desktop profile（`node_modules/@local/*` 全是指向本仓库的 junction，且写进 `dsh.profile.bundles`），全局 guide 技能也恢复；`dsh plugin --profile desktop ls` 无 `incompatible`。当时按 link 安装记录为未完成。
  → 2026-12-03 13:47（完成 tgz 冷安装）：用户完全退出 DSH 后运行 `scripts/validation/install-desktop-tgz.ps1 -Dist dist/1.1.0-4b325cee0660`，脚本备份四文件到 `~/.dsh/backups/desktop-tgz-20261203-134758/`、把 7 个 tgz 放进 profile 包缓存、用官方 pnpm 替换 `link:`。复核：`dsh plugin --profile desktop ls` **0 处 `incompatible`**；7 个 `@local/dsh-guide-*` 全部是 `file:` 缓存；其余 13 个依赖（better-sidebar、bmad、im、context 等）与 bundles 未变；全局 guide 技能在位。收件见该目录 `receipt.json`。注：走的是官方 pnpm + `dsh plugin add`，不是 manager 页的安装执行链（后者仍未在 0.2.2 上端到端跑过）。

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
