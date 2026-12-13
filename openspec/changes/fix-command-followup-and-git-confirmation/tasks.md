# Tasks

## 1. 诊断与对照材料

- [x] 1.1 整理 W4 问题说明（已合并到 `docs/WORK-LOG.md`）：现象、事件时间线、根因、修复设计、验收对照与附件说明
- [x] 1.2 创建 OpenSpec change `fix-command-followup-and-git-confirmation`，写 proposal、design、spec、tasks，并运行 `openspec validate fix-command-followup-and-git-confirmation --strict` 通过
- [x] 1.3 在 `.guide/PROJECT.md` 增加 W4、待决 U3 与决策 D10，并把 W4 绑定到本 change

## 2. 命令投递修复

- [x] 2.1 在 `guide-preset/commands.js` 解析 `plan/execute` 尾随任务，用 composer 标记让处理函数跳过 `agent.followup`，并返回同回合 `enter` 任务消息；错误/无任务/其它命令保持原行为
- [x] 2.2 `guide-preset/index.js` 向 `registerComposerCommand` 注入 `createUserMessage`；生产回退动态导入，失败时不吞掉命令结果
- [x] 2.3 更新 `guide-preset/test/command-feedback.test.mjs`：覆盖带任务成功、无任务、失败、其它命令，以及 `execute` 只调用一次、`followup` 不被调用；并验证会话事件中没有 next-turn 残留
- [x] 2.4 修复 `guide-preset/package.json` 的 `files` 漏发 `skill-access.js`，并加入 packaging 测试，避免安装后 preset 无法挂载
- [x] 2.5 在隔离/真实指导会话复现“命令 + 任务”一次，确认同一回合出现 `step/start` 与任务消息，且没有模型等待下一轮的卡住现象（live 会话 `已脱敏` 已验证；干净重装使用新快照）

## 3. git 写操作确认

- [x] 3.1 在 `guide-preset/cordis.patch.yml` 的 persona 与 `guide-preset/skill/SKILL.md` 加入 git 写操作规则：先展示 status/diff/文件清单/提交信息，等待用户下一条消息明确确认；默认不用 `git add -A`；`push` 单独确认
- [x] 3.2 更新 `docs/PERMISSIONS.md`、`docs/LIMITS.md`、`docs/REFERENCE.md` 说明 git 写操作确认规则、命令记录与工具调用的区别，以及 W4 诊断材料链接

## 4. 集成与验收

- [x] 4.1 运行 `node --test --test-isolation=none guide-preset/test/command-feedback.test.mjs`，全部通过
- [x] 4.2 运行完整 `npm test`、`npm run engine:check`、`npm run build:check`、`npm run repo:check`、`git diff --check`，全部通过
- [x] 4.3 由用户在指导会话授权 W4 的 plan/execute，运行 `guide_check` 记录测试并用 `guide_verify` 验收；不修改或重签 W3 的验证记录（W4 已 verified，C1–C4 passed，回执 `user:cmd-0871581e-3`）

## Workflow follow-up

- U3 已解决：保留 `10781c8`，W4 作为后续提交；W3 的验收快照不受 `.git`/`.guide` 影响。
- W4 完成后单独提交；如需硬门禁，另立任务评估 `/guide-mode confirm-git`。
- 归档本 change 需通过项目的 review 与 verify 门槛。
