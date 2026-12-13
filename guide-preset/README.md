# guide-preset · 指导对话的行为与工具

这份预设为指导子会话注册 `/guide-mode` 和 13 个模型工具。用户可以在面板选择「规划」，也可以在指导对话里单独发送 `/guide-mode plan W1`。命令成功后，再发“请给我两种提纲”，才有需要模型回答的具体任务。

## 沿着一次写入查代码

1. [cordis.patch.yml](cordis.patch.yml) 注册 `guide` 预设。根入口 [feedback-host.js](feedback-host.js) 仅为浏览器命令反馈提供加载位置，不挂载工具和运行状态，指导工具在预设作用域的 [index.js](index.js) 注册。
2. [commands.js](commands.js) 处理建档、工作项预览与写入、授权、委托、人工确认和撤销。普通提问与推荐卡不能代替用户发出命令。
3. [runtime.js](runtime.js) 从会话事件恢复权限和回执。实际操作由 [guard.js](guard.js) 检查范围，写文件前还会调用 [snapshot.js](snapshot.js)。在委托执行下，新的用户回合需要新的执行检查点。
4. [store.js](store.js) 读写 `.guide/PROJECT.md`。简报保存项目记录和证据索引。[receipts.js](receipts.js) 回查宿主签发的记录，再由 [guide_verify](tools/guide-verify.js) 汇总。

## 13 个工具怎么配合

| 任务 | 工具 | 判断结果时看什么 |
|---|---|---|
| 了解进展 | `guide_brief`、`guide_next`、`guide_control` | 分别看项目记录、推荐和当前会话权限 |
| 查看现场 | `guide_probe`、`guide_repo` | 工作区实际布局、未提交差异和提交记录 |
| 计划与沟通 | `guide_prepare`、`guide_ask`、`guide_propose`、`guide_mode` | 候选技能、用户选择、待发送命令和已有委托的范围 |
| 更新项目 | `guide_update`、`guide_openspec` | 读回修改后的字段、绑定的变更和校验结果 |
| 验收 | `guide_check`、`guide_verify` | 哪条证据匹配哪项要求，是否仍然有效 |

`engine/` 从仓库的 `guide-engine/core/` 同步。外部 `guide` 技能需要在目标环境中单独部署。使用时先核对可用性，再判断是否可以加载。

在仓库根目录运行 `node --test guide-preset/test/standing.test.mjs guide-preset/test/acceptance.test.mjs`，验证委托范围和证据判定。使用方法见[命令手册](../docs/COMMANDS.md)，工具参数见[技术参考](../docs/REFERENCE.md)。
