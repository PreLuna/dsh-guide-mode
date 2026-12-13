# Tasks

## 1. 规划与契约

- [x] 1.1 创建 OpenSpec change `add-skill-fit-policy`，写 proposal、design、spec、tasks，并运行 `openspec validate add-skill-fit-policy --strict` 通过
- [x] 1.2 在 `design.md` 记录副作用技能按已授权模式放行的决策，以及与“一律 consent”“只做展示”两个备选方案的取舍

## 2. 纯核心：效果表与策略

- [x] 2.1 新增 `guide-engine/core/skill-effects.js`：19 个 auto 候选的效果、授权级别、适配标签、审查来源；OpenSpec 三件技能附审查正文哈希；导出查询/身份/排序函数，并让 `skills` 主题的单测全部通过
- [x] 2.2 修改 `guide-engine/core/skill-policy.js`：未知/pending/同名覆盖默认 `consent`，副作用技能加入模式门槛与 `authorization-required` 所需字段，`fit` 仍不提升权限；更新 `guide-engine/test/skill-policy.test.mjs` 让既有断言与新行为一致且全部通过
- [x] 2.3 `guide-engine/core/index.js` 导出效果表 API，新增 `guide-engine/test/skill-fit.test.mjs` 覆盖未知、同名覆盖、内容漂移、副作用模式、fit-poor、`/name` 与无 grant，并让该测试通过

## 3. 适配层：guide_prepare、运行态与守卫

- [x] 3.1 `guide-preset/runtime.js` 增加 `turnSeq` 投影（任何 `user/message` 更新），并验证运行时测试仍通过
- [x] 3.2 `guide-preset/tools/guide-prepare.js`：补 `whenToUse/source/provider` 投影；加载前做身份/模式/审查判定；新增 `authorization-required`、`review-required`、`fallback` 状态与渲染；验证 `guide-preset/test/adapter.test.mjs` 通过
- [x] 3.3 `guide_prepare` 省略 `skillName` 时按任务文本返回 1–3 个候选（含所需授权级别与未审查数量），不再返回整表；验证新增行为测试通过
- [x] 3.4 同一用户轮次同一技能最多尝试一次，拒绝/失败返回任务文本与 fallback；新增 `guide-preset/test/skill-fit.test.mjs` 覆盖重复调用与 `/name` 重置并运行通过
- [x] 3.5 运行 `npm run engine:sync` 同步 `guide-preset/engine`，并运行 `npm run engine:check` 通过
- [x] 3.6 `guide-preset/guard.js` 拒绝指导会话里原始 `skill` 工具加载并提示改用 `guide_prepare`；新增测试覆盖该守卫
- [x] 3.7 新增 `guide-preset/skill-access.js` 与守卫检查：未加载技能正文不能通过 `read`/`glob`/`grep` 读取，已加载技能目录可读；非 loaded 结果不再返回 `path`；测试覆盖
- [x] 3.8 `userStarted` 改为当轮逃生门（`userSkillSeq === turnSeq`），同名覆盖即使有 `/name` 也失败关闭；测试覆盖
- [x] 3.9 `get()` 后重新核对来源/提供方，防止 `list()` 与 `get()` 之间目录变化；模型唯一可调用的高影响技能改为 `unavailable`；测试覆盖

## 4. 文档

- [x] 4.1 更新 `docs/REFERENCE.md` 的 `guide_prepare` 小节：参数、候选数量、状态、效果/授权级别含义；并核对 `guide-preset/README.md` 描述
- [x] 4.2 更新 `docs/STAGE-3.md`：标注 W3 已按 §3.11 MVP 落地，补充 DSH 0.2.2-rc.5 的已核实契约与实现映射，保留“不做按工作项限时信任”
- [x] 4.3 更新 `docs/PERMISSIONS.md`、`docs/LIMITS.md`、`docs/ARCHITECTURE.md`、`CHANGELOG.md`、文档地图：记录模式门槛、未知默认拒绝、内容哈希只覆盖插件自带技能等边界
- [x] 4.4 运行 `npm run repo:check`，确认新增 Markdown 链接全部存在
- [x] 4.5 同步 `guide-preset/README.md`、`guide-engine/README.md`、文档地图与错误码：原文工具、读取守卫、当轮 `/name`、候选 0–3 与提供方集合

## 5. 集成验证

- [x] 5.1 运行完整 `npm test`（61 个入口，含引擎副本一致性检查），确认全部入口通过
- [x] 5.2 运行 `npm run build:check`、`npm run doctor`、`git diff --check`，确认客户端生成物、包元数据与空白字符检查通过
- [x] 5.3 在 `.guide/PROJECT.md` 记录 W3 证据与待用户验收状态（不伪造 accept/verify 回执）

## Workflow follow-up

- 由用户在指导会话中 accept W3 的 review 条目并运行 `guide_verify`，完成 W3 验收；本 change 归档需通过项目的 review 与 verify 门槛。
