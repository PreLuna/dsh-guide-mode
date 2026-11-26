# 规格：V1 指导流程交付（合并 → 提交 → 隔离装机 → 五场景验收）

> 状态：草案（2026-11-26），待确认测试缝隙后定稿
> 来源：本会话对「强化指导模式」的核对与结论（[审计报告](../../evidence/v1-flow-audit-2026-11-26/report.md)）
> 关联：[指导流程 V1](../GUIDE-FLOW.md)、[验收清单](../ACCEPTANCE-V1.md)、[限制与兼容](../LIMITS.md)
>
> **2026-11-26 修订说明**：本规格中的“五场景全 pass 才收口”与场景 3/4/5 判据已被 [依据对齐交接](v1-context-alignment-handoff-2026-11-26.md) 修订。保留以下历史事实；当前验收范围以 [ACCEPTANCE-V1.md](../ACCEPTANCE-V1.md) 为准：场景 3、4 本轮验收，场景 5 延期、非阻断、不计通过。不要把本文当最新运行事实。

---

## Problem Statement（问题陈述）

维护者现在无法回答一个最基本的问题：**机器上跑的指导模式，是不是仓库里这份代码？**

- V1 的适配层（4 个工具 + 状态块）、`guide-engine` 纯核心和 5 份流程文档只存在于工作区，从未提交（29 项改动、HEAD 仍是 11-25 的 `f9e624a`）。
- 发布包里的 preset 仍是 persona-only（3284 字节、3 个文件），live 之所以能用，是因为有人手工复制了一份开发副本；一旦在管理页重装或修复，V1 就会消失。
- live 的 `store.js` 比源码旧一版（11:08 vs 16:05），缺少「refresh 不得改写事实覆盖」的修复；在这个版本上跑验收，场景 3 会假通过。
- 五场景验收只完成了 1 个（冷启动），其余没有证据；自动测试虽全绿，但只证明适配层行为，不证明会话时序。
- 同一项目有两份工作副本（`指导模式` 与 `test`），各自有一半事实，谁提交、谁发布没有结论。

结果是：任何“已经能用”的判断都建立在不可复现的现场上。

## Solution（方案）

把 V1 从工作区带到「可证明可用」，固定为四段、可回退的路径：

1. **合并**：选定唯一主仓库，把另一份里独有的 6 个修复与文档迁入，删除/冻结临时副本，形成单一事实源。
2. **提交**：拆成 fix 与 docs 两次提交，提交前 `npm test` 全绿、工作区干净。
3. **隔离装机**：在隔离 profile + 独立实例里，用仓库已有脚本把 preset 指向当前源码；不动 live，保存文件级恢复记录；装后用 SHA256 逐文件核对“装的就是源码”。
4. **五场景验收**：按 [验收清单](../ACCEPTANCE-V1.md) 在隔离实例里跑五个场景，证据入 `evidence/`；全部通过才算 V1 可用。

发布与 live 升级**不在本规格内**：验收通过后另立规格。这样失败重跑不会消耗版本号，也不会把未验收的代码推到用户机器上。

## User Stories（用户故事）

1. As 维护者, I want 两份工作副本合并成一份, so that 提交与发布不再出现两个事实源。
2. As 维护者, I want 迁入的每个文件有逐文件 diff 依据, so that 我能确认没有夹带无关修改。
3. As 维护者, I want 提交拆成 fix 与 docs 两次, so that 回滚其中一类不会牵连另一类。
4. As 维护者, I want 提交前自动测试全绿, so that 提交基线可复核。
5. As 复核者, I want 一条命令核对“安装副本 vs 源码”逐文件哈希, so that 验收对象明确，不靠记忆。
6. As 验收者, I want 在隔离 profile 与独立实例里安装当前源码, so that 我的 live 环境在验收期间不受影响。
7. As 验收者, I want 装机前有文件级恢复记录, so that 装机失败可以退回原状态。
8. As 验收者, I want 装机只用仓库已有脚本, so that 不引入口头约定或手工魔法。
9. As 验收者, I want 装完后确认 refresh 不再改写事实覆盖, so that 场景 3 的判定不被旧 bug 污染。
10. As 验收者, I want 场景 1 用一句模糊需求触发, so that 冷启动分支被真正检验。
11. As 验收者, I want 场景 2 绑定一个真实完成的工作项, so that `done` 与 `verified` 的区分被检验。
12. As 验收者, I want 场景 3 在主会话产生新轮次后再开指导线程, so that 覆盖关系判定被检验。
13. As 验收者, I want 场景 3 明确检查“不读父会话后续轮次”的边界, so that 指导不会假装知道新进展。
14. As 验收者, I want 场景 4 能构造前置未满足与用户暂缓两种情况, so that `needsConditions` / `paused` 不被误判成结束。
15. As 验收者, I want 场景 5 用已停用的技能触发加载失败, so that `requested → failed` 的记录顺序被检验。
16. As 验收者, I want 场景 5 验证失败后给出替代路径, so that 用户不会卡在一个不可用技能上。
17. As 验收者, I want 每个场景留下输入原文、简报前后与判定, so that 结论可复查。
18. As 验收者, I want 一张汇总表, so that 通过/失败与证据位置一眼可见。
19. As 验收者, I want 失败项写明现象、复现步骤与代码位置, so that 修复不需要重新摸索。
20. As 维护者, I want 失败后只重跑受影响场景加全量测试, so that 修复不重复全部成本。
21. As 维护者, I want 验收通过之前不发版, so that 版本号不被用来掩盖问题。
22. As 维护者, I want 发布缺口（preset 仍是 persona-only）写在文档里, so that 别人不会误重装。
23. As 未来的指导会话, I want 本次结论写进项目简报, so that 新线程不需要重新证明。
24. As 未来的贡献者, I want 规格写明边界, so that V2 需求不会被塞进这次交付。
25. As 用户, I want 验收期间还能正常使用 live 指导模式, so that 验收不打断日常。
26. As 用户, I want 失败时直接看到“下一步做什么、要不要我决定”, so that 不是我替 AI 管流程。

## Implementation Decisions（实现决策）

**主仓库与合并**

- 主仓库定为 `D:\files\Project\指导模式`：完整简报（v39，W1–W9）、23 条决策、`evidence/`、`dist/` 与历史提交都在那里。
- `test` 视为临时副本：迁出独有的 6 个代码文件与本轮文档后冻结；不作为提交或发布来源。
- 迁移清单：`guide-preset/store.js`（D16 修复）、`guide-preset/test/adapter.test.mjs`（回归测试）、4 个 `guide-manager/test/*fixtures*.mjs` 与 `baseline-source.mjs`（复制过滤器改为相对路径，避免仓库目录名为 `test` 时整棵被过滤）、5 份流程/验收文档、本次审计证据目录。
- **不手工改写** `.guide/PROJECT.md`；审计结论由指导会话通过工具写入主仓库简报。

**提交**

- 两次提交：`fix: preset refresh coverage and fixture path filter`、`docs: record V1 flow status and acceptance checklist`。
- 提交前：`npm test` 全绿；`git status` 干净；不含临时文件、日志与缓存。

**装机（隔离环境）**

- 运行环境：隔离 profile + 独立 DSH 实例（仓库既有验收做法），live 保持不动。
- 安装方式：`scripts/workspace.mjs prepare` 生成计划，审阅后用 `scripts/apply-profile.ps1` 应用；应用前停 Host，保存文件级恢复记录。
- 装后核对：preset 目录与工作区源码逐文件 SHA256 一致；`guide_brief refresh` 不再改变 `observedThrough.at`。
- 回退：用恢复记录还原 profile；必要时重新安装原缓存包。

**验收**

- 唯一判据来源是 [验收清单](../ACCEPTANCE-V1.md)；证据目录 `evidence/guide-flow-v1-acceptance-<日期>/`。
- **历史判据（已被 2026-11-26 交接修订）**：五场景全 pass 且 `npm test` 全绿 → V1 可用；任一 fail → 记录后修复，只重跑受影响场景 + 全量测试。
- **当前判据**：场景 3、4 真机证据 + `npm test` 全绿可按修订范围收口；场景 5 延期、非阻断、不计通过；不得把旧 2/5 静默改写成更多场景已通过。
- 场景 5 的临时停用（`to-spec` 或 `writing-plans`）属于历史方案；本轮不执行，不扩建技能事件追踪。

**版本与发布（记录约束，不在本次执行）**

- 组件版本不得复用已发布号（`1.1.0`/`1.1.1`/`1.2.0`/`1.2.1` 已占用）；发版时 preset 建议 `1.3.0`，其余组件保持 `1.2.1`，除非兼容闭包要求。
- 发布标签建议 `guide-v1.7.0`；同版本改字节会被发布校验拒绝。

## Testing Decisions（测试决策）

- **好测试的标准**：只断言外部行为——工具的输入/输出、`.guide/PROJECT.md` 的结果、状态块渲染；不断言内部函数与实现细节。
- **自动化**：仓库级 `npm test`（当前 43 个套件）作为提交门槛；D16 的回归断言放在适配层测试里（refresh 不改 `observedThrough`，但更新 `evidenceCheckedAt`）。
- **发布产物**：沿用既有 release 测试（固定 commit 构建、SHA 校验、同版本拒绝），本规格不新增。
- **真机**：按 2026-11-26 修订范围执行场景 3、4 并留档；场景 5 延期、非阻断、不计通过；场景 3 必须在新代码上跑，否则结果无效。
- **测试缝隙（待确认）**：
  1. 适配层工具边界（`guide_brief`/`guide_next`/`guide_prepare`/`guide_update` + 状态块）——已有 harness，最高缝隙，优先复用；
  2. 仓库测试入口（`npm test`）——提交门槛；
  3. 隔离 profile 的真实 UI（独立实例）——五场景唯一能覆盖会话时序与 UI 的缝隙。
  不新增框架和缝隙；若确认后需要第四条，再单独提出。

## Out of Scope（不在范围）

- 发版、live 升级、link → release 迁移（验收通过后另立规格）。
- V2 能力：读父会话后续轮次、面板摘要 UI、跨会话文件锁、多指导协同。
- 其他验证缺口：真实 Edge 的 link 迁移 UI、硬中断注入、G0 版本重验等（见 [限制与兼容](../LIMITS.md) 第 4 节）。
- `guide` skill 是否随插件发布（未决 U3）。
- 两棵工作树的 git 历史合并；只合并文件内容。

## Further Notes（补充）

- **issue tracker 未配置**：仓库没有 issue 模板或 tracker 配置。本规格先落盘为文档；要发布到 tracker，需要先配置（`/setup-matt-pocock-skills`）或明确授权用 `gh issue create`。
- **已知产品缺口**：`guide_update` 没有修改目标的动作，而流程要求“需求改变先更新目标/范围”；本次不修，记为后续工作项。
- **时间线事实**：`test` 副本创建于 15:41；两处修复在 16:01–16:05；live 副本停在 11:08，早于修复。
- **验收环境选择**：选隔离 profile 而不是 live link，是为了遵守“先用隔离 profile 验证、不用开发路径覆盖 live 发布包”的既有原则；代价是 live 仍停在旧副本，直到下一份发布规格执行。
