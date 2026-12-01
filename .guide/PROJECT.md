# 项目简报

> 更新：2026-11-29T06:25:06.349Z · 版本 63 · 更新者：main:codex
> 写入者类型：main；覆盖关系：未知

## 目标

帮助不熟悉软件开发的人看懂项目、决定下一步，并把下一步变成 AI 能执行的具体任务。

## 现在

W5 V1 验收（本项目 3–5 轮） — 完成（待验证）

## 工作项

- [x] **W1** V1 方向、规格与项目简报 — 已验证
  - 为什么：给后续工具一个可验证的数据契约
  - 此项验收沿用历史记录；未被转换为新版证据或授权。
  - 证据：file docs/GUIDE-PROJECT-TEMPLATE.md；file docs/RESEARCH-PRESET-MECHANISMS.md；用户确认 用户要求补充 basis.writerKind 与 confirmation 证据类型，并同意开始纯核心（2026-11-25 对话）（确认 V1 方向、规格与项目简报可作为后续契约）
  - 验证：已通过 / user confirmation
- [x] **W2** guide-engine 纯核心 — 已验证
  - 为什么：把 parse / validate / merge / next / freshness / skillPolicy 做成可测函数
  - 完成标准：核心模块可独立运行；52 tests pass；三处规则修正符合用户反馈
  - 此项验收沿用历史记录；未被转换为新版证据或授权。
  - 证据：command guide-engine: node --test --test-isolation=none（52 tests pass）；file guide-engine/core/index.js；用户确认 用户确认：六组底层能力独立实现没有问题（2026-11-25 对话）（同意在此基础上修正三处规则并补流程层）
  - 验证：已通过 / user confirmation
- [x] **W3** 技能三档清单定稿 — 已验证
  - 为什么：决定 guide_prepare 的 auto / consent / user
  - 完成标准：三档清单、停用替代、执行边界写入 docs/GUIDE-SKILLS.md；代码常量同步；用户可复核
  - 此项验收沿用历史记录；未被转换为新版证据或授权。
  - 前置：用户要求最后定清单（2026-11-26）（met）
  - 证据：file docs/GUIDE-SKILLS.md；file guide-engine/core/skill-policy.js；用户确认 用户要求最后定 W3 清单（2026-11-26 对话）（用户确认三档清单可定稿）
  - 验证：已通过 / user confirmation
- [x] **W4** 4 个工具与状态块实现 — 已验证
  - 为什么：让指导会话真正使用项目简报
  - 完成标准：4 个工具 + 状态块在 guide preset 注册；adapter/acceptance 测试覆盖
  - 此项验收沿用历史记录；未被转换为新版证据或授权。
  - 证据：command node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs（13 adapter/acceptance tests pass）
  - 验证：已通过 / command
- [x] **W5** V1 验收（本项目 3–5 轮） — 完成（待验证）
  - 为什么：验证用户是否还能说清在做什么、为什么、下一步、要决定什么
  - 完成标准：用户能用自己的话说清：现在在做什么、为什么、下一步是什么、需要决定什么
  - C1：用户能用自己的话说清现在在做什么及哪些技术工作已完成（user，必需）
  - C2：用户能说明为什么建议当前下一步（user，必需）
  - C3：用户能说明下一步具体做什么、何时算完成（user，必需）
  - C4：用户能区分需要自己决定的取舍与 AI 自行处理的实现细节（user，必需）
  - 证据：session ab697c76-eb90-4ac2-b36b-d5d879906b16（场景2指导子会话：核对文件、W1 verified、W2 next、最终回复）；session 4330aeb6-32b4-4dc2-8d9d-29d5da9659a9（场景3指导子会话：实际读取、修正 W1、next W2、最终回复）；session b6cecadb-2a87-49c6-bb07-0798c1bb31e3（场景4指导子会话：无下一步、最终回复与正常结束）；file evidence/guide-flow-v1-acceptance-2026-11-26/STATUS.md（技术验收材料齐全；使用体验尚未让用户确认）；session w5-experience-check-2026-11-27（用户能说出 W5/V1 使用体验验收和“体验确认”，但明确表示不清楚、对接下来没有方向；未说清为什么做、下一步是什么、需要自己决定什么。本轮体验确认未通过；W5 保持 doing，不自动标通过。）；用户确认 用户 2026-11-27：暂停，现在收尾 W5（本轮体验确认未通过；用户选择暂停收尾）；用户确认 user:cmd-315770fb-2
  - 备注：2026-11-27 用户决定暂停并收尾本轮 W5；体验确认未通过（只知道在做 W5，未说清为什么、下一步、需要决定什么），不标 verified。技术验收 W8 保持 verified。；2026-11-28 按用户确认的推进顺序恢复，等待本人体验反馈，不因技术回归而标通过。；2026-11-29 用户在本 Codex 会话明确反馈复测通过，认可 W5 体验收尾。原生 session-848ebad0-8482-4b75-af2b-0573d3bac1b2 已通过真人 accept 确认 C1–C4（user:cmd-315770fb-2）；当前未调用 guide_verify，故仅记 done/待程序汇总，不冒充原生 verified，也不再重复要求体验测试。
- [x] **W6** 三处规则修正与指导流程层 — 已验证
  - 为什么：让下一步、技能授权、合并不确定性符合真实使用
  - 做完能解决：不再机械推荐阻塞项；技能权限与任务授权分开；合并保留待核实
  - 完成标准：三处规则有测试覆盖；八步流程能走通“我想强化指导模式”场景
  - 此项验收沿用历史记录；未被转换为新版证据或授权。
  - 证据：command guide-engine: node --test --test-isolation=none（52 tests pass）；file docs/GUIDE-FLOW.md；file guide-engine/core/next.js；file guide-engine/core/skill-policy.js；file guide-engine/core/merge.js；用户确认 用户确认：八步流程已基本覆盖目标，可作为 V1 流程骨架（2026-11-25 评审）
  - 验证：已通过 / user confirmation
- [x] **W7** 评审修正：冷启动、依据覆盖、结束判定、技能分档 — 已验证
  - 为什么：用户评审指出起部分支、保存时间冒充覆盖、无可行动项误判结束、技能分档偏差
  - 做完能解决：工作项为空时先澄清；事实覆盖与保存时间分开；无可行动项不误判结束；技能权限/同意/授权/范围分开
  - 完成标准：五个验收场景有测试/文档；无 eligible 分支测试通过；技能分档边界测试通过
  - 此项验收沿用历史记录；未被转换为新版证据或授权。
  - 证据：command guide-engine: node --test --test-isolation=none（58 tests pass）；file docs/GUIDE-FLOW.md；file docs/GUIDE-PROJECT-TEMPLATE.md；file guide-engine/core/next.js；file guide-engine/core/state.js；file guide-engine/core/skill-policy.js；用户确认 用户评审后要求开始适配层与 guide skill 改写（2026-11-25 对话）
  - 验证：已通过 / user confirmation
- [x] **W8** DSH 适配层与 guide skill 改写 — 已验证
  - 为什么：让指导会话真正读写项目简报、按流程选下一步、复用技能
  - 做完能解决：4 个工具 + 状态块在 guide preset 作用域可用；guide skill 改成项目陪同者
  - 完成标准：适配层单测通过；四工具注册；状态块可渲染；guide skill 可加载；按 2026-11-26 修订范围真机验收：场景1历史证据有效，场景2/3/4有完整证据，场景5延期且非阻断、不计通过
  - 此项验收沿用历史记录；未被转换为新版证据或授权。
  - 前置：W3 三档清单复核（met）
  - 证据：command guide-preset: node --test --test-isolation=none guide-preset/test/adapter.test.mjs（6 adapter tests pass）；file guide-preset/index.js；file guide-preset/store.js；file guide-preset/state-block.js；file guide-preset/skill/SKILL.md；file guide-preset/cordis.patch.yml；session b5297bd6-9048-4127-a680-55dd2f6e1267（指导会话读通 v10；guide_next / guide_prepare 写 .guide 被 FS_SANDBOX_DENIED（workspace-write）拒绝）；command guide-preset: node --test --test-isolation=none guide-preset/test/adapter.test.mjs（7 adapter tests pass；含 session sandboxPolicy 传递与错误原样显示）；file guide-preset/store.js；session 7cb72414-2761-49ed-8b9c-ed972dec34eb（父 session-8360843d；冷启动前 4 轮无 guide 工具；22:04 后 stage-complete/coverage 测试；W1 自我验证、W2-W4 未确认、guide_prepare invalid output）；session 522da230-47ef-45bc-bf33-7ca317562a02（父 session-5c3ca928；coverage 正确区分继承历史/简报；未确认就 init；stuck 场景绕过 guide_next；状态仍 W1）；command guide-preset: node --test --test-isolation=none guide-preset/test/adapter.test.mjs（10 adapter tests pass；guide_prepare 输出已 lossless；guide_update payload 改为 action-specific oneOf；add_work_item 支持 completionCriteria/outcome）；command node --test guide-preset/test/adapter.test.mjs（payload contract test）；command node --test guide-engine/test/next.test.mjs && node --test guide-preset/test/adapter.test.mjs（15 core next tests + 11 adapter tests pass；新增 reconcileNext：verified 后刷新 next/currentFocus；add_work_item 支持完成标准/产出）；command node --test guide-engine/test/next.test.mjs && node --test guide-preset/test/adapter.test.mjs（15 core next tests + 11 adapter tests pass；reconcileNext 在 verified 后刷新 next/currentFocus；真实 test 项目 v16 复核：next W1→W3、focus W2→W3）；command node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs（13 adapter/acceptance tests pass；cold-start + manual-failure 已覆盖）；command node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs（14 adapter/acceptance tests pass；add_unknown 保留 relevance/at）；command npm test（exit 0；resolve_unknown refresh、D16 refresh coverage、fixture path filter 均通过）；file guide-engine/core/next.js；file guide-preset/store.js；file guide-manager/test/baseline-source.mjs；session 57b2a614-6378-46fe-9a42-0def8f6093d9（隔离验收：场景1 pass（冷启动草案/两问/未确认不推进）；场景2 fail（无 set_goal，停在推理，未加 W2/docs 文件）；场景3-5 未执行）；file evidence/guide-flow-v1-acceptance-2026-11-26/report.md；file evidence/guide-flow-v1-acceptance-2026-11-26/report.md（场景1 pass；场景2两次 fail/环境阻塞；五场景1/5）；file evidence/guide-flow-v1-acceptance-2026-11-26/report.md（预置目标复跑仍被 ACL/启动阻塞；场景1 pass，五场景1/5）；file scripts/acceptance-isolated.py（隔离验收 harness：独立 home/profile/workspace、PID/端口/home 校验、只停隔离 PID、live 前后校验；当前卡在父会话完成后日志/指导子会话启动）；file evidence/guide-flow-v1-acceptance-2026-11-26/automated-2026-11-26/evidence/result.json（自动化跑通 setup/source-linked/host-started；父会话 turn 未完成，未启动指导子会话；五场景仍 1/5）；command npm test（exit 0；全部套件通过；核心 74 / 适配层+冷启动验收 19）；file evidence/guide-flow-v1-acceptance-2026-11-26/automated-2026-11-26-s2-current/evidence/result.json（场景2：W1 verified、next W2、最终回复与 completed turn/end）；file evidence/guide-flow-v1-acceptance-2026-11-26/automated-2026-11-26-s3/evidence/result.json（场景3：实际读取、W1 verified、next W2、观察记录更新、最终回复与 completed turn/end）；file evidence/guide-flow-v1-acceptance-2026-11-26/automated-2026-11-26-s4/evidence/result.json（场景4：next null、全部 verified、无 current 未知、最终回复与 completed turn/end）；file evidence/guide-flow-v1-acceptance-2026-11-26/STATUS.md（范围修订与结果；历史 2/5 保留）
  - 验证：已通过 / 隔离验收（场景2/3/4完整回复 + completed turn/end）+ npm test + 范围复核
  - 备注：场景5真实手动技能失败链路延期、非阻断、不计通过；本轮不扩建技能事件追踪。
- [x] **W9** payload 契约验收 — 已验证
  - 为什么：确认字段不再靠猜
  - 完成标准：正确字段成功写入；别名被拒绝；payload schema 按 action 区分
  - 此项验收沿用历史记录；未被转换为新版证据或授权。
  - 父工作项：W8
  - 证据：command node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs（13 adapter/acceptance tests pass；payload contract 覆盖）；command node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs（14 adapter/acceptance tests pass；add_unknown 保留 relevance/at）
  - 验证：已通过 / command
- [x] **W10** 授权与证据受控试点（1.3.1） — 已验证
  - 为什么：把纸面授权与自述证据接到实际宿主执行
  - 完成标准：授权守卫、真实检查与失效规则已实现；本地安装及基础入口已核对。此项不代替 W5 体验确认。
  - 此项验收沿用历史记录；未被转换为新版证据或授权。
  - 证据：file evidence/feedback-903dda02/live-audit.json（真实 1.3.1 安装及源码核对）；file evidence/feedback-903dda02/native-smoke-131/result.json（原生 SDK 与真实 CLI；不是完整 GUI 体验验收）
  - 验证：已通过 / 外部程序回归与安装核对；不是 DSH v2 回执
  - 备注：本会话的外部实测结论。未伪造原生会话回执，不授予任何 DSH 权限；不能凭此直接授权新变更归档。
- [x] **W11** 字段、工具和验收契约收口（1.4.0） — 已验证
  - 为什么：消除重复权限和无效入口，明确标准及证据归属
  - 完成标准：八工具收口；schema 1 备份迁移；逐条验收；跨会话证据与失效；完整回归及原生 SDK 检查通过；冷安装完成。真实重启与体验反馈独立记录。
  - 此项验收沿用历史记录；未被转换为新版证据或授权。
  - 证据：file evidence/contract-v2-2026-11-28/test-results-final.json（46 组程序回归通过）；file evidence/contract-v2-2026-11-28/native-smoke/result.json（原生服务注入、逐条验收和跨会话查询通过）；file evidence/contract-v2-2026-11-28/live-install/result.json（冷安装完成，等待用户重启）
  - 验证：已通过 / 外部程序回归与安装核对；不是 DSH v2 回执
  - 备注：本会话的外部实测结论。未伪造原生会话回执，不授予任何 DSH 权限；不能凭此直接授权新变更归档。

## 决策

- **D1** V1 指导模式定位 — 决定：项目陪同者：看懂项目、决定下一步、把下一步变成可执行任务；由：用户；理由：用户明确的新版定位；时间：2026-11-25T16:00:00+08:00
- **D2** 项目进度存哪里 — 决定：.guide/PROJECT.md（人读 + JSON 块），一个项目一份，不做插件存储；由：用户；理由：跟随项目、主会话可读、可进 git；时间：2026-11-25T16:20:00+08:00
- **D3** 是否设单写者 — 决定：不设；版本号 + 读改写 + 字段级合并；由：用户；理由：主会话也可能写结构化状态；时间：2026-11-25T16:20:00+08:00
- **D4** 是否读父会话后续轮次 — 决定：V1 不读；新开指导线程 + 读取项目文件刷新；由：用户；理由：避免实时同步导致副会话记忆混乱；时间：2026-11-25T16:20:00+08:00
- **D5** V1 是否做面板摘要 — 决定：不做；由：用户；理由：先把对话闭环跑通；时间：2026-11-25T16:20:00+08:00
- **D6** 技能调用策略 — 决定：auto / consent / user 三档；高影响文档或项目技能手动，低影响交互技能可自动或同意加载；由：用户；理由：用户按影响分级；时间：2026-11-25T16:50:00+08:00
- **D7** 是否记录技能已执行 — 决定：不记；技能只到 loaded，done / verified 记在工作项；由：AI 建议（待确认）；理由：没有通用执行事件；AI 建议，待用户确认；时间：2026-11-25T17:27:55+08:00
- **D8** guide skill 归属 — 决定：V1 保持用户级；后续评估随包发布；由：AI 建议（待确认）；理由：先降低打包复杂度；待确认；时间：2026-11-25T17:27:55+08:00
- **D9** 真实测试暴露的字段缺口 — 决定：basis 增加 writerKind（guide/main/manual）；证据增加 confirmation 类型；由：用户；理由：主会话手工创建与用户确认需要可表达；时间：2026-11-25T18:37:21+08:00
- **D10** 下一步如何选 — 决定：先资格过滤（目标关联/前置/可行动/未知相关性），排序只作参考；阻塞/未来项进 waiting；由：用户；理由：阻塞事项等外部条件时，有本地工作应先做本地工作；时间：2026-11-25T20:38:28+08:00
- **D11** 技能权限与任务授权如何区分 — 决定：分开 availability / permission / fit / authorization；已授权任务内不因换技能重复询问；skillEvents 分阶段记录；由：用户；理由：允许自动调用不等于获得所有操作权限，也不能每用技能都重新询问；时间：2026-11-25T20:38:28+08:00
- **D12** 合并与不确定性如何处理 — 决定：冲突保持 open；done/verified 冲突或完成标准变化标 needs-review；文件未变化不等于验证通过；由：用户；理由：合并成功不等于内容正确，必须保留待核实；时间：2026-11-25T20:38:28+08:00
- **D13** 指导流程层放哪 — 决定：八步流程写进文档和 guide skill/persona；不新增接口；复用现有技能；以本项目为验收；由：用户；理由：流程比接口数量更重要，技能里的专业方法不重写；时间：2026-11-25T20:38:28+08:00
- **D14** 修正 D7 的技能状态记录 — 决定：技能事件分 recommended / prepared / loaded / executed / verified；loaded ≠ executed；executed / verified 需证据；由：用户；理由：用户要求生成命令、加载、执行、验证分别记录；D7 的“只到 loaded”不再适用；时间：2026-11-25T20:39:38+08:00
- **D15** 没有工作项时怎么起步 — 决定：冷启动分支：查已有项目 → 少量关键问题 → 目标/范围/工作项/完成标准草案 → 用户整体确认；扩大范围需确认，已授权父工作项内拆分不需逐项确认；由：用户；理由：典型用户只有一个模糊想法，不能直接进入选工作项；时间：2026-11-25T20:59:19+08:00
- **D16** 如何表示掌握到最新进展 — 决定：分开 updatedAt（保存）/ observedThrough（实际读到的会话、轮次、文件）/ evidenceCheckedAt（证据核对）；coverage 用 observedThrough 比较；由：用户；理由：文件刚更新不代表看到主会话刚完成的工作；时间：2026-11-25T20:59:19+08:00
- **D17** 没有可行动下一步时如何判定 — 决定：区分 needsSetup / needsConditions / paused / conclude；只有全部完成或范围外才 conclude；由：用户；理由：前置未满足不能当结束，暂缓应暂停；时间：2026-11-25T20:59:19+08:00
- **D18** 技能分档的优先级与授权边界 — 决定：高影响清单优先于 frontmatter；技能同意与任务授权分开；副作用仅 write/execute；请求/加载/失败分别记录；由：用户；理由：实现偏差：implement 被 auto；read 授权仍 canExecute；/name 后直接记 loaded；时间：2026-11-25T20:59:19+08:00
- **D19** 技能表达与指导表达冲突时谁优先 — 决定：专业分析按技能；用户语言、每轮 1–2 问、进度解释按指导；用户说没看懂直接解释，不再确认启动解释技能；由：用户；理由：wait-what 的简化英语、grilling 的整组问题会与指导体验冲突；时间：2026-11-25T20:59:19+08:00
- **D20** 修正 D11 的授权措辞 — 决定：任务授权覆盖同一任务的执行，不替代技能级同意；consent 的 once/standing 单独记录；高影响清单优先于 frontmatter；由：用户；理由：D11 的“已授权任务内不重复询问”容易被理解为任务授权替代技能同意；D18 已分开，补一条明确修正；时间：2026-11-25T21:00:40+08:00
- **D21** 适配层放哪里 — 决定：放在 guide-preset 包内，随 preset 安装；纯 core 用同步副本；guide skill 保持用户级外部技能；由：AI 建议（待确认）；理由：六组件发布链不新增组件；预设行可直接引用自身包；skill 仍由用户/技能管理器维护；时间：2026-11-25T21:15:06+08:00
- **D22** 指导会话写 .guide 被沙箱拒绝怎么办 — 决定：适配层写文件时显式传 session sandboxPolicy；错误原样显示给用户；不靠放宽全局默认模式；由：AI 建议（待确认）；理由：ctx.fs 直接调用默认使用部署 workspace-write；会话 header 是 danger-full-access，传 session policy 才与会话一致；时间：2026-11-25T21:38:48+08:00
- **D23** W3 三档清单是否定稿 — 决定：按 docs/GUIDE-SKILLS.md：auto 8 项、consent 5 项、user 10 项；停用技能不推荐，teach 暂不进入三档；由：用户；理由：用户要求最后定清单；当前机器 skills-manager 停用 writing-plans 等 7 个技能；时间：2026-11-26T11:55:18+08:00
- **D24** 两份工作副本如何合并 — 决定：主仓库为 D:/files/Project/指导模式；迁入 test 独有的 6 个代码修复和验收/规格文档；不把 test v28 简报覆盖主仓库；由：用户；理由：test 是临时副本；主仓库有完整 W1-W9 与历史；先提交 fix/docs 两次再隔离验收；时间：2026-11-26T18:32:12+08:00
- **D25** 场景2验收构造 — 决定：预置已确定目标，不新增 guide_update set_goal；先修隔离验收路径再重跑场景2-5；由：用户；理由：用户选择 A；场景2仍被隔离 workspace ACL/指导子会话启动阻塞；时间：2026-11-26T18:56:00+08:00
- **D26** W8 完成标准与验收范围 — 决定：场景1历史证据有效；场景2/3/4有完整证据；场景5延期、非阻断、不计通过；W8 技术验收可 verified；W5 使用体验单独判断；由：用户；理由：按 v1-context-alignment-handoff-2026-11-26 修订旧五场景全 pass 要求，保留历史事实；时间：2026-11-27T00:16:43.963Z
- **D27** W5 是否随 W8 一起标记完成 — 决定：保持单独判断：已有真实对话材料，但尚未让用户用四问确认使用体验，不自动标通过；由：用户；理由：W5 是使用体验验收，W8 是技术验收；两者不能合并成一个完成结论；时间：2026-11-27T00:16:43.963Z
- **D28** W5 体验验收如何处理 — 决定：暂停并收尾 W5：本轮体验确认未通过，不标 verified；技术验收 W8 保持 verified；不新增工作项；由：用户；理由：2026-11-27 用户明确选择“暂停，现在收尾 W5”；只说清在做 W5 体验验收，仍无法说清为什么做、下一步、需要决定什么。；时间：2026-11-27T01:11:27.969Z
- **D29** 本轮契约收口的事实源与推进顺序 — 决定：项目事实、宿主权限与回执、OpenSpec 具体任务、BMAD 专业方法分别负责；先成果回填与契约，再接口瘦身和证据对应，最后独立进行 W5 体验确认。；由：用户；理由：用户明确同意建议和顺序并要求直接推进；实现细节由代理处理，不把程序测试当作用户理解确认。；时间：2026-11-28T09:02:55.997Z
- **D30** W5 用户体验验收的本轮结论 — 决定：用户认可 1.4.3 复测，W5 体验可以收尾；既有 C1–C4 原生确认保留，最终 verified 等待插件核验汇总。；由：用户；理由：用户明确要求收尾写入结论；实际 accept 会话只有指令和确认回执，没有模型轮次或 guide_verify 调用。；时间：2026-11-29T06:25:06.349Z

## 未决

- **U1** 三档技能各自包含哪些 — 影响：guide_prepare / 技能路由；状态：resolved
- **U2** 主会话写结构化状态走 guide skill 还是只追加 LOG.md — 影响：并发写与写入协议；状态：resolved
- **U3** guide skill 是否随插件发布 — 影响：版本一致性与安装；状态：open；以后才需要考虑
- **U4** .guide/ 是否进 git、哪些文件进 — 影响：协作与隐私；状态：open；以后才需要考虑
- **U5** consent 加载的同意流程与记录格式 — 影响：guide_prepare action=load；状态：resolved
- **U6** 主会话写结构化状态走 guide skill 还是只追加 LOG.md（延期自 U2） — 影响：并发写与写入协议；V1 验收后再定；状态：deferred；以后才需要考虑
- **U7** consent 加载的同意流程与记录格式（延期自 U5） — 影响：guide_prepare action=load；W8 五场景之后；状态：deferred；以后才需要考虑

## 下一步

- 下一步由 guide_next 根据当前记录计算，本文件不保存推荐。这里为空不代表项目完成；仍需核对进行中、阻塞和暂缓事项。

## 依据

- 本文件创建时间：2026-11-25T17:27:55+08:00
- 文档保存时间：2026-11-29T06:25:06.349Z
- 事实覆盖到：2026-11-29T06:25:06.349Z
- 证据检查：2026-11-29T06:18:01.813Z
- 写入者类型：main
- 覆盖关系：未知
- 实际读取：用户本 Codex 会话 2026-11-29：通过测试，个人认为指导模式 W5 已经可以收尾写进结论、DSH session-848ebad0-8482-4b75-af2b-0573d3bac1b2 command/run seq 4、command/done 与原生确认回执 user:cmd-315770fb-2、file guide-preset/commands.js、file guide-preset/tools/guide-verify.js

<!-- guide-state
{
  "schema": 2,
  "version": 63,
  "updatedAt": "2026-11-29T06:25:06.349Z",
  "updatedBy": "main:codex",
  "project": {
    "name": "dsh-guide-mode",
    "goal": "帮助不熟悉软件开发的人看懂项目、决定下一步，并把下一步变成 AI 能执行的具体任务。",
    "nonGoals": [
      "替代主会话的开发工作",
      "插件内部隐藏存储",
      "V1 做面板摘要 UI",
      "V1 读父会话后续轮次"
    ],
    "constraints": [
      "一个项目一份进度",
      "项目文件可被主会话读取",
      "不强制单写者",
      "技能调用尊重 invocation 策略"
    ]
  },
  "currentFocus": "W5",
  "workItems": [
    {
      "id": "W1",
      "title": "V1 方向、规格与项目简报",
      "why": "给后续工具一个可验证的数据契约",
      "status": "verified",
      "evidence": [
        {
          "kind": "file",
          "ref": "docs/GUIDE-PROJECT-TEMPLATE.md",
          "at": "2026-11-25T18:42:22+08:00"
        },
        {
          "kind": "file",
          "ref": "docs/RESEARCH-PRESET-MECHANISMS.md",
          "at": "2026-11-25T18:42:22+08:00"
        },
        {
          "kind": "confirmation",
          "ref": "用户要求补充 basis.writerKind 与 confirmation 证据类型，并同意开始纯核心（2026-11-25 对话）",
          "at": "2026-11-25T18:37:21+08:00",
          "note": "确认 V1 方向、规格与项目简报可作为后续契约"
        }
      ],
      "verification": {
        "status": "passed",
        "checkedAt": "2026-11-25T18:37:21+08:00",
        "method": "user confirmation",
        "legacy": true
      },
      "updatedAt": "2026-11-25T18:42:22+08:00",
      "updatedBy": "main:manual",
      "acceptanceCriteria": [],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 0
    },
    {
      "id": "W2",
      "title": "guide-engine 纯核心",
      "why": "把 parse / validate / merge / next / freshness / skillPolicy 做成可测函数",
      "status": "verified",
      "evidence": [
        {
          "kind": "command",
          "ref": "guide-engine: node --test --test-isolation=none",
          "note": "52 tests pass",
          "at": "2026-11-25T18:40:56+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-engine/core/index.js",
          "at": "2026-11-25T18:40:56+08:00"
        },
        {
          "kind": "confirmation",
          "ref": "用户确认：六组底层能力独立实现没有问题（2026-11-25 对话）",
          "at": "2026-11-25T20:38:28+08:00",
          "note": "同意在此基础上修正三处规则并补流程层"
        }
      ],
      "verification": {
        "status": "passed",
        "checkedAt": "2026-11-25T20:38:28+08:00",
        "method": "user confirmation",
        "legacy": true
      },
      "updatedAt": "2026-11-25T20:38:28+08:00",
      "updatedBy": "main:manual",
      "completionCriteria": "核心模块可独立运行；52 tests pass；三处规则修正符合用户反馈",
      "acceptanceCriteria": [],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 0
    },
    {
      "id": "W3",
      "title": "技能三档清单定稿",
      "why": "决定 guide_prepare 的 auto / consent / user",
      "status": "verified",
      "evidence": [
        {
          "kind": "file",
          "ref": "docs/GUIDE-SKILLS.md",
          "at": "2026-11-26T11:55:18+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-engine/core/skill-policy.js",
          "at": "2026-11-26T11:55:18+08:00"
        },
        {
          "kind": "confirmation",
          "ref": "用户要求最后定 W3 清单（2026-11-26 对话）",
          "at": "2026-11-26T11:58:23+08:00",
          "note": "用户确认三档清单可定稿"
        }
      ],
      "verification": {
        "status": "passed",
        "checkedAt": "2026-11-26T11:58:23+08:00",
        "method": "user confirmation",
        "legacy": true
      },
      "updatedAt": "2026-11-26T11:58:23+08:00",
      "updatedBy": "main:manual",
      "preconditions": [
        {
          "text": "用户要求最后定清单（2026-11-26）",
          "status": "met"
        }
      ],
      "completionCriteria": "三档清单、停用替代、执行边界写入 docs/GUIDE-SKILLS.md；代码常量同步；用户可复核",
      "acceptanceCriteria": [],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 0
    },
    {
      "id": "W4",
      "title": "4 个工具与状态块实现",
      "why": "让指导会话真正使用项目简报",
      "status": "verified",
      "evidence": [
        {
          "kind": "command",
          "ref": "node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs",
          "note": "13 adapter/acceptance tests pass",
          "at": "2026-11-26T11:55:18+08:00"
        }
      ],
      "verification": {
        "status": "passed",
        "checkedAt": "2026-11-26T11:55:18+08:00",
        "method": "command",
        "legacy": true
      },
      "updatedAt": "2026-11-26T11:55:18+08:00",
      "updatedBy": "main:manual",
      "completionCriteria": "4 个工具 + 状态块在 guide preset 注册；adapter/acceptance 测试覆盖",
      "acceptanceCriteria": [],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 0
    },
    {
      "id": "W5",
      "title": "V1 验收（本项目 3–5 轮）",
      "why": "验证用户是否还能说清在做什么、为什么、下一步、要决定什么",
      "status": "done",
      "evidence": [
        {
          "kind": "session",
          "ref": "ab697c76-eb90-4ac2-b36b-d5d879906b16",
          "note": "场景2指导子会话：核对文件、W1 verified、W2 next、最终回复",
          "at": "2026-11-27T00:16:43.963Z"
        },
        {
          "kind": "session",
          "ref": "4330aeb6-32b4-4dc2-8d9d-29d5da9659a9",
          "note": "场景3指导子会话：实际读取、修正 W1、next W2、最终回复",
          "at": "2026-11-27T00:16:43.963Z"
        },
        {
          "kind": "session",
          "ref": "b6cecadb-2a87-49c6-bb07-0798c1bb31e3",
          "note": "场景4指导子会话：无下一步、最终回复与正常结束",
          "at": "2026-11-27T00:16:43.963Z"
        },
        {
          "kind": "file",
          "ref": "evidence/guide-flow-v1-acceptance-2026-11-26/STATUS.md",
          "note": "技术验收材料齐全；使用体验尚未让用户确认",
          "at": "2026-11-27T00:16:43.963Z"
        },
        {
          "kind": "session",
          "ref": "w5-experience-check-2026-11-27",
          "note": "用户能说出 W5/V1 使用体验验收和“体验确认”，但明确表示不清楚、对接下来没有方向；未说清为什么做、下一步是什么、需要自己决定什么。本轮体验确认未通过；W5 保持 doing，不自动标通过。",
          "at": "2026-11-27T00:53:20.871Z"
        },
        {
          "kind": "confirmation",
          "ref": "用户 2026-11-27：暂停，现在收尾 W5",
          "at": "2026-11-27T01:11:27.969Z",
          "note": "本轮体验确认未通过；用户选择暂停收尾"
        },
        {
          "kind": "confirmation",
          "ref": "user:cmd-315770fb-2",
          "at": "2026-11-29T06:18:00.250Z",
          "sessionId": "session-848ebad0-8482-4b75-af2b-0573d3bac1b2",
          "criterionIds": [
            "C1",
            "C2",
            "C3",
            "C4"
          ],
          "evidenceEpoch": 0
        }
      ],
      "verification": {
        "status": "none"
      },
      "updatedAt": "2026-11-29T06:25:06.349Z",
      "updatedBy": "main:codex",
      "completionCriteria": "用户能用自己的话说清：现在在做什么、为什么、下一步是什么、需要决定什么",
      "note": "2026-11-27 用户决定暂停并收尾本轮 W5；体验确认未通过（只知道在做 W5，未说清为什么、下一步、需要决定什么），不标 verified。技术验收 W8 保持 verified。；2026-11-28 按用户确认的推进顺序恢复，等待本人体验反馈，不因技术回归而标通过。；2026-11-29 用户在本 Codex 会话明确反馈复测通过，认可 W5 体验收尾。原生 session-848ebad0-8482-4b75-af2b-0573d3bac1b2 已通过真人 accept 确认 C1–C4（user:cmd-315770fb-2）；当前未调用 guide_verify，故仅记 done/待程序汇总，不冒充原生 verified，也不再重复要求体验测试。",
      "acceptanceCriteria": [
        {
          "id": "C1",
          "text": "用户能用自己的话说清现在在做什么及哪些技术工作已完成",
          "method": "user",
          "required": true
        },
        {
          "id": "C2",
          "text": "用户能说明为什么建议当前下一步",
          "method": "user",
          "required": true
        },
        {
          "id": "C3",
          "text": "用户能说明下一步具体做什么、何时算完成",
          "method": "user",
          "required": true
        },
        {
          "id": "C4",
          "text": "用户能区分需要自己决定的取舍与 AI 自行处理的实现细节",
          "method": "user",
          "required": true
        }
      ],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 1
    },
    {
      "id": "W6",
      "title": "三处规则修正与指导流程层",
      "why": "让下一步、技能授权、合并不确定性符合真实使用",
      "outcome": "不再机械推荐阻塞项；技能权限与任务授权分开；合并保留待核实",
      "completionCriteria": "三处规则有测试覆盖；八步流程能走通“我想强化指导模式”场景",
      "goalRelevance": "current",
      "status": "verified",
      "evidence": [
        {
          "kind": "command",
          "ref": "guide-engine: node --test --test-isolation=none",
          "note": "52 tests pass",
          "at": "2026-11-25T20:38:28+08:00"
        },
        {
          "kind": "file",
          "ref": "docs/GUIDE-FLOW.md",
          "at": "2026-11-25T20:38:28+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-engine/core/next.js",
          "at": "2026-11-25T20:38:28+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-engine/core/skill-policy.js",
          "at": "2026-11-25T20:38:28+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-engine/core/merge.js",
          "at": "2026-11-25T20:38:28+08:00"
        },
        {
          "kind": "confirmation",
          "ref": "用户确认：八步流程已基本覆盖目标，可作为 V1 流程骨架（2026-11-25 评审）",
          "at": "2026-11-25T20:59:19+08:00"
        }
      ],
      "verification": {
        "status": "passed",
        "checkedAt": "2026-11-25T20:59:19+08:00",
        "method": "user confirmation",
        "legacy": true
      },
      "updatedAt": "2026-11-25T20:59:19+08:00",
      "updatedBy": "main:manual",
      "acceptanceCriteria": [],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 0
    },
    {
      "id": "W7",
      "title": "评审修正：冷启动、依据覆盖、结束判定、技能分档",
      "why": "用户评审指出起部分支、保存时间冒充覆盖、无可行动项误判结束、技能分档偏差",
      "outcome": "工作项为空时先澄清；事实覆盖与保存时间分开；无可行动项不误判结束；技能权限/同意/授权/范围分开",
      "completionCriteria": "五个验收场景有测试/文档；无 eligible 分支测试通过；技能分档边界测试通过",
      "goalRelevance": "current",
      "status": "verified",
      "evidence": [
        {
          "kind": "command",
          "ref": "guide-engine: node --test --test-isolation=none",
          "note": "58 tests pass",
          "at": "2026-11-25T20:59:19+08:00"
        },
        {
          "kind": "file",
          "ref": "docs/GUIDE-FLOW.md",
          "at": "2026-11-25T20:59:19+08:00"
        },
        {
          "kind": "file",
          "ref": "docs/GUIDE-PROJECT-TEMPLATE.md",
          "at": "2026-11-25T20:59:19+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-engine/core/next.js",
          "at": "2026-11-25T20:59:19+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-engine/core/state.js",
          "at": "2026-11-25T20:59:19+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-engine/core/skill-policy.js",
          "at": "2026-11-25T20:59:19+08:00"
        },
        {
          "kind": "confirmation",
          "ref": "用户评审后要求开始适配层与 guide skill 改写（2026-11-25 对话）",
          "at": "2026-11-25T21:15:06+08:00"
        }
      ],
      "verification": {
        "status": "passed",
        "checkedAt": "2026-11-25T21:15:06+08:00",
        "method": "user confirmation",
        "legacy": true
      },
      "updatedAt": "2026-11-25T21:15:06+08:00",
      "updatedBy": "main:manual",
      "acceptanceCriteria": [],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 0
    },
    {
      "id": "W8",
      "title": "DSH 适配层与 guide skill 改写",
      "why": "让指导会话真正读写项目简报、按流程选下一步、复用技能",
      "outcome": "4 个工具 + 状态块在 guide preset 作用域可用；guide skill 改成项目陪同者",
      "completionCriteria": "适配层单测通过；四工具注册；状态块可渲染；guide skill 可加载；按 2026-11-26 修订范围真机验收：场景1历史证据有效，场景2/3/4有完整证据，场景5延期且非阻断、不计通过",
      "goalRelevance": "current",
      "status": "verified",
      "evidence": [
        {
          "kind": "command",
          "ref": "guide-preset: node --test --test-isolation=none guide-preset/test/adapter.test.mjs",
          "note": "6 adapter tests pass",
          "at": "2026-11-25T21:15:06+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-preset/index.js",
          "at": "2026-11-25T21:15:06+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-preset/store.js",
          "at": "2026-11-25T21:15:06+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-preset/state-block.js",
          "at": "2026-11-25T21:15:06+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-preset/skill/SKILL.md",
          "at": "2026-11-25T21:15:06+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-preset/cordis.patch.yml",
          "at": "2026-11-25T21:15:06+08:00"
        },
        {
          "kind": "session",
          "ref": "b5297bd6-9048-4127-a680-55dd2f6e1267",
          "at": "2026-11-25T21:38:48+08:00",
          "note": "指导会话读通 v10；guide_next / guide_prepare 写 .guide 被 FS_SANDBOX_DENIED（workspace-write）拒绝"
        },
        {
          "kind": "command",
          "ref": "guide-preset: node --test --test-isolation=none guide-preset/test/adapter.test.mjs",
          "note": "7 adapter tests pass；含 session sandboxPolicy 传递与错误原样显示",
          "at": "2026-11-25T21:38:48+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-preset/store.js",
          "at": "2026-11-25T21:38:48+08:00"
        },
        {
          "kind": "session",
          "ref": "7cb72414-2761-49ed-8b9c-ed972dec34eb",
          "at": "2026-11-25T14:50:07.832Z",
          "note": "父 session-8360843d；冷启动前 4 轮无 guide 工具；22:04 后 stage-complete/coverage 测试；W1 自我验证、W2-W4 未确认、guide_prepare invalid output"
        },
        {
          "kind": "session",
          "ref": "522da230-47ef-45bc-bf33-7ca317562a02",
          "at": "2026-11-25T14:50:07.832Z",
          "note": "父 session-5c3ca928；coverage 正确区分继承历史/简报；未确认就 init；stuck 场景绕过 guide_next；状态仍 W1"
        },
        {
          "kind": "command",
          "ref": "guide-preset: node --test --test-isolation=none guide-preset/test/adapter.test.mjs",
          "at": "2026-11-25T15:03:22.971Z",
          "note": "10 adapter tests pass；guide_prepare 输出已 lossless；guide_update payload 改为 action-specific oneOf；add_work_item 支持 completionCriteria/outcome"
        },
        {
          "kind": "command",
          "ref": "node --test guide-preset/test/adapter.test.mjs",
          "note": "payload contract test",
          "at": "2026-11-25T15:22:27.455Z"
        },
        {
          "kind": "command",
          "ref": "node --test guide-engine/test/next.test.mjs && node --test guide-preset/test/adapter.test.mjs",
          "at": "2026-11-26T03:08:12.321Z",
          "note": "15 core next tests + 11 adapter tests pass；新增 reconcileNext：verified 后刷新 next/currentFocus；add_work_item 支持完成标准/产出"
        },
        {
          "kind": "command",
          "ref": "node --test guide-engine/test/next.test.mjs && node --test guide-preset/test/adapter.test.mjs",
          "at": "2026-11-26T03:09:50.538Z",
          "note": "15 core next tests + 11 adapter tests pass；reconcileNext 在 verified 后刷新 next/currentFocus；真实 test 项目 v16 复核：next W1→W3、focus W2→W3"
        },
        {
          "kind": "command",
          "ref": "node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs",
          "note": "13 adapter/acceptance tests pass；cold-start + manual-failure 已覆盖",
          "at": "2026-11-26T11:55:18+08:00"
        },
        {
          "kind": "command",
          "ref": "node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs",
          "note": "14 adapter/acceptance tests pass；add_unknown 保留 relevance/at",
          "at": "2026-11-26T13:17:20+08:00"
        },
        {
          "kind": "command",
          "ref": "npm test",
          "note": "exit 0；resolve_unknown refresh、D16 refresh coverage、fixture path filter 均通过",
          "at": "2026-11-26T18:32:12+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-engine/core/next.js",
          "at": "2026-11-26T18:32:12+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-preset/store.js",
          "at": "2026-11-26T18:32:12+08:00"
        },
        {
          "kind": "file",
          "ref": "guide-manager/test/baseline-source.mjs",
          "at": "2026-11-26T18:32:12+08:00"
        },
        {
          "kind": "session",
          "ref": "57b2a614-6378-46fe-9a42-0def8f6093d9",
          "at": "2026-11-26T18:45:00+08:00",
          "note": "隔离验收：场景1 pass（冷启动草案/两问/未确认不推进）；场景2 fail（无 set_goal，停在推理，未加 W2/docs 文件）；场景3-5 未执行"
        },
        {
          "kind": "file",
          "ref": "evidence/guide-flow-v1-acceptance-2026-11-26/report.md",
          "at": "2026-11-26T18:45:00+08:00"
        },
        {
          "kind": "file",
          "ref": "evidence/guide-flow-v1-acceptance-2026-11-26/report.md",
          "at": "2026-11-26T18:55:00+08:00",
          "note": "场景1 pass；场景2两次 fail/环境阻塞；五场景1/5"
        },
        {
          "kind": "file",
          "ref": "evidence/guide-flow-v1-acceptance-2026-11-26/report.md",
          "at": "2026-11-26T18:56:00+08:00",
          "note": "预置目标复跑仍被 ACL/启动阻塞；场景1 pass，五场景1/5"
        },
        {
          "kind": "file",
          "ref": "scripts/acceptance-isolated.py",
          "at": "2026-11-26T19:30:00+08:00",
          "note": "隔离验收 harness：独立 home/profile/workspace、PID/端口/home 校验、只停隔离 PID、live 前后校验；当前卡在父会话完成后日志/指导子会话启动"
        },
        {
          "kind": "file",
          "ref": "evidence/guide-flow-v1-acceptance-2026-11-26/automated-2026-11-26/evidence/result.json",
          "at": "2026-11-26T19:30:00+08:00",
          "note": "自动化跑通 setup/source-linked/host-started；父会话 turn 未完成，未启动指导子会话；五场景仍 1/5"
        },
        {
          "kind": "command",
          "ref": "npm test",
          "note": "exit 0；全部套件通过；核心 74 / 适配层+冷启动验收 19",
          "at": "2026-11-27T00:16:43.963Z"
        },
        {
          "kind": "file",
          "ref": "evidence/guide-flow-v1-acceptance-2026-11-26/automated-2026-11-26-s2-current/evidence/result.json",
          "note": "场景2：W1 verified、next W2、最终回复与 completed turn/end",
          "at": "2026-11-27T00:16:43.963Z"
        },
        {
          "kind": "file",
          "ref": "evidence/guide-flow-v1-acceptance-2026-11-26/automated-2026-11-26-s3/evidence/result.json",
          "note": "场景3：实际读取、W1 verified、next W2、观察记录更新、最终回复与 completed turn/end",
          "at": "2026-11-27T00:16:43.963Z"
        },
        {
          "kind": "file",
          "ref": "evidence/guide-flow-v1-acceptance-2026-11-26/automated-2026-11-26-s4/evidence/result.json",
          "note": "场景4：next null、全部 verified、无 current 未知、最终回复与 completed turn/end",
          "at": "2026-11-27T00:16:43.963Z"
        },
        {
          "kind": "file",
          "ref": "evidence/guide-flow-v1-acceptance-2026-11-26/STATUS.md",
          "note": "范围修订与结果；历史 2/5 保留",
          "at": "2026-11-27T00:16:43.963Z"
        }
      ],
      "verification": {
        "status": "passed",
        "method": "隔离验收（场景2/3/4完整回复 + completed turn/end）+ npm test + 范围复核",
        "checkedAt": "2026-11-27T00:16:43.963Z",
        "legacy": true
      },
      "updatedAt": "2026-11-27T00:16:43.963Z",
      "updatedBy": "main:manual",
      "preconditions": [
        {
          "text": "W3 三档清单复核",
          "status": "met"
        }
      ],
      "note": "场景5真实手动技能失败链路延期、非阻断、不计通过；本轮不扩建技能事件追踪。",
      "acceptanceCriteria": [],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 0
    },
    {
      "id": "W9",
      "title": "payload 契约验收",
      "why": "确认字段不再靠猜",
      "status": "verified",
      "parentWorkItemId": "W8",
      "completionCriteria": "正确字段成功写入；别名被拒绝；payload schema 按 action 区分",
      "evidence": [
        {
          "kind": "command",
          "ref": "node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs",
          "note": "13 adapter/acceptance tests pass；payload contract 覆盖",
          "at": "2026-11-26T11:55:18+08:00"
        },
        {
          "kind": "command",
          "ref": "node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs",
          "note": "14 adapter/acceptance tests pass；add_unknown 保留 relevance/at",
          "at": "2026-11-26T13:17:20+08:00"
        }
      ],
      "verification": {
        "status": "passed",
        "checkedAt": "2026-11-26T11:55:18+08:00",
        "method": "command",
        "legacy": true
      },
      "updatedAt": "2026-11-26T13:17:20+08:00",
      "updatedBy": "main:manual",
      "acceptanceCriteria": [],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 0
    },
    {
      "title": "授权与证据受控试点（1.3.1）",
      "why": "把纸面授权与自述证据接到实际宿主执行",
      "completionCriteria": "授权守卫、真实检查与失效规则已实现；本地安装及基础入口已核对。此项不代替 W5 体验确认。",
      "evidence": [
        {
          "kind": "file",
          "ref": "evidence/feedback-903dda02/live-audit.json",
          "at": "2026-11-28T09:02:55.997Z",
          "hash": "sha256:0c0cca95cda03d099797de9a35cd33deec043cc94daf2b83f597453c8b46e9ee",
          "note": "真实 1.3.1 安装及源码核对"
        },
        {
          "kind": "file",
          "ref": "evidence/feedback-903dda02/native-smoke-131/result.json",
          "at": "2026-11-28T09:02:55.997Z",
          "hash": "sha256:a06215916e9e617e1a40c84e73294bb7560c2ab151e3cee7011d1dfe32da5ac3",
          "note": "原生 SDK 与真实 CLI；不是完整 GUI 体验验收"
        }
      ],
      "id": "W10",
      "status": "verified",
      "goalRelevance": "current",
      "acceptanceCriteria": [],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 0,
      "updatedAt": "2026-11-28T09:02:55.997Z",
      "updatedBy": "main:codex",
      "verification": {
        "status": "passed",
        "checkedAt": "2026-11-28T09:02:55.997Z",
        "method": "外部程序回归与安装核对；不是 DSH v2 回执",
        "legacy": true
      },
      "note": "本会话的外部实测结论。未伪造原生会话回执，不授予任何 DSH 权限；不能凭此直接授权新变更归档。"
    },
    {
      "title": "字段、工具和验收契约收口（1.4.0）",
      "why": "消除重复权限和无效入口，明确标准及证据归属",
      "completionCriteria": "八工具收口；schema 1 备份迁移；逐条验收；跨会话证据与失效；完整回归及原生 SDK 检查通过；冷安装完成。真实重启与体验反馈独立记录。",
      "evidence": [
        {
          "kind": "file",
          "ref": "evidence/contract-v2-2026-11-28/test-results-final.json",
          "at": "2026-11-28T09:02:55.997Z",
          "hash": "sha256:8f225428c587a017bca1600b31776dcd060d1b2552b2059f1360ece1adeb2721",
          "note": "46 组程序回归通过"
        },
        {
          "kind": "file",
          "ref": "evidence/contract-v2-2026-11-28/native-smoke/result.json",
          "at": "2026-11-28T09:02:55.997Z",
          "hash": "sha256:a7d7e0754db10b3fbd00d3d43fe48f981db3f105b1597ad118d4d02dc1f7e9b0",
          "note": "原生服务注入、逐条验收和跨会话查询通过"
        },
        {
          "kind": "file",
          "ref": "evidence/contract-v2-2026-11-28/live-install/result.json",
          "at": "2026-11-28T09:02:55.997Z",
          "hash": "sha256:cdaeb0971fb5c54a5b069878acbdd298bcbb3c4b116d73a4effc2cf8fe279d03",
          "note": "冷安装完成，等待用户重启"
        }
      ],
      "id": "W11",
      "status": "verified",
      "goalRelevance": "current",
      "acceptanceCriteria": [],
      "changeRefs": [],
      "evidenceEpoch": 0,
      "scopeRevision": 0,
      "updatedAt": "2026-11-28T09:02:55.997Z",
      "updatedBy": "main:codex",
      "verification": {
        "status": "passed",
        "checkedAt": "2026-11-28T09:02:55.997Z",
        "method": "外部程序回归与安装核对；不是 DSH v2 回执",
        "legacy": true
      },
      "note": "本会话的外部实测结论。未伪造原生会话回执，不授予任何 DSH 权限；不能凭此直接授权新变更归档。"
    }
  ],
  "decisions": [
    {
      "id": "D1",
      "question": "V1 指导模式定位",
      "choice": "项目陪同者：看懂项目、决定下一步、把下一步变成可执行任务",
      "decidedBy": "user",
      "rationale": "用户明确的新版定位",
      "at": "2026-11-25T16:00:00+08:00"
    },
    {
      "id": "D2",
      "question": "项目进度存哪里",
      "choice": ".guide/PROJECT.md（人读 + JSON 块），一个项目一份，不做插件存储",
      "decidedBy": "user",
      "rationale": "跟随项目、主会话可读、可进 git",
      "at": "2026-11-25T16:20:00+08:00"
    },
    {
      "id": "D3",
      "question": "是否设单写者",
      "choice": "不设；版本号 + 读改写 + 字段级合并",
      "decidedBy": "user",
      "rationale": "主会话也可能写结构化状态",
      "at": "2026-11-25T16:20:00+08:00"
    },
    {
      "id": "D4",
      "question": "是否读父会话后续轮次",
      "choice": "V1 不读；新开指导线程 + 读取项目文件刷新",
      "decidedBy": "user",
      "rationale": "避免实时同步导致副会话记忆混乱",
      "at": "2026-11-25T16:20:00+08:00"
    },
    {
      "id": "D5",
      "question": "V1 是否做面板摘要",
      "choice": "不做",
      "decidedBy": "user",
      "rationale": "先把对话闭环跑通",
      "at": "2026-11-25T16:20:00+08:00"
    },
    {
      "id": "D6",
      "question": "技能调用策略",
      "choice": "auto / consent / user 三档；高影响文档或项目技能手动，低影响交互技能可自动或同意加载",
      "decidedBy": "user",
      "rationale": "用户按影响分级",
      "at": "2026-11-25T16:50:00+08:00"
    },
    {
      "id": "D7",
      "question": "是否记录技能已执行",
      "choice": "不记；技能只到 loaded，done / verified 记在工作项",
      "decidedBy": "ai",
      "rationale": "没有通用执行事件；AI 建议，待用户确认",
      "at": "2026-11-25T17:27:55+08:00"
    },
    {
      "id": "D8",
      "question": "guide skill 归属",
      "choice": "V1 保持用户级；后续评估随包发布",
      "decidedBy": "ai",
      "rationale": "先降低打包复杂度；待确认",
      "at": "2026-11-25T17:27:55+08:00"
    },
    {
      "id": "D9",
      "question": "真实测试暴露的字段缺口",
      "choice": "basis 增加 writerKind（guide/main/manual）；证据增加 confirmation 类型",
      "decidedBy": "user",
      "rationale": "主会话手工创建与用户确认需要可表达",
      "at": "2026-11-25T18:37:21+08:00"
    },
    {
      "id": "D10",
      "question": "下一步如何选",
      "choice": "先资格过滤（目标关联/前置/可行动/未知相关性），排序只作参考；阻塞/未来项进 waiting",
      "decidedBy": "user",
      "rationale": "阻塞事项等外部条件时，有本地工作应先做本地工作",
      "at": "2026-11-25T20:38:28+08:00"
    },
    {
      "id": "D11",
      "question": "技能权限与任务授权如何区分",
      "choice": "分开 availability / permission / fit / authorization；已授权任务内不因换技能重复询问；skillEvents 分阶段记录",
      "decidedBy": "user",
      "rationale": "允许自动调用不等于获得所有操作权限，也不能每用技能都重新询问",
      "at": "2026-11-25T20:38:28+08:00"
    },
    {
      "id": "D12",
      "question": "合并与不确定性如何处理",
      "choice": "冲突保持 open；done/verified 冲突或完成标准变化标 needs-review；文件未变化不等于验证通过",
      "decidedBy": "user",
      "rationale": "合并成功不等于内容正确，必须保留待核实",
      "at": "2026-11-25T20:38:28+08:00"
    },
    {
      "id": "D13",
      "question": "指导流程层放哪",
      "choice": "八步流程写进文档和 guide skill/persona；不新增接口；复用现有技能；以本项目为验收",
      "decidedBy": "user",
      "rationale": "流程比接口数量更重要，技能里的专业方法不重写",
      "at": "2026-11-25T20:38:28+08:00"
    },
    {
      "id": "D14",
      "question": "修正 D7 的技能状态记录",
      "choice": "技能事件分 recommended / prepared / loaded / executed / verified；loaded ≠ executed；executed / verified 需证据",
      "decidedBy": "user",
      "rationale": "用户要求生成命令、加载、执行、验证分别记录；D7 的“只到 loaded”不再适用",
      "at": "2026-11-25T20:39:38+08:00"
    },
    {
      "id": "D15",
      "question": "没有工作项时怎么起步",
      "choice": "冷启动分支：查已有项目 → 少量关键问题 → 目标/范围/工作项/完成标准草案 → 用户整体确认；扩大范围需确认，已授权父工作项内拆分不需逐项确认",
      "decidedBy": "user",
      "rationale": "典型用户只有一个模糊想法，不能直接进入选工作项",
      "at": "2026-11-25T20:59:19+08:00"
    },
    {
      "id": "D16",
      "question": "如何表示掌握到最新进展",
      "choice": "分开 updatedAt（保存）/ observedThrough（实际读到的会话、轮次、文件）/ evidenceCheckedAt（证据核对）；coverage 用 observedThrough 比较",
      "decidedBy": "user",
      "rationale": "文件刚更新不代表看到主会话刚完成的工作",
      "at": "2026-11-25T20:59:19+08:00"
    },
    {
      "id": "D17",
      "question": "没有可行动下一步时如何判定",
      "choice": "区分 needsSetup / needsConditions / paused / conclude；只有全部完成或范围外才 conclude",
      "decidedBy": "user",
      "rationale": "前置未满足不能当结束，暂缓应暂停",
      "at": "2026-11-25T20:59:19+08:00"
    },
    {
      "id": "D18",
      "question": "技能分档的优先级与授权边界",
      "choice": "高影响清单优先于 frontmatter；技能同意与任务授权分开；副作用仅 write/execute；请求/加载/失败分别记录",
      "decidedBy": "user",
      "rationale": "实现偏差：implement 被 auto；read 授权仍 canExecute；/name 后直接记 loaded",
      "at": "2026-11-25T20:59:19+08:00"
    },
    {
      "id": "D19",
      "question": "技能表达与指导表达冲突时谁优先",
      "choice": "专业分析按技能；用户语言、每轮 1–2 问、进度解释按指导；用户说没看懂直接解释，不再确认启动解释技能",
      "decidedBy": "user",
      "rationale": "wait-what 的简化英语、grilling 的整组问题会与指导体验冲突",
      "at": "2026-11-25T20:59:19+08:00"
    },
    {
      "id": "D20",
      "question": "修正 D11 的授权措辞",
      "choice": "任务授权覆盖同一任务的执行，不替代技能级同意；consent 的 once/standing 单独记录；高影响清单优先于 frontmatter",
      "decidedBy": "user",
      "rationale": "D11 的“已授权任务内不重复询问”容易被理解为任务授权替代技能同意；D18 已分开，补一条明确修正",
      "at": "2026-11-25T21:00:40+08:00"
    },
    {
      "id": "D21",
      "question": "适配层放哪里",
      "choice": "放在 guide-preset 包内，随 preset 安装；纯 core 用同步副本；guide skill 保持用户级外部技能",
      "decidedBy": "ai",
      "rationale": "六组件发布链不新增组件；预设行可直接引用自身包；skill 仍由用户/技能管理器维护",
      "at": "2026-11-25T21:15:06+08:00"
    },
    {
      "id": "D22",
      "question": "指导会话写 .guide 被沙箱拒绝怎么办",
      "choice": "适配层写文件时显式传 session sandboxPolicy；错误原样显示给用户；不靠放宽全局默认模式",
      "decidedBy": "ai",
      "rationale": "ctx.fs 直接调用默认使用部署 workspace-write；会话 header 是 danger-full-access，传 session policy 才与会话一致",
      "at": "2026-11-25T21:38:48+08:00"
    },
    {
      "id": "D23",
      "question": "W3 三档清单是否定稿",
      "choice": "按 docs/GUIDE-SKILLS.md：auto 8 项、consent 5 项、user 10 项；停用技能不推荐，teach 暂不进入三档",
      "decidedBy": "user",
      "rationale": "用户要求最后定清单；当前机器 skills-manager 停用 writing-plans 等 7 个技能",
      "at": "2026-11-26T11:55:18+08:00"
    },
    {
      "id": "D24",
      "question": "两份工作副本如何合并",
      "choice": "主仓库为 D:/files/Project/指导模式；迁入 test 独有的 6 个代码修复和验收/规格文档；不把 test v28 简报覆盖主仓库",
      "decidedBy": "user",
      "rationale": "test 是临时副本；主仓库有完整 W1-W9 与历史；先提交 fix/docs 两次再隔离验收",
      "at": "2026-11-26T18:32:12+08:00"
    },
    {
      "id": "D25",
      "question": "场景2验收构造",
      "choice": "预置已确定目标，不新增 guide_update set_goal；先修隔离验收路径再重跑场景2-5",
      "decidedBy": "user",
      "rationale": "用户选择 A；场景2仍被隔离 workspace ACL/指导子会话启动阻塞",
      "at": "2026-11-26T18:56:00+08:00"
    },
    {
      "id": "D26",
      "question": "W8 完成标准与验收范围",
      "choice": "场景1历史证据有效；场景2/3/4有完整证据；场景5延期、非阻断、不计通过；W8 技术验收可 verified；W5 使用体验单独判断",
      "decidedBy": "user",
      "rationale": "按 v1-context-alignment-handoff-2026-11-26 修订旧五场景全 pass 要求，保留历史事实",
      "at": "2026-11-27T00:16:43.963Z"
    },
    {
      "id": "D27",
      "question": "W5 是否随 W8 一起标记完成",
      "choice": "保持单独判断：已有真实对话材料，但尚未让用户用四问确认使用体验，不自动标通过",
      "decidedBy": "user",
      "rationale": "W5 是使用体验验收，W8 是技术验收；两者不能合并成一个完成结论",
      "at": "2026-11-27T00:16:43.963Z"
    },
    {
      "id": "D28",
      "question": "W5 体验验收如何处理",
      "choice": "暂停并收尾 W5：本轮体验确认未通过，不标 verified；技术验收 W8 保持 verified；不新增工作项",
      "decidedBy": "user",
      "rationale": "2026-11-27 用户明确选择“暂停，现在收尾 W5”；只说清在做 W5 体验验收，仍无法说清为什么做、下一步、需要决定什么。",
      "at": "2026-11-27T01:11:27.969Z"
    },
    {
      "id": "D29",
      "question": "本轮契约收口的事实源与推进顺序",
      "choice": "项目事实、宿主权限与回执、OpenSpec 具体任务、BMAD 专业方法分别负责；先成果回填与契约，再接口瘦身和证据对应，最后独立进行 W5 体验确认。",
      "rationale": "用户明确同意建议和顺序并要求直接推进；实现细节由代理处理，不把程序测试当作用户理解确认。",
      "decidedBy": "user",
      "at": "2026-11-28T09:02:55.997Z"
    },
    {
      "id": "D30",
      "question": "W5 用户体验验收的本轮结论",
      "choice": "用户认可 1.4.3 复测，W5 体验可以收尾；既有 C1–C4 原生确认保留，最终 verified 等待插件核验汇总。",
      "decidedBy": "user",
      "rationale": "用户明确要求收尾写入结论；实际 accept 会话只有指令和确认回执，没有模型轮次或 guide_verify 调用。",
      "at": "2026-11-29T06:25:06.349Z"
    }
  ],
  "unknowns": [
    {
      "id": "U1",
      "question": "三档技能各自包含哪些",
      "affects": "guide_prepare / 技能路由",
      "status": "resolved",
      "at": "2026-11-25T17:27:55+08:00",
      "relevance": "current",
      "resolution": "三档清单见 docs/GUIDE-SKILLS.md；writing-plans 当前停用，codebase-design 加入 auto；teach 暂不进入三档",
      "resolvedAt": "2026-11-26T11:55:18+08:00"
    },
    {
      "id": "U2",
      "question": "主会话写结构化状态走 guide skill 还是只追加 LOG.md",
      "affects": "并发写与写入协议",
      "status": "resolved",
      "at": "2026-11-25T17:27:55+08:00",
      "relevance": "current",
      "resolution": "延期为 future 未知（U6）：V1 验收后再决定主会话写路径；当前只做 W8 五场景",
      "resolvedAt": "2026-11-26T04:14:32.939Z"
    },
    {
      "id": "U3",
      "question": "guide skill 是否随插件发布",
      "affects": "版本一致性与安装",
      "status": "open",
      "at": "2026-11-25T17:27:55+08:00",
      "relevance": "future"
    },
    {
      "id": "U4",
      "question": ".guide/ 是否进 git、哪些文件进",
      "affects": "协作与隐私",
      "status": "open",
      "at": "2026-11-25T17:27:55+08:00",
      "relevance": "future"
    },
    {
      "id": "U5",
      "question": "consent 加载的同意流程与记录格式",
      "affects": "guide_prepare action=load",
      "status": "resolved",
      "at": "2026-11-25T17:27:55+08:00",
      "relevance": "current",
      "resolution": "延期为 future 未知（U7）：W8 五场景验收后再定 consent 记录格式；当前只做 W8",
      "resolvedAt": "2026-11-26T04:51:11.410Z"
    },
    {
      "id": "U6",
      "question": "主会话写结构化状态走 guide skill 还是只追加 LOG.md（延期自 U2）",
      "affects": "并发写与写入协议；V1 验收后再定",
      "status": "deferred",
      "at": "2026-11-26T04:14:31.257Z",
      "relevance": "future",
      "resolution": "延期项：U2/U5 属于 future design，不参与当前推荐",
      "resolvedAt": "2026-11-26T18:29:09+08:00"
    },
    {
      "id": "U7",
      "question": "consent 加载的同意流程与记录格式（延期自 U5）",
      "affects": "guide_prepare action=load；W8 五场景之后",
      "status": "deferred",
      "at": "2026-11-26T04:51:08.487Z",
      "relevance": "future",
      "resolution": "延期项：U2/U5 属于 future design，不参与当前推荐",
      "resolvedAt": "2026-11-26T18:29:09+08:00"
    }
  ],
  "next": null,
  "basis": {
    "threadId": "main:manual",
    "writerKind": "main",
    "threadCreatedAt": "2026-11-25T17:27:55+08:00",
    "inheritedEventCount": 0,
    "stale": false,
    "staleReason": null,
    "coverage": "unknown",
    "observedThrough": {
      "at": "2026-11-29T06:25:06.349Z",
      "sessionId": null,
      "turnEndSeq": null,
      "sources": [
        "用户本 Codex 会话 2026-11-29：通过测试，个人认为指导模式 W5 已经可以收尾写进结论",
        "DSH session-848ebad0-8482-4b75-af2b-0573d3bac1b2 command/run seq 4、command/done 与原生确认回执 user:cmd-315770fb-2",
        "file guide-preset/commands.js",
        "file guide-preset/tools/guide-verify.js"
      ]
    },
    "evidenceCheckedAt": "2026-11-29T06:18:01.813Z"
  },
  "conflicts": []
}
-->
