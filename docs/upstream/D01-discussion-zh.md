# 功能建议：可续接子会话中的作用域主机命令

> 标题（单独填写）：`功能建议：可续接子会话中的作用域主机命令`
> 正文从 `## 摘要` 开始。中文发布稿，尚未发布；英文稿同步相同的提案范围。
> 已准备独立的正文、标题、图片和证据 ZIP，见提交材料目录的 README。上传图片/ZIP 后使用 GitHub 生成的链接，正文没有本地证据链接或虚构的公开附件 URL。

## 摘要

> 源码基线：[`841f76d3c51966375ebed9b25512ebce4ac02079`](https://github.com/deepseek-ai/deepseek-harness/tree/841f76d3c51966375ebed9b25512ebce4ac02079)（`0.2.3-alpha.3`）。运行证据：安装版 `0.2.2-rc.5`，build `3f85d888b1297107937d9bd5b853f7e733e179a4`，Windows 上的 Web surface，确定性 mock 模型。两者分别表示源码核对与版本限定的行为观察。

建议为 continuable（可续接）子会话提供自己的作用域主机命令目录及执行路径，让用户能够在原生输入框中使用该子会话预设注册的命令。

现有客户端在请求主机命令目录之前就排除了带 subagent address 的会话；通用的 `commands.list` / `commands.execute` RPC 也会拒绝 subagent-origin 会话。因此，这项功能需要同时处理客户端目录与 Host 执行路由，而不是只删除一处客户端判断。

推荐沿用现有 subagent-scoped 人类操作 RPC 的组织方式，增加命令专用路径，第一阶段聚焦已驻留的 continuable 子会话。以下给出使用场景、证据、建议范围和实现方向，供维护者评估采纳。

## 使用场景

用户在指导、审查或其他可持续交互的子会话中工作，需要使用该子会话预设注册的命令切换工作模式。命令应在子 Agent 中执行，而不是转发给父 Agent，也不应变成一条要求模型解释命令的普通消息。

我们把场景缩减为：标准客户端、一个 continuable 子会话、一个只注册 `/example-mode` 的本地命令插件。子预设还包含基础 persona；测试 fixture 负责确定性 mock 路由、创建父子会话和采集结果。没有加载指导插件、面板、结算防护或准入适配。

## 当前行为与证据

### 固定 commit 的源码依据

1. [客户端目录加载器](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-commands/src/client/service.ts#L99-L114)对带 `subagentAddress` 的会话直接返回 `[]`，因此该次不会发送 `remote.commands.list` 请求。
2. [子会话输入框选择](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-subagent/src/client/index.ts#L45-L52)只把 one-shot / unknown 替换为只读输入框；continuable 仍使用普通输入框。
3. [命令 Remote 方法](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/interaction/commands/src/index.ts#L309-L320)使用 agent-scoped lookup；[通用 agent lookup](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/agent.ts#L128-L134)拒绝 subagent-origin 会话，返回 `session/agent-busy`。因此只恢复客户端目录请求仍不足以接通命令。
4. [现有子代理人类操作 RPC](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/subagent/subagent/src/index.ts#L490-L532)已为 prompt 等操作提供独立路径，可作为命令专用路由的实现参考。

客户端贡献与主机目录是不同来源：[贡献追加路径](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-commands/src/client/service.ts#L226-L251)独立追加客户端命令，[modelSelectable](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-model-selection/src/client/directory.ts#L44-L46)也允许 continuable。因此源码中的主机目录早退不能证明所有客户端菜单项都被统一禁止。

### 安装版 `0.2.2-rc.5` 的最小复现

| 检查 | 观察结果 | 附件 |
|---|---|---|
| live 子 Agent 的 Host 服务目录 | 包含 `example-mode`、`export`、`feedback`、`permission`；父列表不包含 `example-mode` | `gateway-result-redacted.json` |
| 父会话输入 `/` | 菜单显示 6 个主机命令，以及客户端 `/file`、`/model` | `parent-menu.png` |
| 子会话输入 `/` | 没有弹出菜单；DOM 检查未发现命令 option，running / idle 均有此观察 | `child-no-menu.png`；截图展示侧栏中的子会话 |
| 子会话输入 `/example-mode` 并回车 | 该行成为普通用户消息，随后得到确定性 mock 回复 | `child-enter.png`；截图展示主区中的子会话 |
| 子会话日志 | `user/message` seq 22 为 `/example-mode`；`command/run`、`command/done` 均为 0 | `child-session-proof-redacted.json`、`child-session-redacted.jsonl` |
| 进程内 Gateway 分发 | 父 `commands/list` 成功；子 `commands/list`、`commands/execute` 返回 `session/agent-busy` | `gateway-result-redacted.json` |

安装版客户端源码也已从 `app.asar` 回查，具有相同的目录早退。GUI 使用隔离 `DSH_HOME` 和 mock 模型，没有调用外部模型 API。进程内 Gateway 证据不是浏览器 HTTP carrier 的完整往返。

子会话未弹出整个 `/` 菜单是该构建上的观察结果，其具体客户端接线原因尚未隔离；本提案的确定范围仍是作用域主机命令的目录和执行通路。

### 复现入口与边界

随附的 `d01-evidence-2026-12-05.zip` 提供截图、脱敏结果、最小预设、fixture 和隔离启动器。解压后按 `reproduction/README.md` 启动：

1. 使用安装版 DSH 启动隔离 Web profile，运行 `reproduction/reproduce.mjs`；它自动生成隔离配置，不使用现有个人 profile。
2. 启动器创建父会话和 continuable 子会话。父会话如需发送测试消息，选择确定性的 `mock` 路由。
3. 在父会话输入 `/` 作为对照；在子会话输入 `/`，再输入 `/example-mode` 并回车。
4. 对照界面结果、子日志和 Gateway 响应。`--verify` 只检查 Host 目录和 Gateway 拒绝，不代替 GUI 操作。

附件中的历史截图和日志来自 `0.2.2-rc.5`，不是固定 commit `0.2.3-alpha.3` 的运行时验证。固定 commit GUI、Desktop surface 和浏览器 carrier 抓包尚未完成；没有同配置的旧版本对照，因此不声称这是回归。随包新增的启动器是便于复现的包装，不是历史截图生成时使用的原始启动脚本。

## 期望行为与首期范围

- 已驻留的 continuable 子会话能够列出并执行自己 Agent 的有效主机命令。
- 命令目录与执行保持在子 Agent 作用域，不暴露父会话私有命令，不扩大无关 RPC 的访问范围。
- 被接纳的命令记录正常的 `command/run` / `command/done` 生命周期；失败或取消有明确结果，不回退为发送给模型的普通消息。
- one-shot / unknown 继续保持只读。全局未知 `/xxx` 的输入规则不属于这项功能。
- 首期聚焦 live 子会话。冷会话目录、恢复执行和缓存更新的具体语义可在后续设计中扩展。

## 已考虑的替代方案

- **独立面板命令控制台。** 可以增加一个解析子 Agent 后调用 Host 命令服务的入口，但目前未实现，并且会增加第二套用户交互和维护逻辑。
- **纯客户端命令贡献。** 可以展示客户端动作，但现有 `Session.command(line)` 仍调用通用的 agent-scoped 执行 RPC，不能单独解决 Host handler 的执行问题。
- **fork 时选择独立 preset。** 这是另一种架构方向；当前 fork 继承源 preset，没有独立 `agentPreset` 参数。它依赖额外功能，不作为本提案已存在的替代方式。[当前 fork 创建逻辑](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/api/session-controller/src/commands.ts#L294-L314)

## 验证范围

| 项目 | 当前证据 | 实现后需要验证 |
|---|---|---|
| 目录与作用域 | 安装版 live Host 目录、父子菜单对照 | 子菜单列出 scoped 命令；父会话及其他模式不变 |
| 命令执行 | 安装版用户消息与零命令事件、Gateway 拒绝 | handler 收到正确子 Agent，命令日志落在子会话 |
| 已认领命令失败 | 当前子会话无此成功接纳路径 | 拒绝、异常、取消不转成模型消息 |
| 未认领行 | 安装版 `/example-mode` 成为普通消息；具体客户端分支未隔离 | 注册命令接通后可被认领；未知 `/xxx` 仍按独立输入规则处理 |
| 冷恢复与缓存 | 尚未验证 | 在确定后续范围时补生命周期与失效测试 |

这是功能提案及现状证据，不是已完成的实现补丁；实现后的测试尚未执行。

## 建议采纳的方案与范围

建议优先增加 **subagent-scoped 的命令目录/执行路由**，复用现有子代理人类操作 RPC 的组织方式，并让客户端命令源对 live continuable 子会话使用该路径。

这一方案可以保留通用 agent lookup 对子代理的现有限制，只为需要持续交互的子会话增加命令能力。若复用现有命令 RPC，也建议把例外严格限定在命令目录与执行，保持其他 RPC 行为不变。

这项改动能让插件复用原生命令交互，减少额外面板入口的维护成本。希望将上述能力纳入功能评估；具体接口、恢复与资源管理方式可按上游架构调整。冷会话支持和整体 slash 菜单接线问题可作为后续扩展处理，不作为首期必须同时解决的范围。

## 证据附件

`d01-evidence-2026-12-05.zip` 包含上述 3 张 PNG、脱敏日志与 Gateway 结果，以及 `reproduction/` 下的复现入口。主帖可同时附上 3 张图片，便于直接查看。
