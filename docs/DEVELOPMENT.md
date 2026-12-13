# 在本地验证改动并准备发布

如果只是想用插件，直接按[安装指南](GETTING-STARTED.md)安装管理器。下面的命令面向维护者，在仓库根目录的 PowerShell 中运行。先在独立副本验证，避免开发用的安装来源进入日常使用的 DSH 环境。

## 第一次运行测试

准备 Windows、Git、Node.js 24.13 或以上的 24.x 版本、随 Node 提供的 npm 和可用的 `tar`。在已检出的仓库执行下面四条命令，逐条检查退出码。仓库根目录无需先装一遍依赖。

```powershell
npm run doctor
npm run repo:check
npm run build:check
npm test
```

- `doctor` 读取七个包的元数据、发布源设置和本机 `guide` 技能。`guideSkill.available` 为 `false` 表示这台机器缺少外部技能，不代表单元测试失败。
- `repo:check` 检查不应提交的文件、Markdown 链接目标和阅读版资源。不要把自己的 `.guide/`、旧教程截图或安装目录加入提交。
- `build:check` 比较侧栏客户端与源文件。若不一致，按下节重新生成。
- `npm test` 调用[测试入口](../scripts/test.mjs)，每组输出一行 JSON。失败时先找 `passed: false` 的 `path`，例如 `node --test guide-panel/test/host-route.test.mjs` 可以单独复跑面板路由。它也检查预设内的核心副本。测试不要求仓库里存在你自己的项目简报。

### 根据改动选择复测入口

| 改了什么 | 先做什么 | 看到什么才算通过 |
|---|---|---|
| 简报、验收、决策逻辑 | 改 `guide-engine/core/`，运行 `npm run engine:sync`，再运行 `npm run engine:check` | `guide-preset/engine/` 与核心逐文件一致 |
| 指导命令或模式 | 运行 `node --test guide-preset/test/composer-source.test.mjs guide-preset/test/standing.test.mjs` | 原始输入、模式切换、授权范围和下一回合的检查点符合预期 |
| 侧栏任务页 | 改 `guide-sidebar-adapter/client.entry.js` 或 `core.js`，运行 `node guide-sidebar-adapter/scripts/build.mjs` | `npm run build:check` 通过，生成的 `client.js` 一起提交 |
| 管理器或打包流程 | 运行 `node --test guide-manager/test/release.test.mjs` | 临时仓库生成的包和清单匹配，草稿上传与冲突检查通过模拟测试 |

如果现象涉及宿主界面，用下方的实机步骤复核。测试中模拟的确认卡无法证明真实 DSH 上的按钮位置和重启行为。追踪调用关系见[实现原理](ARCHITECTURE.md)。

## 在隔离项目里做一次实机检查

使用独立的测试配置和空工作区。打开「插件 → 指导」核对管理器、面板和依赖版本，记录实际 DSH 版本。若测试是为了验证某个修复，还应记录打包使用的提交号。

1. **创建。** 主会话完整回答一次，打开指导，创建简报。应能看到第一项。切回主会话，确认原对话仍能使用。
2. **规划。** 按[首篇教程](../教程/01-入门.md)填好标准。点「规划」后另发提纲任务，检查收到提纲且工作区没有多出交付文件。
3. **写入。** 选「委托执行」，要求只创建 `上手说明.md`。先选「先讨论」，确认文件还没生成，并用 `guide_control` 查原委托。由你发 `/guide-mode discuss`，确认委托已清空。再次委托并在新检查点选「继续」，从磁盘打开文件核对。
4. **验收。** 实际照着说明做一次，再按简报里的编号确认人工条目，请指导调用 `guide_verify`。检查每条结果及工作项状态。
5. **恢复。** 回到讨论，归档并重新打开。问清当前工作项、模式和委托，核实项目进度可读，旧执行权限没有随归档恢复。

出现偏差时，保留最小复现步骤、脱敏后的提示和预期结果。涉及安装升级时还要核对重启后的组件版本，不能只看“准备完成”。

## 教程怎样进入同一版本

`教程/` 下的 Markdown、配图、练习和生成的阅读版都进入源码提交。编辑后需要带有 `markdown-it-py` 的 Python 环境。首次准备可以在仓库外的虚拟环境里安装该依赖。

```powershell
python -m pip install markdown-it-py
python scripts/build-tutorial.py
node scripts/check-tutorial.mjs
node scripts/check-tutorial-labs.mjs
```

第一套练习用临时项目复现建档、试读、委托、证据过期、撤销和搜索。第二套覆盖命令、迁移和工具。要补测 OpenSpec，请让本地 Node 可解析 OpenSpec 2.2.0，再运行 `node scripts/check-tutorial-labs.mjs --openspec`。若依赖已装在 DSH 的 desktop 配置里，下面的设置仅在当前终端生效。

```powershell
$env:NODE_PATH = Join-Path $HOME '.dsh/profiles/desktop/node_modules'
node scripts/check-tutorial-labs.mjs --openspec
```

重建后用浏览器打开[阅读版](../教程/阅读版.html)，在手机宽度和桌面宽度各检查一次。试点速查表中的实验编号，确认图片、练习文件和参考资料都能打开。新增图片还要人工检查姓名、路径、会话标识和无关窗口。

## 选择打包方式

### 只验证改动，尚未提交

```powershell
npm run manager:release -- --output dist/local-preview
```

这个命令从当前工作区生成七个包，以及本地安装清单 `release-catalog.json`、管理器清单 `manager-catalog.json`、清单配置和文件明细。输出目录必须是新目录。需要测试多版本升级时，可以从一份或多份本地清单构建升级目录。

```powershell
npm run manager:upgrade-catalog -- --release dist/local-preview --output dist/upgrade-preview.json
```

### 需要能精确复现的本地快照

```powershell
git status --short
npm run pack:local
```

先确认没有待提交的修改。`pack:local` 从 HEAD 导出源码，核对解压清单，再生成安装包。输出写入 `dist/<根包版本>-<提交号前12位>/`。已有同名目录时会停止，以免覆盖上次结果。目录名里的版本来自仓库根 `package.json`，各插件自身的版本在 `manifest.json` 中。

**先查谁还在引用安装包，再清理构建目录。** 例如把 `dist` 下的包直接装进 DSH 后，配置和锁文件可能长期引用 `file:…/dist/…tgz`。复制项目、切换分支或备份 Git 都不会带走被忽略的安装包。当前配置和打算保留的回滚配置都要查，见[安装维护](OPERATIONS.md)。

下面的命令只读核对某个完整快照的 SHA-256。把目录替换为实际输出路径。

```powershell
$release = 'dist/<完整快照目录名>'
Get-Content (Join-Path $release 'SHA256SUMS.txt') | ForEach-Object {
    $expected, $name = $_ -split '  ', 2
    $actual = (Get-FileHash -LiteralPath (Join-Path $release $name) -Algorithm SHA256 -ErrorAction Stop).Hash
    if ($actual -ne $expected) { throw "校验失败 $name" }
}
```

### 为 GitHub Release 做离线预检

使用已经提交的代码。下面的占位标签要换成计划发布的实际标签。目录也要选尚不存在的新位置。

```powershell
$commit = git rev-parse HEAD
$tag = 'guide-vX.Y.Z'
npm run manager:remote-release -- --repository PreLuna/dsh-guide-mode --commit $commit --tag $tag --output dist/release-check
npm run manager:github-release -- verify --bundle dist/release-check
```

这两条命令不会上传。产物包括七个安装包、`guide-release.json`、`source-config.example.json`、`release-notes.md` 和 `SHA256SUMS.txt`。`publish-plan.json` 供流程校验，`artifacts/` 保存按摘要索引的包。离线预检没有自动读到远端历史，若已有导出的历史目录，在构建命令中追加 `--previous <历史目录>`，检查版本和兼容组合。

## 发布检查

1. 比较本次改动涉及的包及其 `package.json`。**已发布的同名同版本包不能换内容。** 包内 README 也会进入 tgz。已发布版本的文件内容发生变化时，更新该包版本及管理器的 `dshGuide.components` 组合，核对[变更记录](../CHANGELOG.md)。仅压缩结果不同且各文件完全相同时，构建器会复用已核验的原包。
2. 核对目标提交、标签与渠道。工作流读取发布历史，保留旧工件和兼容组合。发布页会链接到该提交下的教程，下载对应源码即可离线阅读，无需上传另一套教程压缩包。
3. 使用[发布工作流](../.github/workflows/release.yml)。手动选择 `prepare` 只生成并验证产物。推送匹配 `guide-*` 的标签或手动选择 `draft` 会上传草稿，上传前核对标签指向。相同草稿可续传，遇到同名不同内容会停止。
4. 在草稿页核对版本、渠道、七个包、四个附属文件和教程链接。只有手动选择 `publish` 才进入正式发布步骤。发布前确认仓库授权和分发范围，源码包不应包含私人截图、本机工作区状态或安装备份。

[返回文档首页](README.md)
