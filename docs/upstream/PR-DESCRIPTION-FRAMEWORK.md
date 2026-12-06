# 上游实现 PR 描述框架

> 填写指南：仅在功能方向和接收方式明确后使用；本文件是空框架，不是实现或测试已完成的声明。
> 一个 PR 选一个独立议题或依赖明确的实现层，删除不适用的占位内容。
> 依据：[官方 PR 模板](https://github.com/deepseek-ai/deepseek-harness/blob/master/.github/pull_request_template.md)、[描述规范](https://github.com/deepseek-ai/deepseek-harness/blob/master/.agents/skills/dsh-pr-description/SKILL.md)。发布前重新核对。
> 正式正文从 Motivation 开始。标题在平台标题栏单独填写，`Feature:` / `Enhancement:` 只作为候选写法，不宣称上游强制这种前缀。

## Motivation

【待补：一句话说明什么用户在什么条件下遇到什么限制，本 PR 增加什么可观察能力。】

【待补：实际同仓库 Issue 的 `Refs #N`，确实解决时才使用 `Fixes #N`。Discussion 可另附完整链接，但不能替代正式 Issue 关联。没有有效 Issue 时先确认登记方式，不虚构编号。】

【待补：现有公共 API 为何不够、已考虑替代方案、为什么本次范围足够。】

## Changes

**Interface changes**

【待补：参数、配置、导出、协议、持久化字段的变化；确实没有则写 None。省略新参数时的行为、默认值和失败方式。】

**Behavior changes**

【待补：用户、模型或开发者能观察到的变化，包含生命周期、取消、恢复和相邻行为；确实没有则写 None。】

**Module responsibilities and dependencies**

【待补：是否增加/删除包或运行时依赖，是否转移职责。没有则写 None；有则按官方规范填职责表、实际 diff 中的新增/删除依赖边及反向边检查，涉及跨包调用变化时再填 3–6 行调用流程。】

**Compatibility and persistence**

【待补：已有调用方、provider 与旧数据的处理；如有格式变化，给出格式评审结论与必要的升级说明，不预定版本号。无此变化则写 None。】

**GUI demonstration**

【待补：如改变用户可见 GUI，嵌入演示 GIF 并按上游要求说明演示条件；缺少 GIF 时如实说明原因。没有 GUI 变化则删除本项。】

## Testing

**Test design**

此表先描述行为覆盖，完成执行后再填写实际证据。功能增加不必声明旧行为错误，应明确哪些目标行为原先不支持。

| 场景 | 修改前行为及证据 | 修改后目标/实测行为 | 覆盖测试 | 执行状态 |
|---|---|---|---|---|
| 最小新增能力 | 待补 | 待补 | 待补 | 待执行 |
| 省略新选项 / 原有调用 | 待补 | 待补 | 待补 | 待执行 |
| 作用域、身份与权限 | 待补 | 待补 | 待补 | 待执行 |
| 失败、取消与清理 | 待补 | 待补 | 待补 | 待执行 |
| 并发或恢复（如涉及） | 待补 | 待补 | 待补 | 待执行 |

**Test entries**

下列是待填格式；正式 PR 只列实际执行的方法与结果，未完成的关键验证另行明确说明。根据影响面选择单元、快照、真实入口、GUI、构建或真实 API 检查，不把运行脚本存在等同于测试通过。

- 【待补：实际执行的命令或步骤、环境、local/CI 来源、覆盖行为及结果。】

  <details>
  <summary>Proof</summary>

  【待补：基点与实现 commit、命令输出摘要、通过/失败/跳过数量及必要日志、图片或记录。】

  </details>

【待补：未验证项、已知限制、基线已有失败；如没有则明确写无已知缺口。】

## AI Usage

按实际工作记录填写，不能为草案预先猜测整个实现阶段的参与度。级别、百分比和 badge 使用发布时有效的上游规范。

<!-- ai-declaration:start -->
【待补：AI-DECLARATION v0.1.2 badge 与声明；全局级别取各阶段中 AI 参与最多的级别。】
<!-- ai-declaration:end -->

| 阶段 | 级别 | AI 参与度 | 决策记录 |
|:--|:--|--:|:--|
| breakdown 问题拆解 | 待填 | 待填 | 待补实际决定与参与者职责 |
| design 方案设计 | 待填 | 待填 | 待补实际决定与参与者职责 |
| testing 验收测试 | 待填 | 待填 | 待补实际决定与参与者职责 |
| implementation 技术实现 | 待填 | 待填 | 待补实际决定与参与者职责 |
| review 评审处理 | n/a 暂不适用 | — | 尚无已处理的评审意见；处理后按实际记录更新 |
