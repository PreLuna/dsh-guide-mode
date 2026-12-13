# guide-admission · 新建指导的名额检查

当前主会话还能开几段指导，同时给普通任务留出空间？这个服务在新建指导时做准入检查，普通子代理仍由宿主管理。

## 怎样读一次容量快照

假设宿主上限为 8，`reserve` 为 2，`maxGuides` 为 4。当前池里有 5 名活跃成员，其中 2 名是指导。按指导数量还可以开 2 段，但扣掉普通工作的预留名额，池中只余 1 个位置，所以 `available` 为 1。

[core.js](core.js) 根据父会话所在的根池计数，把正在启动的请求也算进去。`used` 表示占用总数，`guides` 表示其中的指导数。读不到宿主容量时，仍会检查指导上限。配置默认值为 `reserve = 2`、`maxGuides = 4`。

## 明明有空位，为什么没能启动

先读 `state` 返回的 `admission.reason`。`reserve` 表示继续创建会占用预留名额，`global-guides` 表示达到指导上限。`parent-unavailable` 时先确认父会话仍在线。`identity-unknown` 或 `snapshot-failed` 则要检查身份查询和服务读取。

再看 `enforcement`。`public-start-activation` 表示已接入宿主的启动入口，会在启动时复查。`advisory-panel-assert` 只有面板发起前的检查。`unavailable` 表示缺少可用的准入服务。面板预览和实际启动之间，别的任务也可能占掉名额。

在仓库根目录运行 `node --test guide-admission/test/core.test.mjs`。完整创建流程见[实现原理](../docs/ARCHITECTURE.md)。
