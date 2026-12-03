# guide-sidebar-adapter

> **标注说明（2026-12-03）**：本包在 DSH `0.2.1-rc.3` 时代负责接管 `dsh-better-sidebar` 的任务页视图。0.2.2-rc.5 起该路线已放弃：包内只剩宿主侧只读探测，**client 相关代码与构建脚本是历史遗留，不参与 `npm test`、不被宿主加载**。以下"历史"小节保留原说明。

## 现状（0.2.2-rc.5）

- `index.js` 只提供 `guideSidebarHost.getState()`：探测公共 `sidebarRightTabs.register` 是否存在，返回 `{ supported: false, reason: 'optional-section-injection-unavailable' }`；
- 不再注入 `dsh.client`，不再修改第三方 tab，不再核验 better-sidebar 版本或 client 产物；
- 面板改用官方 `sidebarRightTabs` 注册自有页签，因此本组件的 `unsupported` 不影响主面板；
- 任务页会显示指导会话（宿主 subagent catalog 行为，设计文档 §4.2 已接受）。

## 历史（0.2.1-rc.3，仅存档）

基于未经修改的官方 `dsh-better-sidebar@0.28.2`，包装其浏览器模块的 `apply()`。在独立 sessions 作用域中：

- 任务枚举和 catalog 过滤指导；
- 按 ID 直接访问会话保持完整；
- 主会话、其他插件与模型工具的 sessions 服务不变。

指导专区位于原任务页底部，使用独立滚动区；原任务图/树组件完整复用。adapter 提供 `guideSidebarAdapter` 版本 1 注册接口，panel 在 active 模式优先使用。

### 历史构建

没有上游源码副本或依赖 fork 的构建过程。`node scripts/build.mjs` 只拼装本包自己的 vanilla JavaScript；发布文件不包含研究提取件、官方包缓存或测试 fixture。

```powershell
node guide-sidebar-adapter/scripts/build.mjs
node guide-sidebar-adapter/scripts/build.mjs --check
```

修改 core/entry 后先 build，再检查；CI 也执行检查。**0.2.2 起 `client.js`/`core.js`/`client.entry.js`/`scripts/build.mjs` 均为历史遗留，根 `npm test` 不再运行 `build --check`，也不运行这两个 client 测试。**

### 历史兼容

同时核验官方 client 产物、宿主 client-modules 产物及 Cordis 版本。未知版本/产物保持原侧栏，panel 提示兼容功能不可用。

装载/卸载兼容层通过宿主 `tearDownEntryFiber()` 刷新一次原侧栏客户端，再交给原 `apply()`；不停止 Host agent、不删除会话或设置。

### 历史安装与回退

由 manager 六组件流程安装。关闭 DSH 后由 manager 保存文件级恢复信息，登记 adapter 的 link/bundle；回退恢复原官方文件与配置选择，保留其他 profile 配置。替换文件核对 SHA-256，不写穿硬链接。

### 历史边界

- 不覆盖或重建官方 sidebar；
- 快速页签切换/刷新时原宿主偶有 WebSocket/session released 提示，验收保留日志；
- 未知官方版本不保证装饰效果。

## 包内历史文件

| 文件 | 状态 |
|---|---|
| `core.js`、`client.js`、`client.entry.js`、`scripts/build.mjs` | 历史遗留：不注入、不加载、不进 `npm test`；保留供追溯 |
| `test/core.test.mjs`、`test/generated-client.test.mjs`、`test/official-consumers.test.mjs` | 历史测试：已从 `scripts/test.mjs` 的路径列表移出 |
| `package.json` 的 `scripts.build/test` | 历史命令，仅手动可用；根 `npm test` 不调用。`peerDependencies` 已于 2026-12-03 删除（本包不再 import better-sidebar） |
