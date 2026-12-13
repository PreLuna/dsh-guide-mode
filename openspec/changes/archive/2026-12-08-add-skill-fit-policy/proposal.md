# Proposal

## Why

W1/W2 解决了授权入口与权限边界，但指导会话选技能仍只按名字分档：未知技能默认 `auto`，`guide_prepare` 把整份目录丢给模型，也无法说明某个技能有没有副作用、是否适合当前任务。W3 要在 DSH 已有技能子系统的发现/可见性/按需加载之上，只补一张覆盖 auto 候选的效果小表、1–3 个候选的适配预选和默认拒绝；不新增宿主字段、不按名字全开、不做五维全手工表。

## What Changes

- 新增纯核心 `guide-engine/core/skill-effects.js`：只覆盖当前 auto 候选（19 个）的效果表。每个条目记录效果类别（read-only / plan-write / code-write / execute / delegate / network）、人工审查的授权级别（discuss / plan / execute）、任务适配标签、审查来源与日期；只有插件自带、字节可控的 OpenSpec 技能附内容哈希。
- 修改 `classifySkill`：加入效果/身份审查与模式门槛；未知技能、按技能自身声明的 pending 技能、同名覆盖默认失败关闭为 `consent`；副作用技能仅在当前工作项已获对应 `plan`/`execute` 授权时才允许自动加载；`fit` 仍然只是建议，不能提升权限。
- 修改 `guide_prepare`：summary 投影补回 `whenToUse/source/provider`；省略 `skillName` 时按工作项文本预选 1–3 个候选而不是整表；新增 `authorization-required`、`review-required`、`fallback` 等失败关闭状态；同一用户轮次内同一技能最多尝试一次；用户 `/name` 仍是确定性逃生门。
- 指导会话里的原始 `skill` 工具被守卫拒绝并指向 `guide_prepare`，避免它成为绕过效果表的第二条加载路径；用户 `/name` 注入不受影响。
- 运行时投影增加 `turnSeq`，用于“每轮最多一次”的去重；不改项目 schema、不新增宿主协议字段、不新增模型可填授权参数。
- 新增测试：效果表与 `classifySkill` 单测；`guide_prepare` 行为测试（未知、同名覆盖、内容漂移、副作用模式门槛、fit-poor、`/name`、同轮不重试）。
- 文档：参考、阶段 3 研究、权限分层、限制与兼容、preset README、CHANGELOG。
- 明确不做：按工作项限时信任、模型自授权写入/执行、按名字全开、五个维度全手工表。

## Capabilities

### New Capabilities

- `skill-fit`: 指导模式如何在复用 DSH 技能目录的前提下，用一张小效果表、授权级别门槛与任务适配预选决定“能不能自动加载、现在该选哪个技能”，并在未知/覆盖/副作用未授权时失败关闭。

### Modified Capabilities

（无：仓库此前没有 `openspec/specs/` 能力，本变更建立第一个能力。）

## Impact

- 代码：`guide-engine/core/skill-effects.js`（新增）、`guide-engine/core/skill-policy.js`、`guide-engine/core/index.js`、`guide-preset/tools/guide-prepare.js`、`guide-preset/runtime.js`；`guide-preset/engine/*` 由 `npm run engine:sync` 同步。
- 测试：`guide-engine/test/skill-fit.test.mjs`、`guide-preset/test/skill-fit.test.mjs`，并更新受行为变化影响的 `skill-policy.test.mjs`。
- 文档：`docs/REFERENCE.md`、`docs/STAGE-3.md`、`docs/PERMISSIONS.md`、`docs/LIMITS.md`、`guide-preset/README.md`、`CHANGELOG.md`。
- 运行时接口：不新增 DSH 字段或事件；只使用现有 `ctx.skills.list()`、`ctx.skills.get()`、`invocation`、`whenToUse`、`source`、`provider`。用户 `/name` 仍由宿主注入并记录，插件不解析。
- 项目状态：`.guide` schema 2 不变；W3 的验收仍由用户命令与 `guide_verify` 决定。
