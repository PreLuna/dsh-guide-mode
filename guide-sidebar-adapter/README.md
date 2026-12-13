# guide-sidebar-adapter · 把指导对话放到任务页

使用兼容的 `dsh-better-sidebar` 时，可以在任务页底部单独查看指导对话。没有安装这项适配器，也可以从 DSH 右侧栏使用完整的指导面板。

## 任务页和侧栏显示不一致时

先从右侧面板打开目标对话。如果能打开，说明对话仍在。接着检查任务页的两个环节。

1. [宿主入口](index.js)只读探测 better-sidebar。`GET /guide-sidebar/api/state` 可以查看探测结果。包不存在时返回 `better-sidebar-unavailable`。
2. [客户端入口](client.entry.js)等待 `betterSidebar` 服务，找到 `subagent` 任务页描述后包装原组件。指导面板通过 `registerTaskFilter` 和 `registerTaskSection` 注册过滤规则和独立区域。宿主探测成功后，仍要检查客户端是否拿到了这个描述。

[任务视图](core.js)从普通任务的枚举结果中隐藏指导及其后代，保留通过 `byId` 直接查询会话的能力。独立区域使用未过滤的数据。任务页上的显示规则不用来判断实际授权或子会话身份。

## 修改与检查

改 `client.entry.js` 或 `core.js` 后，在仓库根目录重新生成 `client.js`，将源文件和生成结果一起提交。

```powershell
node guide-sidebar-adapter/scripts/build.mjs
npm run build:check
node --test guide-sidebar-adapter/test/filter.test.mjs guide-sidebar-adapter/test/host-state.test.mjs
```

在 DSH 中分别打开普通任务、指导对话和指导启动的子任务。确认普通任务仍可用，指导只出现在独立区域，点击后能找回原对话。支持版本见[兼容性说明](../docs/LIMITS.md)。
