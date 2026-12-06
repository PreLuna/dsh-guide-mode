# 上游反馈草案与填写入口

> 更新：2026-12-06。目标仓库：`deepseek-ai/deepseek-harness`。
> 状态：**4 个 Discussion 议题和 1 个自荐帖已发布**，均在等待维护者回复，尚无采纳结论；测试表中的待办不代表已通过。以下保留草案正文、填写口径和证据边界。

## 0. 发布状态（2026-12-06）

| 草案 | 帖子 | 分类 | 发布 | 现状 |
|---|---|---|---|---|
| D01 命令目录 | [#14971](https://github.com/deepseek-ai/deepseek-harness/discussions/14971) | Ideas | 2026-12-05 | open；已补作者背景回复；无维护者回复 |
| D02 陪伴会话 | [#14990](https://github.com/deepseek-ai/deepseek-harness/discussions/14990) | Ideas | 2026-12-05 | open；已补作者背景回复；无维护者回复 |
| D03 准入扩展点 | [#15013](https://github.com/deepseek-ai/deepseek-harness/discussions/15013) | Ideas | 2026-12-06 | open；已补作者背景回复；无维护者回复 |
| D04 异步策略与 guard | [#15018](https://github.com/deepseek-ai/deepseek-harness/discussions/15018) | Ideas | 2026-12-06 | open；就地更新过标题与正文；已补背景回复；无维护者回复 |
| 插件自荐帖 | [#15026](https://github.com/deepseek-ai/deepseek-harness/discussions/15026) | Show Your Plugins! | 2026-12-06 | open；0 回复 |

- 主帖之外只在原帖追加作者背景回复，没有发第二批同题帖；维护者回复前不改写已发布正文。
- 未获回复不等于认可；补充证据时仍按本文第 4 节的证据口径区分已核对、已复现和待验证。
- 各草案的本地提交套件与探针结果在 `evidence/d0*-submission-*`、`evidence/d0*-probe-*`（本地，不入 git）。

> **D01 发布记录**：已于 2026-12-05 发布为 [#14971](https://github.com/deepseek-ai/deepseek-harness/discussions/14971)。此前准备的[中文发布稿](D01-discussion-zh.md)、提交套件和操作说明（本地 `evidence/d01-submission-20261205/`）保留为发布底稿；历史 GUI 证据仍限定为安装版 `0.2.2-rc.5`，没有重跑 GUI，也没有实现新增命令路径。

## 1. 数量与拆分方式

当前只有 **1 个目标上游仓库**，原清单有 **5 个技术候选**，这里整理成 **4 个 Discussion 议题**。技术候选、Discussion 和实现 PR 不要求一一对应，最终 PR 数量尚未确定。

| 草案 | 对应原候选 | 类型与范围 | 建议时机 |
|---|---|---|---|
| [D01：可续接子会话的命令目录](D01-continuable-commands.md) / [中文发布稿](D01-discussion-zh.md) | #1 | Feature；建议为 live continuable 子会话提供 scoped 命令专用路径 | 有原生命令需求时独立反馈 |
| [D02：陪伴会话的推荐架构](D02-companion-session.md) | #4、#2 | Feature / architecture；在 fork + preset 和 internal 子代理之间选择方向 | 首轮先讨论 |
| [D03：子代理创建准入扩展点](D03-activation-policy.md) | #3 | Enhancement；统一启动入口的策略检查及并发预留 | 确认仍需要控制子代理创建后 |
| [D04：工具执行前的异步策略检查](D04-async-tool-policy.md) | #5 | 增强建议；建议把现有异步组合文档化；身份绑定待证，工具投影作为待评估的其他方向 | 有独立复现和明确语义后 |

这四个议题按独立问题拆开。发布状态见第 0 节；上表的“建议时机”保留最初的拆分理由。D02 的两个方案先放在同一帖比较，不同时要求上游实现两个竞争方案。D02 如果采用普通侧会话，可能减少本插件对 D01、internal 和部分准入能力的需求；是否仍需要 D03、D04，要根据新架构重新判断。

目前统一以功能提案或增强请求表述。现有行为可能是设计选择，尚未证明违反上游承诺；若后续证明某项属于回归，再单独给出版本对照并调整分类。旧清单里的 P0–P3 是本插件的内部优先级，不作为上游严重度。

## 2. 当前通过什么渠道提交

2026-12-04 首次核对、2026-12-05 复核的[官方贡献指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/CONTRIBUTING.zh.md)写明暂不接受外部 PR，反馈渠道为 GitHub Discussions。四份功能草案已于 2026-12-05/06 发在 [Ideas](https://github.com/deepseek-ai/deepseek-harness/discussions/categories/ideas) 分类，自荐帖发在 Show Your Plugins! 分类；发帖前仍应以当时页面的分类和要求为准。

GitHub 上的提交主体是**一篇 Discussion 主帖：标题 + Markdown 正文**，仓库没有 Discussion 模板。操作入口：`https://github.com/deepseek-ai/deepseek-harness/discussions/new?category=ideas`。标题在网页标题框单独填写；正文只粘贴各草案“对外正文草案”中从 Summary（含源码基线，如有）开始的部分，删掉 `### Title`、内部填写区、本地相对链接和内部占位。本目录的 `.md` 是准备稿，不是直接上传的附件。

建议流程：

1. 查重；若已有同一问题，在原帖补充证据，不再开重复帖。
2. 先完善 D02 的使用场景、现有 API 对照和希望维护者确认的问题。
3. 如子代理原生命令仍有独立价值，再完善并发布 D01；D03、D04 保留为后续议题。
4. 根据维护者反馈确认问题范围、推荐扩展点和 API 方向。没有回复不等于认可方案，也不需要反复开帖催促。
5. 方向明确后，可在公开 fork 上提供单一目的的最小实现分支，固定上游基点和分支 commit，并在原 Discussion 更新链接、测试结果和验证缺口。
6. 如维护者愿意接收代码，确认采用方式：参考分支、由维护者重实现或其他方式。正式 PR 还需确认当时的外部投稿政策和 Issue 关联要求。

四份草案按独立议题分别发布（D01、D02 于 2026-12-05 先后发布，D03、D04 于 2026-12-06 依次发布），没有合成一个大改动。截至 2026-12-06，上面的步骤 1–3 已完成；步骤 4 起取决于维护者回复。一个被认可的行为变化可以连同类型、实现、对应 UI、测试和文档一起交付；独立 API、竞争方案和无关清理应分开。跨层改动是否分多个实现 PR，由依赖关系和维护者意见决定。

## 3. 社区实例与官方要求

| 来源 | 可参考的做法 | 使用边界 |
|---|---|---|
| [Discussion #12299](https://github.com/deepseek-ai/deepseek-harness/discussions/12299) | 上游基点、最小修复分支、修复前失败的回归测试、明确未解决范围 | 作者明确表示尚未获采纳；本次没有独立复跑其测试 |
| [Discussion #12016](https://github.com/deepseek-ai/deepseek-harness/discussions/12016) | 先描述 preset 需求，再列创建、继续对话、冷恢复、默认值和非法输入行为 | 是相近需求的材料结构参考，不是本提案的设计授权 |
| [PR 模板](https://github.com/deepseek-ai/deepseek-harness/blob/master/.github/pull_request_template.md)与[描述规范](https://github.com/deepseek-ai/deepseek-harness/blob/master/.agents/skills/dsh-pr-description/SKILL.md) | Motivation、Changes、Testing、AI Usage；正文默认可用中文 | 有模板不代表外部 PR 已开放 |
| [测试政策](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/testing.md)与[本地检查选择](https://github.com/deepseek-ai/deepseek-harness/blob/master/.agents/skills/dsh-pre-push-checks/SKILL.md) | 按行为影响面选择检查；区分单元、快照、真实入口、GUI 和真实 API 证据 | 初次需求讨论不必完成实现阶段的全部检查 |
| [Issue 关联规则](https://github.com/deepseek-ai/deepseek-harness/blob/master/.github/issue-management/README.md) | 正式流程中的同仓库 Issue 引用及元数据要求 | Discussion 编号不等于满足 Issue 关联规则，后续需确认登记方式 |

## 4. 每份草案怎么继续填写

每份文件有两部分：“内部填写区”保存证据位置、查重关键词和待办；“对外正文草案”是将来可以复制到 Discussion 的内容。发布时只复制后者，补齐或删除其中的 `【待补：…】`，不要带入本地相对链接、内部说明或私人路径。

D01 另有一份供检查措辞的 [中文审阅稿](D01-discussion-zh.md)；如果决定发中文帖，标题和正文用该文件。它和英文版内容对应，不是两篇独立提案。

统一把材料区分为：

- **源码核对**：版本 / commit、固定链接及相关逻辑。仅能证明实现现状，不能代替完整行为验证。
- **既有记录**：本仓库已有文档、脚本或日志；写清当时版本、是否包含本插件绕过层。
- **本次复现**：实际执行的最小配置、命令、结果与原始输出。
- **待验证假设**：怀疑的竞态、回归或因果解释，不能写成已经证实。
- **建议测试**：待执行的验收设计，不能写成测试通过。

优先补：精确环境 → 最小场景 → 当前/期望行为对照 → 永久源码链接 → 实际复现证据 → 替代方案与代价。长日志放折叠块或附件，正文保留能判断问题的结果和条件。

## 5. 实现阶段的材料

[PR 描述框架](PR-DESCRIPTION-FRAMEWORK.md)供方向和交付方式确定后使用。它不是已完成的 PR 描述，不能把待填命令、截图或通过结果作为真实证据发布。

对功能增加，先证明“现状不支持目标行为”，再证明“实现后支持，已有行为没有意外改变”；不需要把设计选择包装成 bug。有关并发、恢复或资源释放的提案，要验证外部可观察结果，并保留普通子代理、默认参数等对照。

后续在 Discussion 补充或准备 PR 前，还要重读当时的上游规范。当前快照可参考：`841f76d3c51966375ebed9b25512ebce4ac02079`（`0.2.3-alpha.3`）。本轮已补 D01 的安装版 `0.2.2-rc.5` 单平台 GUI 最小复现；其余草案仍未运行新的上游行为测试，固定 commit 的 GUI 也未复跑。

2026-12-06 补充（D03）：已核对 `guide-admission` 的配额统计实际是 **per subagent tree**，不是 per profile；0.2.1 私有 manager 版本曾是 profile-global，0.2.2 公共 API 迁移（`ba72997`）时收窄为 per-tree，标签和提示词没有同步。补了本地 mock 探针 `evidence/d03-scope-probe-20261206/`（5 并发 5 接受、串行 4 接受、双 root 独立计数、`inflight` 跨树污染、失败启动后计数回 0）。公开参照版本：旧版 [guide-v1.6.1](https://github.com/PreLuna/dsh-guide-mode/releases/tag/guide-v1.6.1)（44 checks，profile-global）、当前版 [guide-v1.7.0](https://github.com/PreLuna/dsh-guide-mode/releases/tag/guide-v1.7.0)（43 checks，per-tree）。2026-12-06 又在隔离安装版 `0.2.2-rc.5` Host 上复跑当前版本：面板第 5 个被拒后，raw 第 5 个也被 `startActivationWithAdmission` 拒绝（`enforcement=public-start-activation`）；旧 `write: silently-ignored` 可能是函数同一性探针的假阴性，advisory 旧结论已更正。Host 证据仍不是固定 commit `0.2.3-alpha.3` 的结果。

2026-12-06 补充（D04，修订稿）：在固定 commit 工作树 `wt-841f76d3` 上逐条复核 D04 正文的 `path:line`，均成立（无 `node_modules`/构建产物，未运行）。标题收窄为“文档建议：提供异步工具策略与同步 guard 的组合示例”；正文保留**版本与测试边界**：当前机器上只有安装版 `0.2.2-rc.5` 可运行，`0.2.3-alpha.3` 没有可运行构建，token+guard 组合未在任一版本上运行。按 review 清理了内部写作提示（`【待补】`、“对外只说”、“我们建议正文”），把“guard 返回 `false`”修正为“路径授权回调返回 `false`，随后由 guard 转换为最终拒绝”，并为 guard 类型、Liveshare 组合、清理路径补了固定 commit 的永久链接。结尾从六点建议收敛为“建议采纳的范围”三段，只请求文档最小示例，身份绑定列为后续研究项；验证表三类证据（最小组合、拒绝零副作用、verdict 清理）仍为未执行。旧帖 #15018 已于 2026-12-06 就地更新标题和正文（无需撤回/重发）；背景回复已发布（discussioncomment-20177951）；附件 zip 已附加（files/35933371，下载后与本地重建包 SHA256 一致）。

起草期的逐条源码核对台账（D01/D03/D04 的 `path:line` 索引与锚点复核）保留在本地 `evidence/upstream-draft-20261205/`，供后续准备实现分支或 PR 时复核；该目录不入 git。



