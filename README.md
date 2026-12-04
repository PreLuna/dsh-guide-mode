# DSH 指导模式

在 DSH 主会话旁运行继承上下文的指导会话，用独立 `guide` preset 核对事实、解释项目，并在真人授权的工作包内推进。指导会话可以并行于主会话的 goal，同时通过侧栏页签、准入控制、结算防护和独立 manager 管理。（【历史】0.2.1 时代这里叫"sidebar 专区"；0.2.2 起改为面板自有 `sidebarRightTabs` 页签。）

## 功能

- **指导会话**：继承父会话已完成轮次之前的上下文，在原生对话页继续追问、停止或修改文件。
- **goal 并行**：信任的直属指导不阻塞主会话续轮；普通工作、pending、closing 和身份未知时继续等待。
- **模型隔离**：主会话模型看不到指导及其后代，也不能通过 `send_message` / `interrupt_agent` 控制指导。
- **结算防护**：独立 Host 服务丢弃已结算指导的迟到通知，panel 热更新不卸载防护。
- **sidebar 集成**：【历史】官方 `dsh-better-sidebar` 的树/图/计数忽略指导，任务页底部提供独立指导专区（0.2.1 时代）。【现状 0.2.2-rc.5】面板用官方 `sidebarRightTabs` 自有页签，不再依赖 better-sidebar；任务页按宿主 catalog 显示指导会话。
- **归档**：手动归档停止并隐藏会话；自动归档默认关闭，可显式开启。
- **安装与包管理**：官方插件页「指导」tab 安装、升级、恢复、卸载、修复和自升级；公开 GitHub Release 来源默认免 token。
- **来源迁移**：开发 `link:` 安装可迁移到固定 Release 缓存，保留源码快照与失败恢复。
- **故障恢复**：只读诊断中断事务；缓存缺失/损坏时按 SHA 重建。

## 当前版本

截至 2026-12-01，本机 desktop 已冷安装 preset **1.4.7** / guide skill **5.5**：九个指导工具、schema 2、逐条验收和明确来源的跨会话证据。核心执行已复测，说明准确性仍有问题。当前暂停微调与安装，统一整理历轮原因，见 [问题汇总](docs/ISSUE-REVIEW.md)；代码规则见 [契约](docs/GUIDE-STATE.md)，证据见 [集成测试](docs/INTEGRATION-TEST.md)。
> 【历史】这一段是 2026-12-01 的状态与"暂停"口径；现状见下一段。

2026-12-02：运行时已迁到 DSH `0.2.2-rc.5` 的公共扩展点（`engines.dsh` + 特性探测 + `tools.guard` + `sidebarRightTabs`），本地检查与隔离 profile 安装通过；真实 GUI / 模型验收仍未完成，进度见 [迁移执行清单](docs/MIGRATION-CHECKLIST-0.2.2-rc.5.md)。同日发现本机 desktop profile 被清空（只剩空 `dependencies`），重装属于清单 6.6。

2026-12-03：面板创建、O6（隐藏指导行 + 拒绝控制工具）、第 5 个并发拒绝、goal 续轮、冷恢复结算、manager 页后端均已在隔离真实宿主实测通过；用户已在 live GUI 确认面板建会话可用。同日完成 6.6：desktop profile 由 `link:` 改为 `dist/1.1.0-4b325cee0660` 的 tgz 冷安装，兼容门零告警，其余依赖与全局技能不变。

2026-12-04：版本提升并重新打包——preset `1.4.8`、shield/admission/panel/sidebar-adapter/goal-adapter `1.2.2`、manager `1.4.3`；manager 的 `dshGuide.components` 基线同步为同一组合。同日发布 **`guide-v1.7.0`**（GitHub Release，11 个资产，含历史包共 32 个 artifact），之后用户可在「插件 → 指导」页统一安装/升级。本机 live desktop 已升级到 preset `1.4.8` / 其余 `1.2.2` / manager `1.4.3`；与发布资产字节完全一致需要 `dist/1.1.0-aea5354cb21b` 快照（见迁移证据）。

| 项目 | 值 |
|---|---|
| 仓库记录的已发布 Release | `guide-v1.7.0`（2026-12-04 发布） |
| manager | `1.4.3`（已发布；live desktop 已升级 `1.4.3`） |
| 发布六组件基线 | `1.2.2`（preset `1.4.8`）；live desktop 已升级到同一组合 |
| 支持基线 | DSH `>=0.2.2-rc.5 <0.3.0`、Cordis `>=4.1.0 <5.0.0`；better-sidebar 不再是面板必需 |
| 分发 | GitHub Releases；npm 未发布，包为 `private:true` / `UNLICENSED` |

manager 1.4.2 / `guide-v1.6.1` 的发布与自升级是历史已完成事项；本机新 preset 的冷安装与该发布组合分别记录。个人安装通过不代表 manager 的发布清单已经纳入新 preset。

> 【历史】九工具适配层尚未进入上述已发布组合：该 Release 的 preset 1.2.1 仍是 persona-only；本机当前使用经过包、安装文件与加载核对的本地 1.4.7。按旧发布基线重装/修复 preset 会退回旧行为，发行收口单独归为 IR-16，见 [问题汇总](docs/ISSUE-REVIEW.md)。2026-12-04 起 manager 的组件基线已同步到 preset 1.4.8 / 其余 1.2.2，并已发布 `guide-v1.7.0`（含历史包）。

> 本轮文档整理没有发布新包，也不改变本机安装。

> **版本线**：`1.1.1` / `1.2.0` 属于 `codex/phase5d4-release-series` 的升级验收测试版本，不是主线；`guide-v1.3.0`～`v1.5.0` 使用 `1.1.0` 基线，`guide-v1.6.0` 起统一到 `1.2.1`。组件版本因此不保证单调递增，管理器只按发布清单的精确 pin 与兼容组合选版本，不按 semver 取“最新”。发布基线和后来的本机 1.4.x 试点是不同记录；不得在相同已发布版本上替换包字节。

## 安装

### 1. 安装 manager

从 [最新 Release](https://github.com/PreLuna/dsh-guide-mode/releases/latest) 下载 `local-dsh-guide-manager-<版本>.tgz`，在官方插件页安装并重启 DSH。安装后出现「插件 → 指导」页。

### 2. 安装组件

进入「指导 → 安装组件」：

1. 选择需要的组件；
2. 预览依赖与精确版本；
3. 保存工作；
4. 确认执行并重启；
5. 返回页面核对 `verified-running`。

推荐安装六组件。`sidebar` 需要先安装官方 `dsh-better-sidebar@0.28.2`；缺失时可取消该可选组件。（【历史】该要求属于 0.2.1 时代；0.2.2 起面板不再依赖 better-sidebar，`sidebar` 组件只做只读探测、恒为 `unsupported`，装不装都能用面板。）

### 3. 外部依赖

以下不随插件打包，使用各自入口管理：

- `dsh-better-sidebar`：官方 sidebar 宿主；
- `guide` skill：按需指导方法；本机同步 5.5，固定 persona 来自 preset，技能正文不是权限来源；
- `@michengai/dsh-skills-manager`：技能管理深链；不是运行必需。

详细步骤见 [安装与升级](docs/INSTALLATION.md)。

## 日常使用

1. 在主会话先发一条消息，使父 agent 在线；
2. 右侧栏「开始」→「指导」，输入问题后开始；
3. 指导在原生对话页运行，可继续追问、Stop 或修改文件；
4. 关闭页签保留会话，可从面板或任务页重新打开；
5. 归档会停止并隐藏会话，可取消归档恢复。

详细行为见 [使用指南](docs/USER-GUIDE.md)。

## 管理页与运维

「插件 → 指导」页负责安装/升级/恢复/卸载、远端来源、link 迁移、包缓存和硬中断恢复。页面操作见 [使用指南](docs/USER-GUIDE.md)；关键原则、备份和恢复命令见 [维护与恢复](docs/MAINTENANCE.md)。

## 文档

指导能力先看这三份；安装、使用和运维文档收在索引里。

| 文档 | 内容 |
|---|---|
| [指导流程](docs/GUIDE-FLOW.md) | 八步流程、触发时机、资格过滤、停止条件 |
| [项目简报与工具契约](docs/GUIDE-STATE.md) | `.guide/PROJECT.md` 字段、合并、4 个工具、状态块、已知冲突 |
| [技能分档](docs/GUIDE-SKILLS.md) | auto / consent / user / pending 与执行边界 |
| [文档索引](docs/README.md) | 全部文档入口 |
| [限制与兼容](docs/LIMITS.md) | 支持版本、未实现、已知冲突、许可证 |
| [变更记录](CHANGELOG.md) | 各版本发布内容 |

## 仓库结构

```text
guide-panel/           指导会话、面板、HTTP API、归档
guide-admission/       原生准入与容量/身份快照
guide-shield/          结算防护 Host 服务
guide-preset/          guide persona / 工具面
guide-goal-adapter/    goal driver/join 适配
guide-sidebar-adapter/ 官方 sidebar 适配
guide-manager/         管理页、安装与包事务、发布消费端
docs/                  用户、运维、架构与开发文档
scripts/               构建、测试、发布工具
```

## 许可证

包元数据为 `private:true`、`UNLICENSED`。源码公开可见，但当前不构成开源再分发授权；对外分发前需明确许可证与命名空间。
