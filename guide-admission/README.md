# guide-admission

独立 Host 准入与容量服务。支持 DSH `>=0.2.2-rc.5 <0.3.0`（Cordis `>=4.1.0 <5.0.0`），只使用公共 `subagents` API。

## 容量模型

- `capacity`：只读 Host 当前有效 `subagents.config.maxActiveSubagents`（实测 8）；
- `reserve: 2`：给普通工作保留的名额；
- `maxGuides: 4`：每个 profile 的指导会话上限；
- `used`：`subagents.rootOf(parent)` + `listDescendants` 里仍在 `agents` 注册表中的成员数；
- `guides`：其中 descriptor 判定为 `guide-fork` 的成员数（`foldSubagentDescriptor` + 子会话自身前缀，不读继承事件）。

判定：

```text
guides + 1 <= maxGuides
used   + 1 <= max(0, capacity - reserve)   # capacity 读不到时只按 maxGuides 判定
```

## 执行点

两种 enforcement，看 Host 是否允许替换 `subagents.startActivation`：

| enforcement | 含义 |
|---|---|
| `public-start-activation` | 准入自己持有的 `startActivation` 包装生效；任何走该服务的创建都会被拒。2026-12-06 隔离 Host 的 raw 第 5 个已验证 |
| `advisory-panel-assert` | 旧探针认为 0.2.2 的 `subagents` 经 Cordis 访问器代理暴露、赋值被静默忽略（`write: silently-ignored`）。此时计数与 `assertAvailable` 仍精确，**面板在 `startActivation` 之前调用 `assertAvailable` 拒绝第 5 个指导**；绕过面板直接调用 `subagents.startActivation` 的第三方不受此门禁约束 |

`enforcement` 会原样出现在 state 里，面板和日志据此区分“硬校验”与“面板门禁”，不把 advisory 说成硬限制。

> **2026-12-06 更正**：在隔离的安装版 `0.2.2-rc.5` Host 上，绕过面板直接调用 `ctx.subagents.startActivation` 的第 5 个指导被 `startActivationWithAdmission` 拒绝，`enforcement=public-start-activation`，说明至少在该 Host 上包装是硬校验。`write: silently-ignored` 的函数同一性探针可能被访问器代理的读时包装误导，不能单独作为 advisory 证据；advisory 只作为可能的降级形态保留。

## 状态

`guideAdmission.state({sessionId?,sessionIds?})` 返回：

- `capacity / used / guides / budget / available / allowed`；
- `enforcement`（见上表）与 `reason`（`reserve` / `global-guides` / `identity-unknown` / `parent-unavailable` …）；
- `poolsBySession`：按传入的会话 id 逐个快照。

父会话不在线时返回 `parent-unavailable`，不按历史父链猜测。

## 拒绝

使用原生支持的 `ACTIVATION_LIMIT_REACHED` / `CONTINUATION_UNAVAILABLE`；原因写入 `admissionReason` 和 state。不自动排队或重发问题。

## 安装

- manager 六组件流程安装；
- profile 依赖和 bundles 中放在 panel 前；
- 移除 panel 的旧 `capacity/reserve/maxGuides` 配置；
- 旧覆盖值先迁移，再停 Host/冷启动。

## 边界

- 形状不符（`startActivation/registerProvider/listDescendants` 缺失）→ `unsupported`，面板禁止新增指导；
- 0.2.2 上无法接管服务方法，**非面板的原生创建不受 R/M 限制**；本插件不假装拥有该能力；
- 不承诺服务自身卸载/HMR 空窗连续执法；
- 卸载只还原自己仍持有的包装。

## 验证

```powershell
node guide-admission/test/core.test.mjs
node scripts/validation/probe-host.mjs   # 隔离真实 Host：看 admissionState 的 mode/enforcement/capacity
```
