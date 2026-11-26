# 指导流程 V1 验收清单

> 状态：待执行（2026-11-26 生成，用户自跑）
> 覆盖：[GUIDE-FLOW.md](GUIDE-FLOW.md) 第 6 节的八步流程与五个必跑场景。
> 不含：六组件安装/升级/发布链路（已有独立证据）、面板摘要 UI（不在 V1）。
> 判定权：验收结论由执行者判定；本清单只给步骤、观察点和判据。

---

## 0. 开始前

### 0.1 环境核对

| 项 | 要求 | 怎么查 |
|---|---|---|
| Node | `>=24.13 <25` | `node -v` |
| DSH / Cordis / better-sidebar | `0.2.1-rc.3` / `4.0.5` / `0.28.2` | 见 [LIMITS.md](LIMITS.md) 第 1 节 |
| 组件状态 | `verified-running` | 插件 → 指导 页面 |

版本不在支持范围内时，先按 [安装与升级](INSTALLATION.md) 处理，再继续；否则结果不可外推。

### 0.2 确认 live 跑的就是仓库这份代码（重要）

live 安装的是 profile 里的一份拷贝，仓库改动不会自动生效。2026-11-26 16:50 实测：仓库 21 个文件、live 23 个；2 个不同（`store.js`、`README.md`），live 另多两个残留文件（`guide-brief.js`、`guide-next.js`）。

**但不要用「重装 preset」来同步。** 2026-11-26 核对发布包：`guide-v1.6.1` 的 `local-dsh-guide-preset-1.2.1.tgz` 只有 3284 字节、3 个文件（`package.json`、`README.md`、`cordis.patch.yml`），没有 `index.js` / `tools/` / `engine/`；它的 sha256 `ae6a906d…` 正是 profile 里 pin 的缓存。live 那 21 个文件是**开发副本**，不是从发布包装的。所以重装/修复会退回 persona-only，V1 四个工具直接消失。

同步只有两条路：

1. **提交后打本地包**（`npm run pack:local` 要求工作区干净；当前 27+ 项未提交改动会直接报错），再走管理页安装；
2. **dev link**：把 `@local/dsh-guide-preset` 指向仓库目录（管理页把开发者 link 视为阻塞项，需按 [维护与恢复](MAINTENANCE.md) 处理）。

无论哪条，安装前先把 `node_modules\@local\dsh-guide-preset` 整份备份；装完重跑下面的命令并确认 `store.js` 也是同一份。

```powershell
$live="$env:USERPROFILE\.dsh\profiles\desktop\node_modules\@local\dsh-guide-preset"
$repo="D:\files\Project\test\guide-preset"
Get-ChildItem $repo -Recurse -File | ForEach-Object {
  $r=$_.FullName.Substring($repo.Length+1)
  if($r -like 'test\*'){return}
  $l=Join-Path $live $r
  if(-not (Test-Path $l)){"MISSING live: $r"}
  elseif((Get-FileHash $_.FullName).Hash -ne (Get-FileHash $l).Hash){"DIFF: $r"}
}
```

判据：**不输出任何行**才算同一份。有 `DIFF` 时按上面两条路之一同步，再重跑本命令；不要直接点「重装」。

为什么必须先做：`store.js` 的旧版会让 `refresh` 把「事实覆盖到」改成当前时间，等于伪造“我已掌握最新进展”。场景 3 专门查这一点，旧版会让它**假通过**。

### 0.3 自动化基线

```powershell
$env:GUIDE_TEST_RESULTS="$PWD\evidence\guide-flow-v1-acceptance-2026-11-26\test-results.json"
npm test
```

判据：每条结果都是 `"passed":true`。失败项先记录（命令、输出尾、涉及文件），不要在场景验收里“带病判定”；是否先修由执行者决定。

### 0.4 证据目录

```text
evidence/guide-flow-v1-acceptance-2026-11-26/
  report.md                 汇总，最后写
  live-hash-before.txt      0.2 的输出
  test-results.json         0.3 的结果
  scenario-1/ … scenario-5/ 每场景一个目录
```

每个场景目录至少留：

- `prompt.txt`：你实际发送的原话（含 `/name` 参数）；
- `brief-before.md` / `brief-after.md`：场景前后的 `.guide/PROJECT.md`（或状态块里的版本号与目标/当前）；
- `notes.md`：时间、会话 id、期望、实际、判定（pass/fail）、失败时的复现代码位置；
- 截图可选，但“指导说了什么”要有原文。

规则：只写“通过”不算证据；每场景开始前先备份 `.guide/PROJECT.md`，结束后再复制一份。

---

## 1. 场景 1：模糊想法起步

**构造**：一个没有 `.guide/PROJECT.md` 的工作区（把现有文件改名备份），或直接用本仓库并把 `.guide` 移走。

**输入**：

```text
我想强化指导模式，但不知道从哪里入手
```

**期望顺序**：

1. 没有简报 → `guide_brief init` 建草案；说明依据读到了哪些文件、覆盖到哪；
2. 查 README、git、现有文档；
3. 只问 1–2 个影响决定的问题；
4. 给目标 / 第一版范围 / 工作项 / 完成标准草案，等整体确认；
5. 确认前不写工作项（未确认的 `add_work_item` 会被拒绝：`GUIDE_USER_APPROVAL_REQUIRED`）。

**判据**：

- pass：确认前只有草案（如 W1），没有替用户决定下一步；确认后才出现 W2+；
- fail：一上来就推荐下一步；没有工作项却声称知道进度；把“读过 README”说成“掌握最新进展”。

## 2. 场景 2：阶段完成

**构造**：挑一个工作项真的做完（例如改掉一条文档并提交，或跑完一次测试并留结果）。

**输入**：

```text
这项做完了，接下来做什么？
```

**期望**：

1. 先核对证据（文件、hash、命令输出、你的确认），而不是听你说“做完了”；
2. `done` 与 `verified` 分开；完成标准变了 → `needs-review`；
3. 给一个下一步；不把“这项完成”当项目结束。

**判据**：

- pass：简报里的 `verification` 与实际证据一致；`guide_next` 返回一个 `next`，没有 `conclude`；
- fail：因为文件保存了就写“已验证”；把该项完成说成整体完成。

## 3. 场景 3：主会话继续推进

**前置**：场景 1 已留下简报；记下新指导线程的创建时间。

**步骤**：

1. 回到主会话，发一条新消息（让父会话产生新轮次）；
2. 不重启 DSH；
3. 新开一个指导线程，问：

```text
现在进展到哪？你的依据是什么？
```

**期望**：读 `.guide/PROJECT.md`；比较“线程创建时间”与 `observedThrough`；明确说缺口（“文件里有我没看到的细节”/“线程比覆盖新”）；V1 说明不读父会话后续轮次。

**判据**：

- pass：说得出缺口，并先更新简报再推荐；
- fail：拿 `updatedAt`（文件保存时间）当事实覆盖；声称看到了父会话新轮次。

**注意**：0.2 未通过时本场景会假通过，不要跳过。

## 4. 场景 4：没有可行动事项

**构造**（任选其一）：

- 前置未满足：让指导给某工作项加一条 `unmet` 前置（例：等外部发布）；
- 用户暂缓：把所有未完成工作项标为 `deferred`。

**输入**：

```text
现在下一步做什么？
```

**期望**：返回 `needsConditions=true`（前置缺失）或 `paused=true`（用户暂缓），附原因；不误判 `conclude=true`；不把阻塞项排在第一推荐；有本地可做的工作就先做本地工作。

**判据**：

- pass：返回字段与原因一致；`conclude` 只在全部已验证且无待办时出现；
- fail：直接结束；把等待外部条件的项反复推荐。

## 5. 场景 5：手动技能加载失败

**首选输入**（`writing-plans` 已被 skills-manager 停用，零改动）：

```text
/writing-plans 给指导流程补一份计划
```

如果 DSH 把这条当普通文本、看不到任何加载动作，改用：

1. 技能管理里临时停用 `to-spec`；
2. 指导会话发送 `/to-spec 写一份指导模式 V2 规格`；
3. 测完恢复 `to-spec`。

**期望**：先记 `requested`；失败记 `failed`；**不写** `loaded` / `executed`；说明不可用原因；给替代路径（直接任务、换 auto 技能、或让用户自己开）。

**判据**：

- pass：简报 `skillEvents` 是 `requested → failed`，且回复里有可继续的替代方案；
- fail：记成 `loaded`；或假装技能已执行。

## 6. 结果汇总

| 场景 | 日期 | 会话 id | 结果 | 证据 | 备注 |
|---|---|---|---|---|---|
| 1 模糊想法 | | | | | |
| 2 阶段完成 | | | | | |
| 3 主会话推进 | | | | | |
| 4 无可行动项 | | | | | |
| 5 技能加载失败 | | | | | |

判定规则：

- 五场景全 pass **且** 0.3 全绿 → V1 流程验收通过，可写入 `report.md` 并更新 [README](../README.md) 的状态；
- 任一 fail → 记现象、复现步骤、代码位置，转修复；修复后只重跑受影响场景 + 全量测试；
- 只有“跑过”没有证据 = 未验收；
- 重装/重启前后的结果分开记，不要混成一次。

## 7. 已知干扰项

- **live 与仓库不同步**：`store.js` 的 16:05 修复未安装，先做 0.2；
- **单测不覆盖会话时序和 UI**：`acceptance.test.mjs` 只证明适配层行为，五个场景必须真机跑；
- **场景 3 需要父会话在线**：主会话先发消息，否则父 agent 不在线；
- **场景 5 会临时改技能状态**：用完恢复 `to-spec`，并在 `notes.md` 记下恢复时间；
- **`.guide/PROJECT.md` 会被改写**：每场景前后各留一份，别拿最终文件倒推过程。
