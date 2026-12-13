# guide-panel · 右侧指导面板

面板负责创建和找回指导对话、选择工作项、展示提问和发送命令。项目里是否已经保存了一条修改，要看命令结果和最新简报。只有面板上的预览还不够。

## 从一个按钮追到宿主

以「编辑工作项」为例。在 [client.js](client.js) 里找到 `editorPayload`，它从表单生成变更内容。预览和确认分别发送 `item propose`、`item apply`。确认后重读项目摘要，检查目标编号和字段是否正确。

[index.js](index.js) 同时注册 `guide-fork` 提供者和 `/guide/api/` 路由。父会话、指导身份、连接状态和命令参数都在宿主侧检查。在线目标可以直接执行命令。需要唤醒的目标若先返回 `queued`，要先读回状态再决定是否重试。

| 现象 | 先看哪里 |
|---|---|
| 面板打不开或无法创建 | [compatibility.js](compatibility.js) 探测宿主能力。随后看 `state` 里的准入原因 |
| 摘要与实际进度不同 | [project.js](project.js) 读取简报摘要。命令执行前预设还会完整校验 |
| 问题卡收起或回答被拒 | [questions.js](questions.js) 匹配待答问题及会话，检查是否已超时或被替代 |
| 主会话模型仍能操作指导 | [model-projection.js](model-projection.js) 检查列表过滤和控制工具的实际启用状态 |

关闭页签不等于归档。用户选择归档时才请求宿主停止该段对话并归档。右侧面板不依赖可选的任务页适配器。

## 验证

在仓库根目录运行下列测试，再从真实主会话创建指导，检查预览、确认和重新打开后的结果。

```powershell
node --test guide-panel/test/host-route.test.mjs guide-panel/test/panel-render.test.mjs guide-panel/test/questions.test.mjs
```

继续阅读[实现原理](../docs/ARCHITECTURE.md)或[日常使用](../docs/USER-GUIDE.md)。
