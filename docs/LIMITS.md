# 当前限制与兼容

> 【历史 2026-12-01】保持本机 1.4.7 / guide 5.5，当时仅整理文档与统一研究。本文列能力与验证边界，问题状态集中见 [历轮汇总](ISSUE-REVIEW.md)，原轮次证据见 [测试记录](INTEGRATION-TEST.md)。隔离未默认启用；新 preset 于 2026-12-04 随 guide-v1.7.0 发布。
> 2026-12-02 · 宿主基线改为 DSH 0.2.2-rc.5（路线 B）。下面“已有边界”第一条已按新基线更新；0.2.2 上的 GUI 与模型验收仍未跑完，见 [迁移清单](MIGRATION-CHECKLIST-0.2.2-rc.5.md) 6.3。
> 2026-12-04 · `guide-v1.7.0` 已发布，本机升级到 preset 1.4.8 / 组件 1.2.2 / manager 1.4.3，guide skill v5.5 已同步。仍未验证：旧发布组合→v1.7.0 的页面升级（无其他用户前不做）、better-sidebar 升降级、`interrupt_agent` 暴露时拒绝、本机 preset/sidebar 与发布资产字节对齐。

## 已有边界

- 支持的宿主范围是 DSH `>=0.2.2-rc.5 <0.3.0`、Cordis `>=4.1.0 <5.0.0`；0.3 及以后需重新验证。`better-sidebar` 不再是主面板必需：面板用自己的 `sidebarRightTabs` 页签；sidebar 组件只做只读探测并保持 `unsupported`，不影响面板。
- 0.2.2 的启动探测只证明公共 API 的形状（`subagents.startActivation/listDescendants/namesOf/resolveName/waitForTreeWork`、`tools.guard` 等），不证明语义。任一项缺失时会进入 `unsupported` 并带 reason（如 `tools-guard-unavailable`、`missing-host-contract`），不会静默当成可用。
- `tools.guard` 在 0.2.2 是同步调用，而 `subagents.resolveName` 是异步的：守卫只能拦“已知道是指导”的目标，精确解析由一层 execute 包装完成。并发改名或旧名字可能短暂穿透守卫，最终仍会被包装拒绝。
- 0.2.2 的 `subagents` 经 Cordis 访问器代理暴露。旧探针用 `startActivation` 的函数同一性判断赋值，得到 `write: silently-ignored`，因此一度把准入标为 `advisory-panel-assert`。**2026-12-06 隔离 Host 更正**：绕过面板直接调用 `ctx.subagents.startActivation` 的第 5 个指导被 `startActivationWithAdmission` 拒绝（`enforcement=public-start-activation`），说明至少在该安装版 `0.2.2-rc.5` Host 上包装是硬校验；函数同一性探针可能被访问器代理的读时包装误导。面板的 `assertAvailable` 仍在 wrapper 之前做一次早期拒绝。state 的 `enforcement` 字段仍区分两种形态，但不要把 `write: silently-ignored` 单独当作 advisory 证据。
- **O6 在 0.2.2 上按 Agent scope 生效。** 0.2.2 的工具注册在 Agent scope 里，`tools.get(name)`（不传 scope）只查全局视图、恒为 `undefined`；投影改为遍历 `agents.list()` + `tools.view(agent)` 逐个包装定义（同一函数对象只包一次），并在 `agent/created`、`tools/change` 时重扫。隔离真实 Host 实测：`list_agents` 不再出现指导行，`send_message`/`interrupt_agent` 指向指导会被拒并返回 `CONTROL_DENY_REASON`。
- **任务页会显示指导会话，这是预期。** 指导会话是本地子代理，0.2.2 的 subagent catalog 一定收录（`Local children always enter the parent catalog`），没有公开 seam 可以隐藏；设计文档 §4.2 已把"宿主没有隐藏成员能力"列为必要成本。旧版靠改 `dsh-better-sidebar` 的 tab 组件隐藏，路线 B 不再走这条路。
- 隔离 profile 的默认 preset 只暴露 `list_agents`/`send_message`，没有 `interrupt_agent`；投影会把它标成 `exposed: 0`，出现时同样拦截。
- 2026-12-03 在一个隔离真实宿主里实测了四条关键行为：第 5 个指导被拒；指导在跑时 goal 轮次照常推进（同一条件下公共 `waitForTreeWork` 会阻塞）；冷恢复后指导的结算不进主对话（普通子代理的结算仍会进，作为对照）。这些是脚本实测，不是 GUI 观感；任务页显示指导会话仍属已知边界。
- 模型接口契约 2，项目 schema 2；兼容读取 schema 1，写入前迁移并备份。旧模型参数已移除，不能依赖旧工具描述继续调用。
- 当前权限只来自宿主人类命令。项目文件、观察记录、技能同意、完成标记都不能签发权限。
- 指导默认讨论不落盘；读、刷新和推荐工具均只读。观察来源仍需要模型如实记录，不是系统证明模型理解全部历史。
- 不持续读取父会话的后续轮次；跨会话证据查询只针对明确索引的原始记录，不代表吸收全部聊天。

## 验收能证明什么

- 程序证明声明的检查实际运行、回执来自对应工作区与会话、源码及标准仍匹配、必需条目已覆盖。
- 测试质量、断言是否足够、条目是否完整仍需审查。用户体验和理解由用户确认，不能从自动测试推断。
- file 回执不能独立证明功能；OpenSpec 勾选和 validate 不代替验收。
- 跨会话原始日志不可用时拒绝通过，要求重做检查。项目 JSON 中的索引或历史 verified 不能替代原始回执。
- 旧验收保留为历史结论，标注 legacy，不伪造为新版宿主回执。

## 工具和系统权限

- 只支持有限工具集合；子代理、workflow、后台任务、额外 todo、原生计划模式及多文件 apply_patch 未开放。
- plan 文件写入限 openspec/ 和 _bmad-output/；execute 才开放原生 shell 和代码写入。
- 插件不解析任意 shell 的所有副作用。系统和工作区外权限由宿主沙箱与审批决定；使用 danger-full-access 时没有工作区外的系统级隔离。本轮不改用户的全局权限默认值。
- 1.4.7 的本机隔离试验仅验证有限文件写入边界：临时目录普通命令拒绝外部写入、允许产物和缓存，但 node/npm 测试子进程 spawn EPERM；D 盘样例在 ACL 设置阶段 Win32 5。项目内 .guide 与外部读取未隔离，网络未测，临时样例 ACL 变更保留。未默认启用，不把试验的环境失败说成项目功能缺陷；现有非零测试结果分类仍需后续专门研究。
- 专业技能只开放精选 BMAD；用户从其他模式修改全局 BMAD 运行文件会影响本地组合，需要重新核对版本。
- node-test/npm-test 为当前测试适配器；暂不提供任意命令白名单编辑、Python/Java/Unity 专用验收适配器。
- guide_probe 是有限只读诊断，不是自由 shell：清单只代表声明，Git 仅当前根目录/单文件本地查询，需要 Git 2.49+，链接、不适配配置、不可完整核对的过滤器会拒绝；输出截断标 partial。不运行 npm ls、tsc 或项目脚本，不自动安装环境。宿主 Node 不能冒充项目环境，诊断不能作为验收通过证明。
- 概览与交接是现有状态的只读输出；不新增总览数据库、交接文件、接收会话或权限。present 仍未开放，读图已支持；多文件补丁仍后置。
- 测试时限默认请求 5 分钟，配置范围 1–30 分钟，受宿主实际上限约束。超时/取消/执行异常暂停执行且不记功能失败；不提供无限等待或自动后台续跑。清理未确认时需人工检查残留进程并重启宿主，在新会话继续。
- 快照支持 Git 文件清单或小型普通目录；超过 4000 文件/64 MiB、不可核实链接等情况拒绝。忽略 .guide、openspec、_bmad-output、依赖和常见构建目录；规格另有归档快照。

## 当前问题与验证范围

- 解释准确性仍有边界：查询范围、判断原因、动作效果、正式标准及原生日志追溯可能被误述。已确认 full/handoff 省略绑定信息的显示缺口；具体状态集中维护在 IR-07/09/10/11/12，不在各页重复新增一份清单。
- guide_next 的 stale 路径与 handoff/overview 的候选呈现不同，见 IR-13。它是已确认设计差异，不把模型如实转述差异当作新错误。
- 程序测试、原生宿主、实际安装加载和真实模型说明证明不同层次。1.4.4 六项手测五项有直接记录；新版可选超时/暂停说明及真实手动技能失败 UI 链未全部覆盖。未覆盖不等于已故障，也不算通过；归 IR-17 管理。
- W5 已由用户确认体验收尾，原生 accept 覆盖 C1–C4；项目为 done、尚无对应 guide_verify 汇总。后续机制解释问题不重开 W5。
- 本地冷安装与 guide 技能同步已提供；正常 manager 发布/升级组合和技能来源仍属独立 R1 收口（IR-16）。manager 提示 preset 超出旧基线时，需要与真实加载错误区分。
- 每次专项通过只覆盖声明目标；后续出现新的因果误述，不反向撤销已证实的执行结果。A–D/E1 不建立提示长度、推理档位或注意力机制的因果结论。
- present、多文件补丁和额外编排按既有产品取舍后置（IR-14），宿主隔离另有不适配与未测边界（IR-15）；不自动变成本轮必须补齐的功能。
- 回退旧插件时要同时处理项目 schema 备份。原文备份保留，新格式之后的改动不会自动反向迁移。
