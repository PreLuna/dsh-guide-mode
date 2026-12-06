# 文档

2026-12-04：`guide-v1.7.0` 已发布（preset 1.4.8 / 组件 1.2.2 / manager 1.4.3），本机已升级、guide skill 5.5 已同步。以下历史口径保留。先读 [历轮问题与原因汇总](ISSUE-REVIEW.md)，需要代码事实再看 [契约](GUIDE-STATE.md)，需要原始轮次再看 [测试记录](INTEGRATION-TEST.md)。

> **标注说明（2026-12-03）**：上一段是 2026-12-01 的历史状态。此后运行时已迁到 DSH 0.2.2-rc.5（见 [迁移清单](MIGRATION-CHECKLIST-0.2.2-rc.5.md)），并完成了 O6、准入、goal、shield、manager 的实测；受影响的旧文档用 **【历史】** / **【现状】** 标注，旧实现不删除、只标注。

## 先区分：运行指令与说明文档

| 类型 | 位置 | 是否被插件读取 |
|---|---|---|
| preset persona | `guide-preset/cordis.patch.yml` | 是，每轮注入 |
| 9 个工具 + 状态块 | `guide-preset/tools/*.js`、`guide-preset/state-block.js` | 是（仅 `guide` preset；主会话不可用） |
| `guide` skill 源 | `guide-preset/skill/SKILL.md` | 复制到 `%DSH_HOME%/skills/guide/SKILL.md` 后由指导会话加载 |
| 项目状态 | `.guide/PROJECT.md` | 是，工具读写 |
| 本目录及根 README、CHANGELOG | `docs/`、`README.md` | 否，只给人看 |

## 指导能力

| 文档 | 内容 |
|---|---|
| [历轮问题与原因汇总](ISSUE-REVIEW.md) | 问题去重、已修/复发/后置、原因置信度与统一研究边界；当前问题清单只在此维护 |
| [当前集成测试](INTEGRATION-TEST.md) | 1.4 契约收口、迁移、逐条验收、跨会话与重启测试 |
| [说明准确性复测记录与原操作单](EXPLANATION-RETEST.md) | 已完成 A–D/E1 的方法、结果和限制；不是新的测试任务 |
| [指导流程](GUIDE-FLOW.md) | 八步流程、触发时机、资格过滤、技能复用、停止条件、怎么判断可用 |
| [项目简报与工具契约](GUIDE-STATE.md) | schema 2、九种业务动作、九工具、诊断/概览/交接、迁移与证据来源 |
| [W5 体验验收留存](W5-EXPERIENCE-TEST.md) | 已收尾的体验标准与历史方法，不要求再次恢复 W5 |
| [技能分档](GUIDE-SKILLS.md) | auto / consent / user / pending、执行边界、当前代码行为 |

## 使用与运维

| 文档 | 面向 | 内容 |
|---|---|---|
| [长期路线](ROADMAP.md) | 维护者 | 规划方向与每版收尾规则；不是实现事实 |
| [安装与升级](INSTALLATION.md) | 用户 | 环境、首次安装、升级、迁移、缓存、回退 |
| [使用指南](USER-GUIDE.md) | 用户 | 指导会话、goal、sidebar、归档、管理页 |
| [维护与恢复](MAINTENANCE.md) | 维护者 | 目录、备份、事务、硬中断恢复、发布运维 |
| [限制与兼容](LIMITS.md) | 所有人 | 支持范围、未实现、验证缺口、已知代码/策略冲突 |

## 架构与开发

| 文档 | 面向 | 内容 |
|---|---|---|
| [架构](ARCHITECTURE.md) | 开发者 | 包结构、Host 服务、事务与安全边界 |
| [迁移设计：0.2.2-rc.5](MIGRATION-0.2.2-rc.5.md) | 维护者 | 路线 B 目标架构、断点事实、公共扩展点对照与验收标准 |
| [迁移执行清单：0.2.2-rc.5](MIGRATION-CHECKLIST-0.2.2-rc.5.md) | 维护者 | 分阶段任务、涉及文件、验证判据与回滚 |
| [上游反馈草案与填写入口](upstream/README.md) | 维护者 | 1 个上游、5 个候选、4 个 Discussion 议题；拆分方式、社区参考、填写顺序和未来 PR 框架 |
| [上游功能候选分析](UPSTREAM-PRS.md) | 维护者 | 命令目录、陪伴会话、创建准入、工具策略的原始技术依据与关系 |
| [历史 issue 草案：subagent internal](UPSTREAM-ISSUE-subagent-internal-2026-12-03.md) | 维护者 | 原始证据留存；当前与 fork 方案合并到 D02 讨论，旧投稿步骤不再沿用 |
| [约束对照](CONSTRAINTS.md) | 维护者 | 指导模式 vs 教练模式：约束分层、六个执行缺口、优先级 |
| [预设工具取舍](PRESET-TOOL-TRADEOFFS.md) | 维护者 | 缺失工具的逐项收益/代价/结论/重评条件，改工具面前先看 |
| [开发](DEVELOPMENT.md) | 开发者 | 本地环境、测试、构建、发布流程 |
| [变更记录](../CHANGELOG.md) | 所有人 | 版本发布内容 |

## 历史文档

2026-11-27 起，旧的研究报告、交付规格、交接文档和验收清单已删除；其中仍然有效的结论已并入 `GUIDE-STATE.md`、`GUIDE-FLOW.md` 和 `LIMITS.md`。原始执行证据仍保留在 `evidence/`，不随文档维护。

当前项目状态以 [`.guide/PROJECT.md`](../.guide/PROJECT.md) 为准。

问题研究以 ISSUE-REVIEW 为入口，公开字段以 GUIDE-STATE 为准，发布组合与个人本机安装分别记录。历史施工/安装记录里的“当前”仅指当时，不直接作为现在的待办。文档整理不会自动更新运行提示或项目状态。
