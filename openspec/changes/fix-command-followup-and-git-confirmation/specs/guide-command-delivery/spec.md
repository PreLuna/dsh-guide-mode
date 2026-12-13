# Spec Delta

## Purpose

定义指导会话中 `/guide-mode` 命令附带任务的投递方式，确保任务在同一模型回合执行、不会被旧任务抢占，并规定 git 写操作必须先预览、再等待用户明确确认。

## ADDED Requirements

### Requirement: Composer command task delivered in the same turn
当用户在指导输入框发送单行 `/guide-mode plan|execute <工作项> <任务>` 且命令成功时，系统 SHALL 在同一模型回合把任务正文作为真实用户消息投递。它 MUST NOT 把该任务留到 next-turn 队列；命令失败时 MUST 只显示错误、不启动模型。

#### Scenario: Plan or execute with a task enters the model immediately
- **WHEN** 用户发送 `/guide-mode execute W3 提交当前工作区改动` 且命令授权成功
- **THEN** 同一回合的模型输入是“提交当前工作区改动”，运行态已显示 `execute` 与工作项 W3，命令不再排队

#### Scenario: No task keeps the command-only behavior
- **WHEN** 用户只发送 `/guide-mode execute W3`
- **THEN** 命令只切换权限并返回反馈，不启动模型回合

#### Scenario: A failed command does not enter the model
- **WHEN** 命令因工作项不存在、标准变化或宿主拒绝而失败
- **THEN** 只返回命令错误，不投递任务、不启动模型

#### Scenario: Other commands are unchanged
- **WHEN** 用户发送 `setup`、`add`、`undo`、`resume`、`pause` 或 `accept`
- **THEN** 命令按原有路径处理，不因本次修复改变语义

### Requirement: No stale command task preempts a new message
命令成功后 MUST NOT 留下同一任务的待消费队列项。用户下一条消息 SHALL 成为下一个模型回合的实际输入；旧任务 MUST NOT 先于用户的新指令被消费。

#### Scenario: A newer message wins over a previously queued task
- **WHEN** 用户在授权命令之后又发送“先展示 diff 和文件清单，确认后再提交”
- **THEN** 下一个模型回合看到的是这条新指令，而不是更早的命令附带任务

#### Scenario: No next-turn residue after a successful command
- **WHEN** 命令被执行并进入模型
- **THEN** 会话事件中没有该任务的 next-turn 待消费项，只有本次用户消息与模型步骤

### Requirement: Git write operations require preview and confirmation
指导会话 SHALL 在任何 `git add`、`git commit`、`git push`、`git reset`、`git rebase`、`git tag`、`git merge` 或 `git cherry-pick` 之前展示 `git status`、`git diff --stat`、拟提交文件清单和提交信息，并等待用户在下一条消息中明确确认。它 MUST NOT 在同一回合“先看后提交”；默认 MUST NOT 使用 `git add -A`；`push` MUST 单独确认。

#### Scenario: Preview then wait
- **WHEN** 用户要求提交当前工作区改动
- **THEN** 模型先展示 `git status`、`git diff --stat`、文件清单和提交信息，然后停止并等待用户确认

#### Scenario: Execute grant alone is not confirmation
- **WHEN** 仅有 `execute` 授权和一个旧的“提交”任务
- **THEN** 模型不得据此直接执行 `git add`/`git commit`；必须有用户对本次范围和提交信息的明确确认

#### Scenario: Push is separate
- **WHEN** 用户只确认提交、没有确认推送
- **THEN** 只执行本地提交，不执行 `git push`

### Requirement: Command records and tool calls stay distinguishable
文档 SHALL 说明“指导指令记录”只显示 `/guide-mode` 宿主命令，git 与其它工具调用显示在会话转录及 Git 记录中。W4 的诊断材料 SHALL 提供事件序号与 `git log` 对照，避免把“面板没有”误判为“没有执行”。

#### Scenario: A git commit is visible where it actually happened
- **WHEN** 模型通过 `pwsh` 执行 `git commit`
- **THEN** 该动作出现在会话工具调用与 `git log`/`reflog` 中，而不是 `/guide-mode` 命令记录里

### Requirement: No new authorization surface
本变更 MUST NOT 新增宿主协议字段、模型可填的授权参数或新的 grant 来源。命令仍由宿主执行；任务消息本身不产生授权，`execute` 权限仍只来自用户 `/guide-mode` 命令。

#### Scenario: Task text does not grant authority
- **WHEN** 命令附带任务或模型收到任务正文
- **THEN** 运行态 grant 仍只由命令处理函数写入，任务文本不能提升模式或权限

#### Scenario: W3 record remains untouched
- **WHEN** W4 修改代码并重新测试
- **THEN** W3 的已验收记录不重新签发、不伪造回执；W4 单独验收
