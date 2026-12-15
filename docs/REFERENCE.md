# 指导工具与配置参考

在指导对话里，可以直接说“请核对 W1 的验收结果，哪些要求还缺证据”。本文里的 `guide_verify` 等名称和 JSON 是指导调用工具时使用的，便于核对它做了什么。想自己发命令，请看[命令手册](COMMANDS.md)。想决定给多少权限，请看[权限与边界](PERMISSIONS.md)。

| 想弄清的事 | 查阅内容 |
|---|---|
| 刚保存的项目为什么仍提示过期 | [项目简报](#项目简报) · [读取与建议](#读取与建议) |
| 一条要求怎样绑定测试 | [验收条目](#验收条目) · [修改项目记录](#修改项目记录) |
| 测试成功后还差哪一步 | [检查与验收](#检查与验收) · [证据何时失效](#证据何时失效) |
| 当前目录里有哪些变化 | [项目与仓库诊断](#项目与仓库诊断) |
| 怎样提问、切换委托、交接任务 | [会话控制](#会话控制) · [技能与交接](#技能与交接) |
| 变更为何还不能归档 | [OpenSpec 变更](#openspec-变更) |
| 怎样查默认值或处理异常 | [配置](#配置) · [状态字典](#状态字典) · [常见错误](#常见错误) |

## 项目简报

项目根目录下的 `.guide/PROJECT.md` 有两部分。正文供人阅读，插件以 `<!-- guide-state … -->` 中的结构化记录为准。只改正文，下次保存时可能被覆盖。日常修改用面板、用户命令或 `guide_update`。会话授权和原始检查回执另存，单独复制简报只能带走项目记录。

### 项目字段

| 字段 | 含义 |
|---|---|
| `schema`、`version` | 文件格式为 `2`。项目版本从 `1` 起，写入时递增。两者用途不同 |
| `updatedAt`、`updatedBy` | 最近一次保存的时间和写入者 |
| `project` | `name` 项目名、`goal` 目标、`nonGoals[]` 明确不做的事、`constraints[]` 限制 |
| `currentFocus`、`workItems[]` | 当前关注的工作项编号或 `null`，以及全部工作项。焦点不授予权限 |
| `next` | 保存时为 `null`。下一步根据当前条件临时计算 |
| `decisions[]` | 问题 `question`、选择 `choice`、理由 `rationale`，以及决定人 `decidedBy`，可为 `user`、`ai`、`shared` |
| `unknowns[]` | 问题 `question`、影响 `affects`、关联范围 `relevance`（`current` 或 `future`），状态为 `open`、`resolved` 或 `deferred` |
| `skillEvents[]` | 技能的推荐、准备、请求、加载、执行、验证或失败记录。加载成功只表示拿到了方法 |
| `conflicts[]` | 并发修改中需要核实的分歧。继续前核对仍为 `open` 的条目 |
| `basis` | 这份记录依据哪个会话、哪些消息和文件，以及依据是否还有效 |

**刚保存的简报也可能缺少最新事实。** `updatedAt` 记录保存时间，`basis.observedThrough` 记录实际核对到的时间 `at`、会话 `sessionId`、回合位置 `turnEndSeq` 和来源 `sources[]`。`evidenceCheckedAt` 是上次核查证据的时间。保存其他字段不会自动更新这些依据。

`basis` 还记录 `writerKind`（`guide`、`main` 或 `manual`）、`threadId`、`threadCreatedAt`、`inheritedEventCount`。读回时看 `freshness.stale` 和 `staleReason`，再看 `coverage`。`current` 表示覆盖到当前进度，`state-behind-thread` 表示会话已有后续内容，`thread-behind-state` 表示简报比这段会话更新，`unknown` 表示无法判断。先核对遗漏的消息和文件，再决定是否保存观察记录。

### 工作项

| 字段 | 读法 |
|---|---|
| `id`、`title`、`why`、`outcome` | 编号、标题、动机和预期结果 |
| `goalRelevance` | `current` 当前目标，`future` 以后再做，`out-of-scope` 范围外 |
| `preconditions[]` | 每个前置条件有说明 `text` 和状态 `status`。`met` 已满足，`unmet` 未满足，`unknown` 待核实 |
| `status`、`note` | `todo` 待办，`doing` 进行中，`done` 已完成待验证，`verified` 已验证，`blocked` 受阻，`deferred` 暂缓。`note` 补充说明 |
| `completionCriteria`、`acceptanceCriteria[]` | 前者用一句话说明怎样算完成，后者列出逐条可以核实的要求 |
| `changeRefs[]` | 绑定的 OpenSpec 变更名。变更内部的任务保存在对应变更目录 |
| `evidence[]` | 证据索引。`ref`、`sessionId` 用于追溯，`criterionIds` 指向覆盖的条目，文件证据可带 `hash` |
| `verification.status` | `none` 未验，`pending` 待验，`passed` 通过，`failed` 失败，`stale` 依据过期，`needs-review` 需要复核 |
| `scopeRevision`、`evidenceEpoch` | 工作定义修订次数和证据代次。用于识别旧范围、旧结果 |

### 验收条目

例如，W1 要求读书记录按日期排序。机器能测顺序，读者还需要亲眼核对排版。下面是交给 `guide_update` 的一次完整请求。示例假定测试文件已存在，工作项此前没有其他需要保留的条目。

```json
{
  "action": "document_work_item",
  "payload": {
    "id": "W1",
    "why": "读者打开列表后能先看到最近的心得",
    "completionCriteria": "记录按日期从新到旧，书名和日期都能看清",
    "acceptanceCriteria": [
      {
        "id": "C1",
        "method": "test",
        "text": "新记录排在旧记录前面",
        "check": {"kind": "node-test", "path": "test/notes.test.mjs"}
      },
      {"id": "C2", "method": "review", "text": "逐行核对书名和日期未被遮挡"}
    ]
  }
}
```

`id` 在同一项内必须唯一，以英文字母开头，后续可含英文字母、数字、下划线和连字符。`text` 不能为空。`required` 默认为 `true`，设成 `false` 表示选做。要通过验收，至少要有一条必需要求。

| `method` | 怎样取得有效证据 |
|---|---|
| `test` | 必须带 `check`，运行绑定的 `node-test` 或 `npm-test` |
| `user` | 用户亲自试用后确认，无 `check` |
| `review` | 用户逐条审查后确认，无 `check` |

`node-test` 的 `path` 为工作区内的相对路径，文件名以 `.test` 或 `.spec` 加 `.js`、`.mjs`、`.cjs` 结尾。若项目用 npm，可以改为 `{"kind":"npm-test","script":"test:notes"}`。`script` 默认 `test`，也接受 `test:` 加一段英文字母、数字、下划线或连字符。`file` 只能用于文件检查，不能填入 `method` 或代替测试。

### 版本与迁移

写入时可带整数 `expectedVersion`。若已落后，重读简报，再把本次意图应用到最新版本。写入过程中遇到并发变更时，存储层会尝试根据原版、当前版和拟写入版合并。看到合并提示，先核查冲突和实际保存的内容。

格式 `1` 的项目可以预读。建议在项目副本里由本人发 `/guide-mode migrate`。迁移写入前会保留 `.guide/migrations/schema-1-v<版本>-<摘要>.md` 原文，补齐条目、变更和代次字段，移除旧授权，并给旧验收结论加上 `legacy` 标记。要按新标准验收，仍需取得可核对的回执。

## 读取与建议

- **`guide_brief`** 用 `action: "read"` 重读简报。`view` 默认 `full`，选 `overview` 只看当前工作、建议、待决定问题和依据。`refresh` 与 `read` 行为相同。读取会留下会话记录，更新本次的 `readReport` 和 `freshness`，不会改写项目、运行测试或延长已保存的观察范围。`missing` 表示没有简报，`migrationRequired` 提醒升级格式。
- **`guide_next`** 可不传参数。它会给出当前建议 `next` 和最多两个备选 `alternatives`，区分等待、跳过和以后再做的事项。可传 `{"avoid":["W2"]}`。若首选正好是 W2，会返回 `avoided` 和备选，不修改焦点。

收到 `needs-refresh`，先核对过期依据。收到 `needs-coverage`，说明建议尚未覆盖最新会话。开始或继续某项时，若缺完成标准或必需条目，`planFirst.reasons` 会列出原因。`guidance` 给出轻量、开发或规范路线的理由、行动、替代方案与核验建议。路线不会改变权限。总览和交接中的 `projectReview` 标出可能重复的工作、范围疑点和需要复查的证据。关键词匹配仅供复核。

## 修改项目记录

**`guide_update`** 至少需要规划权限。传入 `action` 和对应的 `payload`，可在同级加 `expectedVersion`。下表中方括号表示可选字段。列表按整份提交，修改前读出需要保留的条目。

| `action` | `payload` 字段 | 用途 |
|---|---|---|
| `document_work_item` | `id, why, completionCriteria, acceptanceCriteria, [outcome]` | 一次写全理由、完成标准和非空条目，减少多次改标准造成的授权失效 |
| `revise_work_item` | `id, [title, why, completionCriteria, acceptanceCriteria, outcome, goalRelevance, preconditions]` | 修改指定工作项的定义 |
| `add_work_item` | `parentWorkItemId, title, why, [completionCriteria, acceptanceCriteria, outcome, goalRelevance, preconditions]` | 在普通授权项下拆分工作。父项必须是当前授权项且未绑定 OpenSpec，委托不可用。独立事项由本人用面板或 `add` 新建 |
| `set_status` | `id, status, [note]` | 更新进度。`done` 要有有效证据，`verified` 只能由验收产生 |
| `set_focus` | `id` | 设置关注项，传 `null` 清除 |
| `set_project` | `[name, goal, nonGoals, constraints]` | 修改项目定义，可能影响所有工作项。后两项为字符串数组 |
| `add_decision` | `question, choice, rationale, decidedBy` | 保存取舍及原因 |
| `add_unknown` | `question, affects, [relevance]` | 记录未决问题和影响 |
| `resolve_unknown` | `id, resolution` | 用未决问题的编号写入答案 |
| `record_observation` | `sources` | 用非空字符串数组列出实际核对过的来源，更新观察范围 |

修改工作定义后，先读回该项，再查当前权限。工作项从“已完成”或“已验证”退回“进行中”，通常是因为原标准已经改变。

## 检查与验收

沿用 W1 的例子。标准保存后，用户核对范围，委托验证或授权执行。先请指导用 **`guide_check`** 运行 C1，参数如下。

```json
{"workItemId":"W1","kind":"node-test","path":"test/notes.test.mjs"}
```

检查结果为 `checked`，回执 `outcome` 为 `passed` 时，说明这次测试取得了通过证据。此时 C2 仍待核对。用户检查最新列表，确认书名和日期都能看清后，单独发 `/guide-mode accept W1 C2`。再让指导用 **`guide_verify`** 汇总。

```json
{"workItemId":"W1","note":"检查排序和列表排版"}
```

### 检查结果怎么看

`guide_check` 必填 `workItemId` 和 `kind`。

| `kind` | 其他参数 | 限制与影响 |
|---|---|---|
| `node-test` | `path` | 用 Node 的 `--test` 执行指定文件。必须与条目绑定的路径相符 |
| `npm-test` | `[script]` | 用包管理器运行对应脚本。要求条目与脚本名匹配，`package.json` 中有实际脚本 |
| `file` | `path` | 读取工作区文件，保留摘要，最多显示前 12,000 个字符。上限 2 MiB，拒绝敏感路径。读取成功只证明读到了该版本的文件 |

同一指导会话一次只能运行一个测试。两种测试至少要有验证权限，执行后会尝试记录会话回执和项目证据。看 `outcome`，`failed` 是完整失败，`timed-out`、`cancelled`、`execution-error`、`incomplete` 都未取得完整结论。后几种会暂停，应先核对日志、时限和执行环境。

文件检查在讨论模式也能用。成功时记录会话回执。只有处于非讨论模式、持有匹配该项的有效**普通授权**，才会把这次文件检查加到项目索引。仅持委托时不要期待简报出现对应记录。

### 验收结果怎么看

`guide_verify` 至少需要规划权限。`workItemId` 必填，可带 `note`、`receiptIds` 和 `change`。省略 `receiptIds` 时，会查项目索引和当前会话里这项工作的测试及确认回执。显式传入编号数组时，只用所选回执判断。只绑定一项变更时会自动带入其名称，多项时应指定本次 `change`。不能传 `result` 指定结论。

1. 看 `status`。`needs-criteria` 要先定义必需条目，`needs-evidence` 表示还有必需项没通过。`rejected` 时查 `message`。只有 `passed` 表示本次汇总通过。
2. 看 `criteria`。逐项区分 `passed`、`failed`、`incomplete` 和 `missing`。`missing` 表示本次没有可用证据。先查 `evidenceScope` 的范围和 `unavailable` 的原因，避免误判为从未运行。`criterionEvidence` 中范围外的补充记录最多查最近 32 条，不计入结论。
3. 看 `effects` 和 `currentState`。检查和验收都可能写入。`projectWrite`、`runtimeWrite` 分别说明项目和会话是否已记录。`recorded` 表示已记录，`not-attempted` 或 `not-recorded` 表示未尝试或未记录，`unconfirmed` 要重新读取核实。通过时项目会写入验收状态，会话还会留下验收回执。

### 面板如何复用人工确认

`accept` 携带的 `--version` 用于核对简报版本。`--verify` 请求在当前权限内汇总全部必需证据，权限不足时可能仅登记人工结果。`--reuse` 要求复用原确认，不能凭简报中的索引补签。面板只为已有记录的人工或审查条目提供复用操作。收到原确认失效的提示后，用户重新检查再提交新的确认。具体示例见[面板命令](COMMANDS.md#面板代发的命令)。

### 证据何时失效

简报可以索引 `file`、`command`、`session`、`user`、`url` 和 `confirmation` 等证据。自动测试只认绑定的测试回执，人工与审查条目只认用户确认。其他会话的回执也要能在同一工作区追溯到原记录。旧对话截图、手工补的文字和索引本身不能代替回执。

- 工作定义变更会影响任务摘要和 `scopeRevision`。失败或不完整的检查可能推进 `evidenceEpoch`，使同一项先前的通过记录失效。重新授权后还要核对所有必需条目。
- 检查或验收时工作区内容变化，可能使当次结果不可用。已验收后再改文件，重读时可能看到工作项显示为 `done`，验收为 `stale` 或 `needs-review`。重读不会自动改写简报。
- 插件比较整个工作区的内容摘要，新增一篇文档也可能触发复核。Git 根目录优先计入已跟踪文件和未被忽略的未跟踪文件，无法使用 Git 清单时遍历目录。排除 `.git`、`.guide`、`node_modules`、`openspec`、`_bmad-output`、`dist`、`build`、`coverage`、`.venv`、`__pycache__`。摘要限制为 4,000 个文件、合计 64 MiB，不接受链接。OpenSpec 变更目录另行计算摘要。

## 项目与仓库诊断

想知道项目用什么技术，先用 **`guide_probe`**。它只接受固定的读取方式，不执行项目脚本，不签发验收回执。

| 参数 | 结果 |
|---|---|
| `{"kind":"project"}` | 检查 Node、Python、Maven、Gradle、Go、Cargo 等项目标识。读取不超过 256 KiB 的 `package.json`，最多列出 20 个脚本。显示的 Node 版本来自宿主 |
| `{"kind":"changes"}` | 默认 `view: "summary"`，查 Git 工作区状态，不带 `path` 或 `stage` |
| `{"kind":"changes","view":"diff","path":"src/notes.js","stage":"index"}` | 查一个文件的暂存差异。省略 `stage` 时查 `worktree`，即尚未暂存的差异 |

`changes` 要求当前工作区就是仓库根目录，并能使用工作区外的 Git 2.49 或更新版本。`partial`、`unavailable` 或 `not-git-root` 都不能证明工作区没有变化。

要翻提交历史，用 **`guide_repo`**。`action` 可以是 `status`（分支及简要状态）、`diff`（`staged: true` 查暂存区）、`log`（`limit` 默认 20，限制在 1 到 50）或 `show`（`ref` 默认 `HEAD`，显示单行提交说明和变更统计）。后三种可以带工作区内相对路径 `path`。输出超过 12,000 个字符会截断，看到 `truncated` 可按文件缩小范围。

## 会话控制

| 工具 | 调用方式 | 能改变什么 |
|---|---|---|
| **`guide_control`** | `action` 为 `status` 或 `pause` | 前者查当前模式、授权、委托、暂停和失败次数等。后者收权并暂停，工具不能自行恢复执行 |
| **`guide_ask`** | `question` 和 `options`，默认 `kind: "decision"` | 普通问题用于收集选择。已有执行权限时，可用 `kind: "checkpoint"` 请求本轮确认，默认选项为「继续」和「先讨论」 |
| **`guide_propose`** | `action` 为 `discuss`、`plan` 或 `execute`，带 `workItemId`、`reason`，可附 `task` | 生成一条供用户确认发送的推荐命令。仅展示卡片不会授权 |
| **`guide_mode`** | `to` 为 `discuss` 或原委托的 `plan`、`verify`、`execute` 之一 | 在有效委托内切换模式，不能扩大范围或改变工作项 |

`guide_ask` 一次只问一个问题，问题最多 2,000 个字符。普通提问提供 2 至 5 个选项，每项有唯一 `id` 和非空 `label`，可加 `description`。`allowCustom` 默认为 `true`，`customLabel` 可指定自填选项名称。

委托执行时必须提供 1 至 12 个 `actions`，例如 `[{"tool":"edit","path":"说明.md"},{"tool":"pwsh","command":"npm test"}]`。面板按清单生成卡片并固定选项。遇到 `GUIDE_CHECKPOINT_ACTIONS` 请补全清单，遇到 `GUIDE_CHECKPOINT_SCOPE` 请核对新动作后重新申请确认。普通执行不传清单。

普通执行的检查点可省略 `options`。自定义选项时，行为由选项编号决定。只有 `continue` 能确认本回合，`discuss` 回到讨论并保留原委托，`stop` 会暂停。面板另有「暂停并说明」按钮。自填文字、超时或面板不可用都不能代替确认。详见[执行前的检查点](PERMISSIONS.md#执行前的检查点)。

## 技能与交接

**`guide_prepare`** 必填 `action` 和 `workItemId`。要换对话时，传 `{"action":"handoff","workItemId":"W1"}` 即可生成接续消息，可另带 `context`。它不创建文件、不加载技能，也不转移授权。

| 其他动作 | 如何使用 |
|---|---|
| `prepare` | 省略 `skillName` 可查最多三个候选。指定技能后可传任务背景 `context`、副作用标记 `sideEffect` 和适合度 `fit`（`recommended`、`possible`、`poor`、`unknown`） |
| `load` | 指定 `skillName`。插件复核来源、提供方、用户调用记录和授权。若要写入技能事件，还需相应权限 |
| `context` | 至少要有规划权限，使用 BMAD 上下文脚本。`resource` 选 `config` 读配置，选 `workflow` 时还要提供支持的 `skillName`，选 `memory` 会追加记忆 |

追加记忆需提供 `_bmad-output/` 内的目录 `path`、正文 `text` 和 `entryType`（`decision`、`change`、`override`、`assumption` 或 `event`）。相关脚本需要 `uv`。若状态为 `user-start-required`、`consent-required`、`review-required` 或 `authorization-required`，分别先由用户启动、确认同意、核对技能来源或补足授权。准备和加载都不证明工作项已完成。

## OpenSpec 变更

**`guide_openspec`** 调用 OpenSpec 2.2.0。除 `doctor` 和 `init` 外都要传 `change`，如 `notes-order`。名称以小写英文字母开头，后续可含小写英文字母和数字，单词间用一个连字符连接。`init`、`create`、`archive` 会写入，需要匹配工作项的 `workItemId` 和至少规划权限。

| `action` | 用途 |
|---|---|
| `doctor` | 查看 CLI 版本 |
| `init` | 在项目中初始化，工具目标为 `dsh` |
| `create` | 创建变更并绑定工作项，可传简短的 `description` |
| `status` | 查看该变更的进展 |
| `instructions` | 指定 `artifact` 读取下一步要求，可选 `proposal`、`specs`、`design`、`tasks`、`apply`，默认 `apply` |
| `validate` | 对变更运行严格校验 |
| `archive` | 先核验当前变更、验收回执和任务进度，再严格校验，通过后直接归档 |

归档前，先确认任务进度为 `all_done`。在最终内容上执行 `guide_verify`，确认验收回执指向同一项变更，随后再归档。归档会重新核对任务定义、证据代次、工作区及变更目录的摘要。仅勾完任务仍缺验收。若创建后出现 `GUIDE_OPENSPEC_OUTPUT`，先检查目录和 `changeRefs` 两处，再决定是否重试。

## 配置

下列设置分别属于 DSH 的指导预设、面板、准入组件和管理器。不要放进项目简报。修改配置后重新加载相应组件，变更准入名额时彻底退出并重启 DSH。

### 指导预设

在 `guide-engine` 的配置中使用以下字段。时间单位均为毫秒。

| 字段 | 默认值 | 取值与影响 |
|---|---|---|
| `statePath` | `.guide/PROJECT.md` | 预设读取和写入的简报位置。面板固定读取默认路径，建议保留默认值 |
| `maxStateBlockChars` | `4000` | 注入模型上下文的状态块字符预算。面板读取整个简报另有 2 MiB 上限 |
| `failureThreshold` | `3` | 当前会话同一工作项的完整测试失败次数上限 |
| `testTimeoutMs` | `300000` | 整数 60000 到 1800000。宿主可能施加更短时限 |
| `askTimeoutMs` | `600000` | 整数 30000 到 1800000。提问卡等待回答的时限 |
| `networkRead` | `auto` | `off` 关闭指导受控的网页搜索和抓取。不限制所有外部进程的网络访问 |

字符预算和失败次数使用正整数，不合要求时回到默认值。两个超时参数不能设成 0，超出范围或网络选项不合法会报 `GUIDE_CONFIG`。

### 面板与准入

- 面板用 `agentPreset: "guide"` 创建指导会话。默认 `model.hideGuidance: true`、`model.blockControl: true`，限制主会话模型查看指导及其后代、控制指导。归档由用户手动触发。
- 准入按每个父会话的根池计数。`maxGuides` 默认 4，`reserve` 默认 2。能读取宿主 `subagents.config.maxActiveSubagents` 时，还要给普通工作留出保留名额。读不到该容量时，只按指导名额上限判断。

### 管理器

管理器默认使用当前 DSH 配置目录下的 `.guide-manager/`。`catalogPath`、`upgradeCatalogPath`、`managerCatalogPath` 默认分别指向其中的 `release-catalog.json`、`upgrade-catalog.json` 和 `manager-catalog.json`，用于本地安装、升级和管理器自身维护。`checkArtifacts: false` 可关闭宿主工件核查。未提供核查清单时，不能把没有报错误读为工件已经通过校验。

查发布来源时，先看直接配置的 `source` 对象，再看 `sourcePath` 指向的文件。未指定文件时，管理器先找 `.guide-manager/source.json`，没有才用包内来源。包内默认使用公开仓库 `PreLuna/dsh-guide-mode` 的 `stable` 渠道，无需令牌。私有源通过 `tokenEnv` 指定的本机环境变量读取令牌，默认变量名为 `DSH_GUIDE_GITHUB_TOKEN`。

`DSH_HOME` 影响 DSH 主目录。项目简报、会话快照和插件安装资料各有自己的位置。迁移安装源、查备份或清理前，请看[安装与维护](OPERATIONS.md)。

### 状态字典

管理页上类似的文字可能描述不同对象。比如 `ready` 指组件已就绪，`awaiting-restart` 指一次安装尚待重启，工作项是否已验收仍要查简报。

| 对象 | 常见值与读法 |
|---|---|
| 组件 | `ready` 就绪，`ready-unverified` 就绪但未核实，`degraded` 部分功能可用，`unsupported` 不支持，`failed` 失败，`incompatible` 不兼容，`disabled` 停用，`missing` 未安装，`unknown` 未知 |
| 安装结果 | `awaiting-restart` 等重启，`verified-running` 重启核对通过，`restart-health-check-failed` 重启核对失败，`interrupted` 中断，`superseded` 已被新任务取代 |
| 安装事务 | `installing` 安装中，`installed-awaiting-restart` 安装后等重启，`failed-restored` 失败后已恢复，`recovery-required` 需外部恢复 |
| 模型可见性 | `pending` 初始化，`idle` 暂无目标工具，`active` 已生效，`partial` 部分生效，`off` 已关闭，`unsupported` 宿主不支持 |
| 目标服务 | `starting` 等待服务，`ready` 就绪，`filtered` 已筛选，`native` 使用原生行为，`absent` 服务未加载 |
| 组件依赖关系 | `inactive` 未启用，`conflict` 冲突，`ready` 就绪，`native` 原生，`blocked` 受阻，`unknown` 未知，`optional-absent` 缺可选组件，`degraded` 功能受限 |
| 数据来源 | `plugin-manager` 宿主管理器，`profile-fallback` 回退到配置目录读取，`unavailable` 不可用，`error` 读取出错 |

## 常见错误

先记录出错的工作项编号、动作和完整错误码。涉及写入时先重读结果，避免重复新增、覆盖或归档。安装、重启和面板故障请查[故障排查](TROUBLESHOOTING.md)。

| 错误码 | 下一步 |
|---|---|
| `GUIDE_ITEM_JSON`、`GUIDE_ITEM_PAYLOAD` | 对照[单行命令示例](COMMANDS.md)，检查双引号、花括号和 `item` 对象 |
| `GUIDE_ITEM_PROPOSAL`、`GUIDE_STALE_STATE` | 保留草稿，重读最新版本，在原对话重新预览 |
| `GUIDE_STATE_MISSING` | 核对工作目录和配置。全新项目由本人建档 |
| `GUIDE_STATE_INVALID`、`GUIDE_STATE_INVALID_JSON`、`GUIDE_STATE_MISSING_BLOCK`、`GUIDE_STATE_UNTERMINATED_BLOCK` | 先保留原件，再从 Git 或备份找完整有效的项目文件 |
| `GUIDE_STATE_TOO_LARGE`、`GUIDE_STATE_UNREADABLE` | 核对面板默认路径、2 MiB 上限和读权限 |
| `GUIDE_SCHEMA_UNSUPPORTED`、`GUIDE_MIGRATION_BACKUP` | 核对格式和已有迁移备份，保留原文，不覆盖冲突备份 |
| `GUIDE_AUTH_REQUIRED`、`GUIDE_TASK_SCOPE`、`GUIDE_SCOPE` | 核对会话、工作项和模式，按任务重新授权 |
| `GUIDE_MODE_UPGRADE`、`GUIDE_DELEGATION_REQUIRED`、`GUIDE_DELEGATION_EXPIRED` | 核对原委托是否存在、范围和定义是否仍有效。改变权限由用户操作 |
| `GUIDE_PRECONDITION`、`GUIDE_DELEGATION_INELIGIBLE` | 查范围、阻塞、暂缓、已验证状态和前置条件，先处理原因 |
| `GUIDE_ASK_INVALID`、`GUIDE_ASK_STALE` | 用最新卡片，核对选项数量和编号 |
| `GUIDE_CHECKPOINT_REQUIRED`、`GUIDE_CHECKPOINT_FAILED` | 获取当前回合有效的继续确认。写入失败时重新提问 |
| `GUIDE_REVOKE_FAILED` | 撤权可能没有保存。立即暂停并核对权限，确认前不要继续 |
| `GUIDE_CONTRACT_CHANGED`、`GUIDE_PAYLOAD_INVALID` | 删去不支持的字段，按动作核对 `payload`。验收不传 `result` |
| `GUIDE_TASK_SOURCE` | 在已绑定的 OpenSpec 变更里维护任务，避免另建重复子项 |
| `GUIDE_CRITERIA_REQUIRED`、`GUIDE_CHECK_UNBOUND` | 补必需条目，确认测试路径或脚本名与绑定一致 |
| `GUIDE_VERIFY_REQUIRED`、`GUIDE_EVIDENCE_REQUIRED`、`GUIDE_EVIDENCE_STALE` | 读最新标准，重新取得缺失或失效的回执，再用 `guide_verify` 汇总 |
| `GUIDE_CHECK_RUNNING`、`GUIDE_CHECK_CLEANUP` | 仍在运行就等它结束。无法确认清理时先检查残留进程，再重启宿主，用新会话继续 |
| `GUIDE_RETRY_LIMIT` | 核对失败原因，再由用户重新给普通规划或执行授权 |
| `GUIDE_SNAPSHOT_LIMIT` | 验收摘要超出容量，核对工作区根目录、文件数和总大小 |
| `GUIDE_SNAPSHOT_TOO_LARGE`、`GUIDE_SNAPSHOT_LINK`、`GUIDE_SNAPSHOT_PROTECTED` | 直接写入前无法保存快照。检查原文件 512 KiB 上限、链接或受保护路径 |
| `GUIDE_SNAPSHOT_NOT_FOUND`、`GUIDE_SNAPSHOT_AMBIGUOUS`、`GUIDE_SNAPSHOT_CORRUPT` | 在原对话重新预览，使用完整编号。快照损坏时改查其他备份 |
| `GUIDE_SENSITIVE_FILE`、`GUIDE_NETWORK_DISABLED` | 在工具外核对敏感信息或提供脱敏副本。网络读取由用户配置 |
| `GUIDE_SKILL_USE_PREPARE`、`GUIDE_SKILL_READ_BLOCKED` | 改用 `guide_prepare` 核对技能，或缩小文件搜索范围 |
| `GUIDE_PROBE_GIT`、`GUIDE_PROBE_PATH` | 核对 Git 版本、根目录和单文件相对路径 |
| `GUIDE_ARCHIVE_UNVERIFIED`、`GUIDE_ARCHIVE_INCOMPLETE`、`GUIDE_ARCHIVE_INVALID` | 分别核对验收回执、未完成任务、严格校验结果 |
| `GUIDE_CONFIG` | 按[配置](#配置)核对超时值、单位和网络选项，重新加载组件 |

[命令手册](COMMANDS.md) · [权限与边界](PERMISSIONS.md) · [文档首页](README.md)
