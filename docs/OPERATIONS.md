# 组件维护与恢复

日常维护从 DSH 的「插件 → 指导」进入。第一次安装请先看[安装与第一次使用](GETTING-STARTED.md)。管理器的操作针对当前 DSH 配置环境（profile）。如果多个环境共用同一个安装包，清理前要逐一核对。

## 只想临时关掉某个功能

先在组件卡片里切换开关，保留包和配置。指导面板、任务页适配可以即时切换。准入控制、结算防护、goal 适配需要按提示执行并重启才生效。指导预设与管理器本身没有这组开关。

启用 goal 适配会停用 DSH 原生 goal 驱动，停用或卸载适配器会恢复原生驱动。若看到「冲突」，先确认这两个驱动的状态，避免双开。

只想暂停一个项目里的指导对话时，到项目右侧面板操作。组件开关会影响同一 profile 中的其他项目。

## 安装包放在哪里，哪些能删

DSH 通常从 `<profile>/node_modules/@local/` 加载已安装的指导包。重装依赖时，包管理器还会读取该 profile 的 `package.json` 和 `pnpm-lock.yaml`，按里面的地址找安装材料。**能正常启动只能说明当前代码可用。要判断一个文件能不能删，还得看重装和回滚会去哪里找它。**

### 先看当前配置

在 PowerShell 里运行这段只读命令。例子使用默认的 `desktop` 环境。如果使用其他环境，请把 `$profileDir` 设为该 profile 的实际绝对路径。

```powershell
$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $HOME '.dsh' }
$profileDir = Join-Path $dshHome 'profiles/desktop'
$manifest = Get-Content -LiteralPath (Join-Path $profileDir 'package.json') -Raw -Encoding utf8 | ConvertFrom-Json
$manifest.dependencies.PSObject.Properties |
    Where-Object { $_.Name -like '@local/dsh-guide-*' } |
    Select-Object Name, Value
```

| 看到的来源举例 | 应保留的内容 |
|---|---|
| `file:D:/work/guide/dist/…/local-dsh-guide-panel-1.3.0.tgz` | 此路径下的原包。若是相对路径，从 profile 目录起算 |
| `file:.guide-manager/package-cache/<哈希>.tgz` | profile 内对应的固定包。这里的「缓存」可能正是当前安装来源 |
| `link:D:/work/guide/guide-panel` | 指向的开发目录。改名或删除都可能直接影响加载 |

`dist/<工作区版本>-<提交短号>/` 是本地打包输出。几次打包可能生成多个同名同版本的包，内容仍可能不同。**只要某个 profile 引用了其中的包，就保留原文件、原位置和配套校验资料。** 同一提交的源码也不能替代已经固定了哈希的安装包。

### 再查锁文件和恢复材料

用准备清理的文件夹名做一次反查。下面的示例延续上面的 `$profileDir`，请替换文件夹名。它只检查一个 profile，其他 profile 和另存的备份也要核对。

```powershell
$folder = '1.2.0-0123456789ab'
$paths = @(@('package.json', 'pnpm-lock.yaml') |
    ForEach-Object { Join-Path $profileDir $_ } |
    Where-Object { Test-Path -LiteralPath $_ })
$state = Join-Path $profileDir '.guide-manager'
if (Test-Path -LiteralPath $state) {
    $paths += Get-ChildItem -LiteralPath $state -File -Recurse |
        Where-Object { $_.Extension -in '.json', '.yaml', '.yml' } |
        Select-Object -ExpandProperty FullName
}
Select-String -LiteralPath $paths -SimpleMatch -Pattern $folder -List |
    Select-Object Path, LineNumber
```

如果还把配置备份放在 profile 之外，继续用同一个 `$folder` 查备份。下面以 DSH 主目录下自行保存的 `guide-packages` 为例。没有这个目录时，把 `$backupDir` 换成实际备份位置。

```powershell
$backupDir = Join-Path $dshHome 'guide-packages'
Get-ChildItem -LiteralPath $backupDir -File -Recurse -Force -ErrorAction Stop |
    Where-Object { $_.Name -in 'package.json', 'pnpm-lock.yaml' } |
    Select-String -SimpleMatch -Pattern $folder -List |
    Select-Object Path, LineNumber
```

- **只在历史记录里命中**时，分清它是操作日志还是以后会恢复的配置。普通日志里提到过某个目录，不代表重装需要它。
- **旧快照含有外部 `file:` 地址**时，恢复那份配置再重装仍可能需要原路径上的包。组件升级事务会另外保存涉及的旧包，但其他依赖仍可能指向外部文件。保留恢复能力时，把这些包也留好。
- **在用配置、锁文件、待执行计划、需要保留的本地清单和备份都不再引用**，且不再需要分发时，可以删掉该轮旧打包产物、多余的压缩副本和解压验证目录。只引用某几个包时，可单独清理其他产物，留下原包、`manifest.json` 和 `SHA256SUMS*.txt`。若读取报错，先处理报错再判断。

准备换电脑或重装前，退出 DSH，备份该 profile 的 `package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`pnpm-workspace.yaml`（以实际存在为准）和 `.guide-manager/`，另存外部来源包和原路径。项目里的 `.guide/PROJECT.md` 保存工作项与验收信息，随项目单独备份。提交插件源码不会替你保存这些资料。

## 升级、修复或卸载

先等当前操作结束，保存工作。一次只提交一项变更。**「下载并准备」只准备材料，确认执行后才会改动安装。** 预览后如果改了配置或换了组件版本，应重新准备和预览。

### 在线更新

1. 在「远端发布来源」点「检查更新」。缺组件选「安装缺失组件」，换版本选「升级已装组件」，更换管理器本身选「升级管理器」。
2. 选好目标，点「下载并准备」和「预览已准备计划」。核对目标、连带变更的组件和重启提示。只想升一个组件时，兼容要求也可能使其他组件一同变更。管理器升级时，另存页面提供的独立恢复命令。
3. 点「确认执行并重启」。若只显示「确认准备执行」，完成准备后按「手动恢复入口」给出的命令在外部 PowerShell 执行。执行器运行期间不要另开一次更新。
4. 重启后刷新管理页，核对操作结果、组件版本与启用状态，再回到项目打开原指导对话。遇到「等待重启核对」时，更新尚未通过运行检查。

若提示找不到兼容组合，改选与当前宿主匹配的版本。若清单缺少当前已装版本，管理器无法准备可恢复的升级，先保留现状，找包含旧版和目标版的清单。不要拿同版本的其他构建替换旧包。

### 原版本修复和卸载

在「卸载、修复与管理器升级」里选组件，点击「预览原版本修复」或「预览卸载」。修复会从固定包重新安装原版本并保留配置。卸载会检查依赖，仍有组件依赖目标时会阻止执行。例如保留指导面板时不能单独卸载准入控制。指导预设受保护，方便找回原有会话。

卸载组件会保留会话数据，也不会代为卸载用户技能、技能管理器和 better-sidebar。需要管理技能时到「设置 → 技能」，管理第三方插件时到 DSH 插件页。

### 提示来源未固定或缓存损坏

| 提示或来源 | 处理方法 |
|---|---|
| `previous-cache-unavailable` 或固定包缺失、损坏 | 先「检查更新」，再到「包缓存」点「重建缺失/损坏缓存」。只有能找到相同哈希的包才能重建 |
| `source-not-pinned` 或 `managed-tarball-required` | 检查上面的来源列表。组件升级、修复和卸载需要管理器固定的包。外部 `file:…tgz` 请保留原包，按原安装方式维护。管理器自身升级可以从可读取的外部 tgz 起步 |
| 开发来源 `link:` | 若要改用发布包，先检查更新，在「开发 link 来源迁移」点「下载并准备迁移」「预览迁移计划」。对比源码差异，保存本地改动，再确认。此入口只迁移开发链接 |

「缓存完整」只覆盖指向 `.guide-manager/package-cache/` 内按哈希命名的包。它不会核实外部 `dist` 文件，也不会把外部来源改写成固定来源。

## 从本地清单安装

不能访问远端发布页时，请准备可信的管理器 tgz、对应操作的本地清单，以及清单列出的包。先通过 DSH 插件页安装管理器并重启。即使自有包都在本地，安装其他依赖仍可能访问软件源。完全离线前，请确认这些依赖也已在本机可用。

把清单放到 `<profile>/.guide-manager/` 下的默认位置，或在管理器配置中指定清单文件的绝对路径。清单内的 tgz 路径也必须在当前机器上有效，哈希与实物一致。

| 操作 | 默认文件与配置项 | 页面入口 |
|---|---|---|
| 首装或补装 | `release-catalog.json`，`catalogPath`，格式 1 | 「安装组件」里勾选组件，点「预览所选组件」 |
| 升级组件 | `upgrade-catalog.json`，`upgradeCatalogPath`，格式 2 | 「组件升级与包版本恢复」里的「预览组件升级」 |
| 升级管理器 | `manager-catalog.json`，`managerCatalogPath`，格式 3 | 「卸载、修复与管理器升级」里的「预览管理器升级」 |

首装清单要列齐六个组件，实际安装可以只选指导面板，管理器会补齐它的依赖。核对预览后，按页面提示执行并重启。`dist/<快照目录>/manifest.json` 记录打包结果，远端 `guide-release.json` 供更新服务读取，两者都不能直接改名当本地清单用。自行生成清单请看[开发与发布](DEVELOPMENT.md)。

## 选对恢复方式

| 想恢复什么 | 从哪里恢复 |
|---|---|
| 刚才改过的组件开关 | 「更新与回滚」中的回滚助手会恢复最近一次需重启切换前的配置补丁并重启 |
| 升级前的组件版本 | 「组件升级与包版本恢复」中按时间和版本找到对应记录，点「预览包版本恢复」，核对后确认执行。原升级清单不在也能从完整事务备份预览 |
| 升级前的管理器 | 使用升级时保存的独立恢复命令。即使「插件 → 指导」打不开，也能从外部终端处理 |
| 项目文件、简报或会话 | 从自己的项目备份、版本控制或 DSH 会话记录找回。上面三种恢复均不负责项目数据 |

如果出现 `profile-changed-since-upgrade`，说明升级后 profile 的依赖或配置又变过。直接覆盖可能连其他插件的新设置一起丢掉。先保留当前配置，对照升级记录找出差异，不要删掉记录或手改校验值来强行恢复。

## 重启失败或更新中断

1. **先确认执行器是否还在运行。** 连接超时不代表安装已经停止。按页面给出的路径查看本次日志与结果。若只中断了下载，可以重试下载。若显示已恢复原配置，先核对当前版本，再重新预览。
2. **如果重启后检查未通过**，看失败的是哪个组件，核对版本、启用状态和冲突。先按[故障排查](TROUBLESHOOTING.md)定位。不要直接清空 `.guide-manager`。
3. **如果进程意外退出且提示「硬中断恢复」**，保留回执和备份，确认没有执行器继续写入，退出对应的 DSH。使用本版本管理器附带的助手，在外部 PowerShell 做只读诊断。以下命令在管理器包目录运行，`$profileDir` 沿用前面核对过的路径。

```powershell
.\helper\recover-hard-interrupt.ps1 -Profile $profileDir
```

若找不到 DSH，补上 `-DshExe` 并指定实际的 `DeepSeek Harness.exe` 完整路径。诊断给出的 `issues` 中，只有 `recoverable` 为 `true` 且备份对应本次故障时，才在同一命令后加 `-Action <action> -Id <id>`，用该条记录的实际值替换占位符。**来源迁移中断是例外**，`migration-recover` 要使用迁移回执中的 `recover-migration.mjs` 专用恢复入口。

若只剩待执行记录、没有备份或校验失败，先保留现场，切勿手删 `pending` 文件。恢复完成后重新启动 DSH，核对组件状态和原有对话，再决定是否重试。
