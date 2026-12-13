# guide-manager · 安装与维护

管理器给 DSH 官方插件页增加「指导」页签。它可以单独启动。刚装好管理器却还看不到项目侧栏时，先在这里安装指导面板和依赖。

## 第一次安装

从[发布页](https://github.com/PreLuna/dsh-guide-mode/releases)取得与 DSH 兼容的管理器 tgz，使用官方插件页安装并重启。进入「远端发布来源」，检查更新并选择「安装缺失组件」。选择指导面板，核对预设、准入和结算防护是否已加入计划。按页面提示下载、预览、确认并重启。

开发者持有本地清单时使用「安装组件」。任务页与 goal 适配均按需要选装。正常使用指导无需单独安装所有可选组件。

## 怎样判断一次安装已经完成

在 [client.js](client.js) 看到预览，只说明页面拿到了计划。对照下列三个时点排查实际结果。

1. **准备。** [index.js](index.js) 从宿主和目标配置读取环境，页面提交用户确认的计划。安装器把要用的组件包按 SHA-256 固定到配置目录下的 `.guide-manager/package-cache/`。
2. **执行。** 计划绑定 profile、配置快照和控制器。自动重启时由外部进程接手，手动方式使用页面生成的助手入口。写入前核对计划，备份 `package.json`、`pnpm-lock.yaml`、`cordis.patch.yml` 和 `pnpm-workspace.yaml`。
3. **重启核验。** 对照执行计划、操作结果、实际包版本及服务状态。安装结果 `verified-running` 和组件的运行证据应分开看。`ready-unverified` 还需要打开对应功能实测。

## 从哪里恢复

安装、版本切换、维护和来源迁移有各自的事务记录。遇到中断保留原配置、待执行文件和备份。先看 [recovery.js](recovery.js) 的诊断结果和页面指引。迁移事务有独立恢复入口，不能用普通升级回滚代替。

旧环境若直接引用仓库 `dist` 下的包，移走文件会破坏原来的 `file:` 来源。[maintenance.js](maintenance.js) 对六个组件要求摘要固定的缓存路径。不能仅凭插件能打开就断定管理器能接管该来源。

在源码仓库中，操作步骤见[安装维护](../docs/OPERATIONS.md)。修改安装逻辑后，从仓库根目录运行：

```powershell
node --test guide-manager/test/install.test.mjs guide-manager/test/maintenance.test.mjs guide-manager/test/recovery.test.mjs
```
