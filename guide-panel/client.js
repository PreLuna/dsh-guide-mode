window.__ModuleLoader__.load({
  id: '@local/dsh-guide-panel',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'guidePanel'

    const LABEL_PREFIX = '指导: '
    const STORE_KEY = 'dsh-guide-panel.threads.v1'
    // The panel is its OWN tab type. `guide` is the right sidebar's built-in
    // start page (the card grid that opens files, terminal, browser, ...);
    // registering a type with that kind shadows it — every pane's default page
    // becomes this panel and the start page's other entries disappear. The id
    // is also the body-seat key, so it must stay stable and plugin-specific.
    const PANEL_TAB_ID = 'guide-panel'
    const PANEL_KIND = 'guide-panel'
    const EMPTY_LIST = { byId: {}, projectionsBySession: {} }
    const EMPTY_IDS = []
    const EMPTY_ENTRIES = []


    const zh = {
      title: '指导',
      legacyLayout: '检测到旧版指导页签，可清理后继续使用新版面板。',
      cleanLegacy: '清理旧指导页签',
      legacyCleanFailed: '部分旧页签暂时无法关闭，请稍后重试。',
      compatibilityUnavailable: '指导面板暂不可用，请重启宿主或恢复支持的版本。',
      description: '在侧栏开一个继承当前上下文的指导对话，判断下一步该用什么技能',
      weekGoal:'列出周一到周日每天的学习任务、预计时长和可勾选的完成标记。',
      weekCheck:'我能找到七天的任务和时长，试做周一第一步并勾选完成。',
      reuse:'汇总已有确认', again:'重新确认', verifyHere:'授权验证', revoke:'收回授权', renew:'重新委托', loadingBrief:'正在读取简报。若长时间没有结果，请点刷新。', confirmed:'已核实', verifyInfo:'授权验证只用于核对工作项和记录结果，不授权任意写文件。',
      intro: '写下目标，先看草案，再决定要不要让指导动手。输入框的权限是客户端上限，指导对话默认只读，每条对话单独授权。',
      goalNative: 'goal 兼容层当前使用原等待行为，运行中的指导仍可能推迟 goal 续轮。',
      goalAbsent: 'goal 兼容层尚未启用，运行中的指导可能推迟 goal 续轮。',
      shieldPartial: '结算防护只部分生效：部分父会话的方法无法包装，指导结算可能仍进入主对话。',
      shieldOff: '结算防护已关闭：指导冷恢复后的结算会进入主对话。',
      modelUnsupported: '模型目录过滤未生效：当前宿主未通过工具定义/来源核验，list_agents 仍可能返回指导。',
      modelPartial: '模型目录过滤只部分生效：部分工具定义未识别，相关调用仍可能返回或控制指导。',
      modelPending: '模型目录过滤正在初始化。',
      modelOff: '模型目录过滤已关闭：list_agents 仍可能返回指导。',
      sidebarNative: '任务页兼容层未生效；仍可使用本指导面板打开对话。',
      questionLabel: '想问指导什么',
      placeholder: '例：用 guide 判断一下，我现在该先做哪一步？',
      start: '在侧栏开始指导对话',
      starting: '正在继承上下文…',
      threads: '本会话的指导对话',
      empty: '还没有指导对话。写下问题，点上面的按钮开始。',
      open: '打开',
      reopen: '重新打开',
      archive: '归档',
      archiving: '归档中…',
      unarchiving: '恢复中…',
      unarchive: '取消归档',
      sleepTag: '休眠中',
      runningTag: '生成中',
      copyId: '复制 ID',
      copied: '已复制',
      archivedDone: '已休眠',
      closeHint: '关闭对话页签只会暂时收起页面；会话仍在，点「打开」即可回来。手动归档的指导对话会休眠，「重新打开」即唤醒（首条消息要冷启动几秒）。',
      unavailable: '工作区服务不可用',
      noThreadsSurface: '当前部署打不开侧栏对话页，已改为在主界面打开',
      legacy: '改用独立会话（不继承上下文）',
      failed: '创建失败',
      needQuestion: '先写下你想让指导对话判断什么',
      hostStale: '宿主端还没加载指导路由：重载插件或重启 DSH 后再试',
      hostStaleBanner: '宿主端仍是旧版本（/guide/api 未注册，请求会得到 405）：重启 DSH，或在插件页把「指导」关掉再打开，然后硬刷新。',
      capNote: '名额服务暂不可用，请稍后重试或重启宿主。',
      taskSectionTitle: '指导对话',
      taskSectionEmpty: '本会话还没有指导对话。',
      taskSectionEmptyTree: '本会话与根会话都没有指导对话。',
      taskGroupCurrent: '本会话',
      taskGroupRoot: '根会话其他指导',
      taskGroupRootOnly: '根会话指导',
      taskSectionOpenPanel: '打开指导面板',
      taskSectionOpening: '打开中…',
      retry: '重试',
      startHint: '直接写问题即可。新对话从只读讨论开始。',
      composerHint: '在对应对话下点「收回授权」，即可回到只读讨论。',
      projectInvalid: '项目简报存在，但状态块无法解析（GUIDE_STATE_INVALID）；请先从 git 或备份恢复，或删除该文件后重新建档，再从面板授权。',
      projectUnreadable: '项目简报暂时无法读取。',
      projectTooLarge: '项目简报超过 2 MiB，已拒绝读取。',
      wizardTitle: '先建立项目简报',
      wizardIntro: '当前工作区还没有 .guide/PROJECT.md。写下项目目标，一键创建草案；之后可以在面板里选择工作项、讨论、规划或执行。',
      wizardGoalLabel: '项目目标',
      wizardGoalPlaceholder: '例：做一个让用户看懂项目、决定下一步的指导面板',
      wizardNeedGoal: '先写下项目目标，再创建项目简报',
      wizardCreate: '一键创建项目简报',
      wizardCreating: '正在创建项目简报…',
      wizardDiscuss: '先讨论',
      wizardHint: '草案可修改，确认后才建档。建档不授权执行。',
      authTitle: '按工作项推进',
      authIntro: '选好工作项后，点「委托执行」并告诉指导要做什么。拿到成果后亲自试用，再展开「核对验收」。',
      authSelectLabel: '工作项',
      authNoItems: '点击「新建工作项」，写下第一步。',
      authSummaryHint: '修改标准后请重新核对并授权。',
      authVersion: '简报版本',
      briefReadTag: '读 v',
      itemNew: '新建工作项',
      itemEdit: '编辑',
      itemNewTitle: '新建工作项',
      itemEditTitle: '编辑工作项',
      itemTitle: '标题',
      itemWhy: '为什么做',
      itemCompletion: '完成标准',
      itemAcceptance: '验收条目',
      itemAcceptanceHint: '每条填写一项可检查的要求。',
      learn: '带我学习',
      together: '一起做',
      brief: '简洁汇报',
      draftStart: '预览首项草案',
      draftConfirm: '确认建档并讨论',
      draftWhy: '先完成可检查的最小成果。',
      draftCompletion: '交付可打开的成果，写清第一步怎么做和做完会看到什么。',
      draftCheck: '针对“{result}”，我能独立找到成果，按说明完成第一步并说出实际结果。',
      draftRequired: '请填完整草案再确认。',
      draftPrompt: '请读简报，用实例解释第一步和检查方法。只讨论。',
      readingCompletion: '说明包含书名和心得示例，写清保存与找回步骤。',
      readingCheck: '我能独立写下书名和心得，再次打开后能找回记录。',
      timeCompletion: '完成一次计时，显示这次学习时长。',
      timeCheck: '我已实际计时，停止后显示的时长与经过时间相符。',
      summaryReview: '证据需要复查，请重读变更并补充证据。',
      summaryPlan: '请先补齐完成标准和验收条目。',
      summaryWait: '先核对阻塞原因、范围或前置条件。',
      summaryCheck: '请核对证据，缺失的测试需要实际运行。',
      summaryEnd: '本项已验证，可以结束。需要新成果时再添加工作项。',
      summaryApply: '先讨论做法，决定写文件时再授权执行。',
      progress: '简报中已验证',
      refreshBrief: '刷新简报',
      acceptTitle: '核对验收',
      acceptAction: '我已核实，确认并汇总',
      acceptHint: '只确认自己试过的内容。只读时先保存确认，再授权验证并汇总。',
      acceptTest: '请指导实际运行绑定的测试。',
      acceptThread: '验收对话',
      acceptNew: '新指导对话（只登记）',
      acceptPending: '请刷新简报并核对对话中的命令结果。',
      criterionUser: '我来确认',
      criterionReview: '审查',
      criterionNode: 'Node 测试文件',
      criterionNpm: 'npm 测试脚本',
      criterionAdd: '添加验收条目',
      criterionRemove: '移除',
      criterionText: '怎样算通过？',
      criterionBinding: '测试文件路径或脚本名',
      criterionRequired: '必需',
      criterionInvalid: '请核对验收说明和测试绑定。',
      limitStatus: '请在对话中核对当前权限。',
      limitStale: '简报版本已变，先重新核对权限。',
      limitDiscuss: '只读讨论',
      limitPlan: '可更新简报和规划文件',
      limitVerify: '可规划和运行绑定测试',
      limitExecute: '可能修改文件或运行终端命令',
      limitDelegated: '原委托可能仍有效',
      limitCheckpoint: '每轮写入或运行终端前需核对操作清单',
      recoverDraft: '简报有变化，请保留草稿、刷新后重新核对。',
      recoverTests: '先看第一次失败的原因和变更，再决定是否重新授权。',
      recoverAuth: '请核对当前对话、工作项和授权。',
      recoverCheck: '请指导按实际路径和命令重新申请检查点。',
      itemPreview: '预览变更',
      itemConfirm: '确认写入',
      itemCancel: '取消',
      itemInvalidation: '修改验收条目会使现有授权和旧回执失效。',
      itemNoItem: '先选择一个工作项',
      itemNeedTitle: '先填写标题',
      itemTooLong: '编辑内容超过命令上限，请精简验收条目。',
      itemSaved: '工作项已写入；命令是本次用户授权。',
      itemProposal: '尚未写入；确认后才会修改项目简报。',
      authDiscuss: '讨论',
      authPlan: '规划',
      authExecute: '执行',
      authPause: '暂停',
      authDelegatePlan: '委托规划',
      authDelegateVerify: '委托验证',
      authDelegateExecute: '委托执行（可能写代码）',
      authDelegateHint: '点「重新委托」可在原对话继续，点「收回授权」可停止委托。每轮写入前还要核对清单。',
      authDelegateExisting: '已有该工作项同作用域的委托对话，已打开原对话。',
      authDelegateConfirmTitle: '确认委托执行（可能写代码）',
      authDelegateExecuteWarn: '只授权本工作项，可以写文件或运行命令。每轮操作前仍要核对清单。',
      authDelegateConfirmSend: '确认委托',
      authStatusTodo: '待开始',
      authStatusDoing: '进行中',
      authStatusDone: '完成（待验证）',
      authStatusVerified: '已验证',
      authStatusBlocked: '阻塞',
      authStatusDeferred: '暂缓',
      authReasonNoItem: '先选择一个工作项',
      authReasonDeferred: '工作项已暂缓；先用 /guide-mode resume 恢复',
      authReasonVerified: '该工作项已验证，无需再委托。',
      authReasonBlocked: '工作项处于阻塞状态',
      authReasonPreconditions: '前置条件未满足',
      authReasonFuture: '该工作项属于后续目标',
      authReasonOutOfScope: '该工作项不在当前目标范围',
      authReasonNotAllowed: '当前不允许执行',
      authLevelNone: '纯指导',
      authLevelPlan: '委托规划',
      authLevelVerify: '委托验证',
      authLevelExecute: '委托执行',
      waitingTag: '等待回答',
      pausedTag: '已暂停',
      authSkipQuestion: '跳过',
      authPauseExplain: '暂停并说明',
      authQueued: '命令已送达冷启动中的指导会话；执行结果稍后显示在对话里。',
      authConfirmTitle: '确认发送命令',
      authConfirmMode: '模式',
      authConfirmItem: '工作项',
      authConfirmCriteria: '完成标准',
      authConfirmNoCriteria: '项目简报还没有写完成标准；先让指导补充，再确认执行。',
      authConfirmLine: '将发送命令',
      authConfirmSend: '确认发送',
      authCancel: '取消',
      askTitle: '指导在等你回答',
      askHint: '回答只作为决策输入，不会产生或改变授权。',
      askCustomPlaceholder: '其他（自己写）',
      askSubmit: '提交回答',
      askStale: '这个问题已经过期或被更新；等指导重新提问。',
      askUnavailable: '提问服务暂不可用，请稍后重试。',
      proposeTitle: '指导建议',
      proposeHint: '点击只会发送下面这条现有命令；命令才是授权。',
      proposeSend: '按建议发送',
      proposeIgnore: '忽略',
    }

    const en = {
      title: 'Guidance',
      legacyLayout: 'Old guidance tabs were detected. You can remove them and use this panel.',
      cleanLegacy: 'Remove old guidance tabs',
      legacyCleanFailed: 'Some old tabs could not be closed. Please retry later.',
      compatibilityUnavailable: 'Guidance is unavailable. Restart the Host or restore a supported version.',
      description: 'Open a guidance conversation beside this one, inheriting its context',
      weekGoal:'List a task, a duration and a checkbox for each day of the week.',
      weekCheck:'I found all seven tasks and durations, tried Monday’s first step and checked it off.',
      reuse:'Verify existing confirmation',again:'Confirm again',verifyHere:'Authorize verification',revoke:'Revoke access',renew:'Renew delegation',loadingBrief:'Reading the brief. Refresh if it does not appear.',confirmed:'Confirmed',verifyInfo:'Verification grants checks and recording results only.',
      intro: 'A guidance conversation inherits completed turns and uses the Guidance preset. It can advise or make changes when you request them. It opens beside the main conversation.',
      goalNative: 'Goal compatibility is using the original wait behavior. Running guidance may delay goal continuation.',
      goalAbsent: 'Goal compatibility is not enabled. Running guidance may delay goal continuation.',
      shieldPartial: 'Settlement shielding is only partial: some parent methods could not be wrapped, so a guidance settlement may still enter the main conversation.',
      shieldOff: 'Settlement shielding is off: a cold-resumed guidance settlement will enter the main conversation.',
      modelUnsupported: 'Model-facing task filtering is unavailable: the host did not verify the tool definitions/source, so list_agents may still return guidance.',
      modelPartial: 'Model-facing task filtering is only partial: some tool definitions are unrecognized, so related calls may still expose or control guidance.',
      modelPending: 'Model-facing task filtering is initializing.',
      modelOff: 'Model-facing task filtering is off: list_agents may still return guidance.',
      sidebarNative: 'Tasks-page compatibility is unavailable. Guidance conversations remain accessible from this panel.',
      questionLabel: 'What should the guidance look at?',
      placeholder: 'e.g. Use guide to judge where I am and what to do next.',
      start: 'Start guidance beside this chat',
      starting: 'Inheriting context…',
      threads: 'Guidance conversations here',
      empty: 'No guidance conversation yet. Write a question and start one above.',
      open: 'Open',
      reopen: 'Reopen',
      archive: 'Archive',
      archiving: 'Archiving…',
      unarchiving: 'Restoring…',
      unarchive: 'Unarchive',
      sleepTag: 'Sleeping',
      runningTag: 'Running',
      copyId: 'Copy ID',
      copied: 'Copied',
      archivedDone: 'Sleeping',
      closeHint: 'Closing the chat tab only hides the page; the session stays and “Reopen” brings it back. A manually archived guidance thread sleeps; reopening wakes it (the first message cold-starts in a few seconds).',
      unavailable: 'Workspace service unavailable',
      noThreadsSurface: 'This deployment cannot host the sidebar chat; opened in the main view instead',
      legacy: 'Use a standalone session (no inherited context)',
      failed: 'Creation failed',
      needQuestion: 'Write what the guidance conversation should judge first',
      hostStale: 'The host half has not loaded the guidance route yet: reload the plugin or restart DSH',
      hostStaleBanner: 'The host half is still the old build (/guide/api is not registered, requests get 405): restart DSH, or toggle the plugin off and on, then hard-refresh.',
      capNote: 'Capacity admission is unavailable. Retry later or restart the Host.',
      taskSectionTitle: 'Guidance threads',
      taskSectionEmpty: 'No guidance conversation in this chat yet.',
      taskSectionEmptyTree: 'No guidance conversation in this chat or its root session.',
      taskGroupCurrent: 'This chat',
      taskGroupRoot: 'Other guidance under the root session',
      taskGroupRootOnly: 'Guidance under the root session',
      taskSectionOpenPanel: 'Open the guidance panel',
      taskSectionOpening: 'Opening…',
      retry: 'Retry',
      startHint: 'The start field accepts a normal question or /guide-mode …: the command runs in the new guidance conversation; text after it (discuss/pause) or on following lines becomes the follow-up question.',
      composerHint: 'Send /guide-mode … (for example /guide-mode discuss) directly in the guidance conversation input; the Host executes it and records the command instead of asking the model.',
      projectInvalid: 'The project brief exists but its state block cannot be parsed (GUIDE_STATE_INVALID). Restore it from git or a backup, or delete it and create the brief again before authorizing from the panel.',
      projectUnreadable: 'The project brief cannot be read right now.',
      projectTooLarge: 'The project brief is larger than 2 MiB and was not read.',
      wizardTitle: 'Create the project brief first',
      wizardIntro: 'This workspace has no .guide/PROJECT.md yet. Write the project goal and create the draft in one click; afterwards you can pick a work item here and discuss, plan or execute.',
      wizardGoalLabel: 'Project goal',
      wizardGoalPlaceholder: 'e.g. Build a guidance panel that helps users understand the project and choose the next step.',
      wizardNeedGoal: 'Write the project goal before creating the brief',
      wizardCreate: 'Create project brief',
      wizardCreating: 'Creating the project brief…',
      wizardDiscuss: 'Discuss first',
      wizardHint: 'Edit before confirming. Creation grants no execution rights.',
      authTitle: 'Proceed by work item',
      authIntro: 'Pick a work item and use the existing /guide-mode commands to discuss, plan, execute or pause. The command is the authority; the panel never claims a grant succeeded on its own.',
      authSelectLabel: 'Work item',
      authNoItems: 'The project brief has no work items yet; add one with /guide-mode add in a guidance conversation.',
      authSummaryHint: 'The panel only reads a summary. Before planning or executing, the command re-reads and fully validates the brief; a broken brief makes those two commands refuse with the reason.',
      authVersion: 'Brief version',
      briefReadTag: 'read v',
      itemNew: 'New work item',
      itemEdit: 'Edit',
      itemNewTitle: 'New work item',
      itemEditTitle: 'Edit work item',
      itemTitle: 'Title',
      itemWhy: 'Why',
      itemCompletion: 'Completion criteria',
      itemAcceptance: 'Acceptance criteria',
      itemAcceptanceHint: 'Enter one check per row.',
      learn: 'Teach me',
      together: 'Work together',
      brief: 'Brief updates',
      draftStart: 'Preview first task',
      draftConfirm: 'Create and discuss',
      draftWhy: 'Start with a small result I can check.',
      draftCompletion: 'Show a working example of {task}.',
      draftCheck: 'I tried it and confirmed {result}.',
      draftRequired: 'Fill in all fields before confirming.',
      draftPrompt: 'Read the brief and explain the first step and how to check it. Discuss only.',
      readingCompletion: 'Show a book title, notes and how to save and reopen them.',
      readingCheck: 'I saved and reopened a title and my notes.',
      timeCompletion: 'Time one study session and show the duration.',
      timeCheck: 'I timed a session and checked its duration.',
      summaryReview: 'Review changes and refresh evidence.',
      summaryPlan: 'Add completion and acceptance criteria.',
      summaryWait: 'Check scope and prerequisites first.',
      summaryCheck: 'Review evidence and run missing tests.',
      summaryEnd: 'Verified on record. Try the result before continuing.',
      summaryApply: 'Discuss the approach before granting execution.',
      progress: 'Verified on record',
      refreshBrief: 'Refresh brief',
      acceptTitle: 'Review checks',
      acceptAction: 'Confirm this check and verify',
      acceptHint: 'Confirm only what you checked. Full verification requires permission.',
      acceptTest: 'Ask the guide to run the bound test.',
      acceptThread: 'Verification thread',
      acceptNew: 'New thread (record only)',
      acceptPending: 'Refresh and check the command result in the thread.',
      criterionUser: 'Manual',
      criterionReview: 'Review',
      criterionNode: 'Node test file',
      criterionNpm: 'npm test script',
      criterionAdd: 'Add check',
      criterionRemove: 'Remove',
      criterionText: 'Expected result',
      criterionBinding: 'Test path or script',
      criterionRequired: 'Required',
      criterionInvalid: 'Check the criterion and its binding.',
      limitStatus: 'Check current permissions in the thread.',
      limitStale: 'Brief changed. Recheck permissions.',
      limitDiscuss: 'Read only',
      limitPlan: 'Brief and planning files',
      limitVerify: 'Planning and bound tests',
      limitExecute: 'May edit files or run commands',
      limitDelegated: 'Delegation may remain active',
      limitCheckpoint: 'Check the action list each turn',
      recoverDraft: 'Keep the draft and refresh before trying again.',
      recoverTests: 'Inspect the first failure before authorizing again.',
      recoverAuth: 'Check thread, task and permission.',
      recoverCheck: 'Request a new checkpoint for the exact paths and commands.',
      itemPreview: 'Preview change',
      itemConfirm: 'Confirm write',
      itemCancel: 'Cancel',
      itemInvalidation: 'Editing acceptance criteria invalidates existing grants and old receipts.',
      itemNoItem: 'Select a work item first',
      itemNeedTitle: 'Write a title first',
      itemTooLong: 'The edit exceeds the command limit; shorten the acceptance criteria.',
      itemSaved: 'Work item written; this user command was the authorization.',
      itemProposal: 'Nothing has been written yet; the brief changes only after confirmation.',
      authDiscuss: 'Discuss',
      authPlan: 'Plan',
      authExecute: 'Execute',
      authPause: 'Pause',
      authDelegatePlan: 'Delegate planning',
      authDelegateVerify: 'Delegate verification',
      authDelegateExecute: 'Delegate execution (may write code)',
      authDelegateHint: 'Delegated execution may modify code. Send /guide-mode discuss to revoke.',
      authDelegateExisting: 'A delegation conversation for this work item and scope already exists; opened it.',
      authDelegateConfirmTitle: 'Confirm delegated execution (may write code)',
      authDelegateExecuteWarn: 'Delegated execution may modify code. The panel stores no authority; the command is the authority.',
      authDelegateConfirmSend: 'Confirm delegation',
      authStatusTodo: 'To do',
      authStatusDoing: 'In progress',
      authStatusDone: 'Done (unverified)',
      authStatusVerified: 'Verified',
      authStatusBlocked: 'Blocked',
      authStatusDeferred: 'Deferred',
      authReasonNoItem: 'Choose a work item first',
      authReasonDeferred: 'This work item is deferred; resume it with /guide-mode resume first',
      authReasonVerified: 'This work item is verified; a standing delegation cannot be created',
      authReasonBlocked: 'This work item is blocked',
      authReasonPreconditions: 'Preconditions are not met',
      authReasonFuture: 'This work item belongs to a later goal',
      authReasonOutOfScope: 'This work item is outside the current goal',
      authReasonNotAllowed: 'Execution is not allowed now',
      authLevelNone: 'Guidance only',
      authLevelPlan: 'Delegated planning',
      authLevelVerify: 'Delegated verification',
      authLevelExecute: 'Delegated execution',
      waitingTag: 'Waiting for answer',
      pausedTag: 'Paused',
      authSkipQuestion: 'Skip',
      authPauseExplain: 'Pause and explain',
      authQueued: 'The command reached a cold-starting guidance conversation; its result will appear there shortly.',
      authConfirmTitle: 'Confirm command',
      authConfirmMode: 'Mode',
      authConfirmItem: 'Work item',
      authConfirmCriteria: 'Completion criteria',
      authConfirmNoCriteria: 'The brief has no completion criteria yet; have the guidance write them before confirming.',
      authConfirmLine: 'Command to send',
      authConfirmSend: 'Send command',
      authCancel: 'Cancel',
      askTitle: 'Guidance is waiting for your answer',
      askHint: 'An answer is decision input only; it never creates or changes a grant.',
      askCustomPlaceholder: 'Other (write your own)',
      askSubmit: 'Submit answer',
      askStale: 'This question expired or was replaced; wait for the next one.',
      askUnavailable: 'The question bridge is unavailable; try again later.',
      proposeTitle: 'Guidance recommendation',
      proposeHint: 'The click only sends the existing command below; the command is the authority.',
      proposeSend: 'Send recommendation',
      proposeIgnore: 'Ignore',
    }

    // ── styles ────────────────────────────────────────────────────────────
    const box = {
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      padding: '14px 12px',
      color: 'var(--dsw-alias-label-primary)',
      fontFamily: 'inherit',
      // The sidebar tab body can be shorter than the panel content. Keep the
      // whole panel as one ordinary vertical scroll area so later rows and the
      // composer remain reachable instead of clipping at the pane edge.
      height: '100%',
      minHeight: 0,
      boxSizing: 'border-box',
      overflowY: 'auto',
      overflowX: 'hidden',
      overscrollBehavior: 'contain',
      scrollbarGutter: 'stable',
      scrollbarWidth: 'thin',
    }
    const heading = { fontSize: 14, fontWeight: 600, lineHeight: 1.4 }
    const intro = {
      margin: 0,
      fontSize: 12,
      lineHeight: 1.6,
      color: 'var(--dsw-alias-label-secondary)',
    }
    const fieldLabel = {
      margin: 0,
      fontSize: 11,
      lineHeight: 1.5,
      color: 'var(--dsw-alias-label-tertiary)',
    }
    const textarea = {
      width: '100%',
      boxSizing: 'border-box',
      minHeight: 64,
      resize: 'vertical',
      border: '1px solid var(--dsw-alias-hairline, rgba(127,127,127,0.35))',
      borderRadius: 8,
      padding: '8px 10px',
      font: 'inherit',
      fontSize: 12,
      lineHeight: 1.6,
      color: 'var(--dsw-alias-label-primary)',
      background: 'transparent',
      outline: 'none',
    }
    const primary = {
      width: '100%',
      border: 'none',
      borderRadius: 8,
      padding: '8px 10px',
      font: 'inherit',
      fontSize: 13,
      cursor: 'pointer',
      color: '#fff',
      background: 'var(--dsw-alias-brand-primary, #4D6BFE)',
    }
    const secondary = {
      border: '1px solid var(--dsw-alias-hairline)',
      borderRadius: 7,
      padding: '4px 8px',
      font: 'inherit',
      fontSize: 11,
      cursor: 'pointer',
      color: 'var(--dsw-alias-label-primary)',
      background: 'transparent',
      whiteSpace: 'nowrap',
    }
    const linkButton = {
      border: 'none',
      background: 'transparent',
      padding: 0,
      font: 'inherit',
      fontSize: 11,
      cursor: 'pointer',
      color: 'var(--dsw-alias-label-tertiary)',
      textDecoration: 'underline',
      textAlign: 'left',
    }
    const sectionRow = {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginTop: 4,
    }
    const sectionTitle = { fontSize: 12, fontWeight: 600, lineHeight: 1.4 }
    const groupHeading = { ...sectionTitle, paddingTop: 2, color: 'var(--dsw-alias-label-secondary)' }
    const count = { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' }
    const empty = {
      margin: 0,
      fontSize: 11,
      lineHeight: 1.6,
      color: 'var(--dsw-alias-label-tertiary)',
    }
    const row = {
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
      padding: '8px 8px',
      border: '1px solid var(--dsw-alias-hairline)',
      borderRadius: 8,
    }
    const rowHead = { display: 'flex', alignItems: 'flex-start', gap: 6 }
    const dot = (running, waiting = false, paused = false) => ({
      width: 6,
      height: 6,
      marginTop: 5,
      borderRadius: 999,
      flex: '0 0 auto',
      background: waiting ? 'var(--dsw-alias-state-warn-primary, #d97706)'
        : paused ? 'var(--dsw-alias-state-error-primary, #dc2626)'
          : running ? 'var(--dsw-alias-state-success-primary, #2ea043)'
            : 'var(--dsw-alias-state-idle-primary, #9ca3af)',
      opacity: waiting || paused || running ? 1 : 0.5,
    })
    const AUTH_LEVEL_RGB = { 1: '100 116 139', 2: '37 99 235', 3: '124 58 237', 4: '217 119 6' }
    const AUTH_LEVEL_KEYS = { 1: 'authLevelNone', 2: 'authLevelPlan', 3: 'authLevelVerify', 4: 'authLevelExecute' }
    function authLevelColor(level) {
      return AUTH_LEVEL_RGB[level] ?? AUTH_LEVEL_RGB[1]
    }
    function authLevelBadgeStyle(level) {
      const rgb = authLevelColor(level)
      return {
        display: 'inline-block', flex: '0 0 auto', padding: '0 6px', borderRadius: 999,
        fontSize: 10, lineHeight: '17px', whiteSpace: 'nowrap',
        color: `color-mix(in srgb, rgb(${rgb}) 65%, var(--dsw-alias-label-primary))`,
        background: `color-mix(in srgb, rgb(${rgb}) 8%, var(--dsw-alias-bg-l1))`,
        border: `1px solid color-mix(in srgb, rgb(${rgb}) 42%, var(--dsw-alias-border-l2))`,
      }
    }
    const rowTitle = {
      flex: '1 1 auto',
      minWidth: 0,
      fontSize: 12,
      lineHeight: 1.5,
      wordBreak: 'break-word',
    }
    const rowMeta = {
      display: 'flex',
      gap: 8,
      fontSize: 10,
      color: 'var(--dsw-alias-label-tertiary)',
    }
    const rowActions = { display: 'flex', flexWrap: 'wrap', gap: 6 }
    const hint = {
      margin: 0,
      fontSize: 11,
      lineHeight: 1.6,
      color: 'var(--dsw-alias-label-tertiary)',
    }
    const warn = {
      margin: 0,
      fontSize: 11,
      lineHeight: 1.6,
      padding: '6px 8px',
      borderRadius: 8,
      color: 'var(--dsw-alias-state-warning-primary, #8a5a00)',
      background: 'var(--dsw-alias-state-warning-bg, rgba(138,90,0,0.08))',
      border: '1px solid var(--dsw-alias-state-warning-hairline, rgba(138,90,0,0.28))',
    }
    const status = {
      margin: 0,
      fontSize: 11,
      lineHeight: 1.6,
      color: 'var(--dsw-alias-label-secondary)',
      wordBreak: 'break-word',
    }
    // Tasks-page section: compact, because it shares the page with the graph.
    const taskBox = { display: 'flex', flexDirection: 'column', gap: 4, padding: '0 8px 8px' }
    const taskList = { display: 'flex', flexDirection: 'column', gap: 4 }
    const taskRow = {
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      padding: '4px 6px',
      border: '1px solid var(--dsw-alias-hairline)',
      borderRadius: 6,
    }
    const taskTitle = {
      flex: '1 1 auto',
      minWidth: 0,
      fontSize: 12,
      lineHeight: 1.5,
      wordBreak: 'break-word',
    }
    const taskMeta = { flex: 'none', fontSize: 10, color: 'var(--dsw-alias-label-tertiary)' }

    // Historical guidance reused the built-in guide page with a persisted Chinese title.
    // Never identify old tabs from kind alone: the native Start page has that kind too.
    function isLegacyGuideTab(tab) {
      return tab?.kind === 'guide' && tab.title === '指导'
        && tab.contentId === 'sidebar://guide' && typeof tab.id === 'string' && tab.id !== ''
    }
    function legacyTabs(right, sessionId) {
      try {
        const tabs = right?.tabsIn?.(sessionId)
        return Array.isArray(tabs) ? tabs.filter(isLegacyGuideTab) : []
      } catch { return [] }
    }
    async function cleanLegacyTabs(right, sessionId) {
      const candidates = legacyTabs(right, sessionId)
      let closed = 0, failed = 0
      for (const tab of candidates) {
        // Recheck identity at the moment of removal; operate on this exact seat.
        if (!legacyTabs(right, sessionId).some(current => current.id === tab.id)) continue
        try {
          if (typeof right.closeIn === 'function') right.closeIn(sessionId, tab.id)
          else if (right.mounted?.getSnapshot?.() === sessionId && typeof right.close === 'function') right.close(tab.id)
          else throw Error('scoped close unavailable')
          await Promise.resolve()
          if (legacyTabs(right, sessionId).some(current => current.id === tab.id)) failed++
          else closed++
        } catch { failed++ }
      }
      return { closed, failed }
    }

    // ── durable local records ────────────────────────────────────────────
    // The child session is the source of truth; this map only remembers the
    // threads this panel minted, so an archived (or catalog-dropped) thread
    // still has a row to unarchive from.
    function loadRecords() {
      try {
        const raw = window.localStorage.getItem(STORE_KEY)
        if (!raw) return {}
        const parsed = JSON.parse(raw)
        return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
          ? Object.fromEntries(Object.entries(parsed).filter(([id, item]) => id.length > 0 && id.length <= 256 && typeof item?.parentSessionId === 'string' && item.parentSessionId.length > 0 && item.parentSessionId.length <= 256)) : {}
      } catch {
        return {}
      }
    }

    function saveRecords(records) {
      try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(records))
      } catch {
        // A full or disabled localStorage only costs the archived row.
      }
    }

    // ── draft persistence ────────────────────────────────────────────────
    // The composer is deliberately UNCONTROLLED: the banner question is
    // read from the element on submit, never mirrored through React state.
    // A sidebar pane may remount its body (tab switch, host refresh), and a
    // controlled value would then come back empty in the middle of typing;
    // the draft key keeps the text either way.
    function draftKeyOf(sessionId) {
      return `dsh-guide-panel.draft.v1.${sessionId ?? ''}`
    }

    function loadDraft(sessionId) {
      try {
        return window.localStorage.getItem(draftKeyOf(sessionId)) ?? ''
      } catch {
        return ''
      }
    }

    function saveDraft(sessionId, value) {
      try {
        window.localStorage.setItem(draftKeyOf(sessionId), value)
      } catch {
        // A full or disabled localStorage only costs the draft.
      }
    }

    // ── service access ───────────────────────────────────────────────────
    function serviceOf(ctx, name) {
      try {
        return ctx.get(name)
      } catch {
        return undefined
      }
    }

    // W4: automatic archive was retired; manual archive remains below.
    /** One-line settlement-shield status for the panel; `active` is silent. */
    function shieldNoteFor(shield, t) {
      if (shield?.mode === 'partial') return t('shieldPartial')
      if (shield?.mode === 'off' || shield?.mode === 'unsupported') return t('shieldOff')
      return ''
    }

    /** One-line model projection status; `active` and `idle` are silent. */
    function modelNoteFor(model, t) {
      if (model?.mode === 'pending') return t('modelPending')
      if (model?.mode === 'partial') return t('modelPartial')
      if (model?.mode === 'unsupported') return t('modelUnsupported')
      if (model?.mode === 'off') return t('modelOff')
      return ''
    }

    function resourceChild(address) {
      try {
        const url = new URL(address)
        if (url.protocol !== 'dsh-resource:' || url.hostname !== 'subagentchat' || !url.pathname.startsWith('/session/')) return undefined
        return decodeURIComponent(url.pathname.slice('/session/'.length))
      } catch { return undefined }
    }
    /** Include saved right-pane inventory and main-view fallback, across seats. */
    function threadOpen(right, seatSessionId, childSessionId, workspace) {
      try {
        const inventory = right?.openTabs?.getSnapshot?.()
        if (Array.isArray(inventory) && inventory.some(tab => resourceChild(tab.contentId) === childSessionId)) return true
        const tabs = right?.tabsIn?.(seatSessionId)
        if (Array.isArray(tabs) && tabs.some(tab => resourceChild(tab.contentId) === childSessionId)) return true
        const selected = workspace?.selection?.getSnapshot?.()
        return workspace?.mainReference?.sessionId === childSessionId || selected?.sessionId === childSessionId
          || selected?.subagentAddress?.childSessionId === childSessionId
      } catch { return true }
    }

    function apiUrl(ctx, method) {
      const sidebar = serviceOf(ctx, 'betterSidebar')
      if (typeof sidebar?.hostRouteUrl === 'function') {
        try {
          return sidebar.hostRouteUrl(`guide/api/${method}`)
        } catch {
          // Fall through to the document-relative URL.
        }
      }
      return new URL(`./guide/api/${method}`, window.document.baseURI).toString()
    }

    async function callHost(ctx, method, payload, t) {
      const response = await fetch(apiUrl(ctx, method), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        ...(method === 'state' || method === 'project' ? { signal: AbortSignal.timeout(8000) } : {}),
      })
      if (response.status === 404 || response.status === 405) throw new Error(t('hostStale'))
      const text = await response.text()
      let body = null
      try {
        body = text === '' ? {} : JSON.parse(text)
      } catch {
        body = null
      }
      if (!response.ok || body === null || body.ok !== true) {
        const message = body?.error?.message
        throw new Error(typeof message === 'string' && message !== '' ? message : `HTTP ${response.status}`)
      }
      return body.value
    }

    function chatAddress(parentSessionId, childSessionId) {
      const query = new URLSearchParams({ parent: parentSessionId, mode: 'continuable' })
      return `dsh-resource://subagentchat/session/${encodeURIComponent(childSessionId)}?${query.toString()}`
    }

    /**
     * Show one guidance conversation beside the caller.
     * Prefers DSH's native right-sidebar chat tab (live composer, stop, token
     * usage, 2-pane cap) and degrades to the main view on hosts without it.
     * @returns whether the sidebar took the tab.
     */
    async function openThread(ctx, parentSessionId, childSessionId) {
      // A finished thread may have been archived; wake it before opening.
      const workspaceService = serviceOf(ctx, 'uiWorkspace')
      try {
        const archived = serviceOf(ctx, 'workspaces')?.list?.getSnapshot?.()?.archivedSessionIds
        if (Array.isArray(archived) && archived.includes(childSessionId)
          && typeof workspaceService?.unarchiveSession === 'function') {
          const state = await callHost(ctx, 'state', { sessionId: parentSessionId }, ctx.locale.bind(NS))
          if (state.panelCompat?.writable !== true) throw Error('Guidance is read-only on this Host')
          await workspaceService.unarchiveSession(childSessionId)
        }
      } catch {
        // A failed unarchive surfaces on the first prompt; opening still works.
      }
      const right = serviceOf(ctx, 'sidebarRight')
      const tabs = serviceOf(ctx, 'sidebarRightTabs')
      const supported = tabs === undefined
        ? typeof right?.openResource === 'function'
        : typeof tabs?.get === 'function' && tabs.get('subagentchat') !== undefined
      if (supported && typeof right?.openResource === 'function') {
        try {
          right.openResource(chatAddress(parentSessionId, childSessionId), {
            kind: 'subagentchat',
            preferNewPane: false,
          })
          return true
        } catch {
          // Fall through to the main-view jump.
        }
      }
      const workspace = serviceOf(ctx, 'uiWorkspace')
      if (typeof workspace?.openSession === 'function') {
        workspace.openSession({
          parentSessionId,
          childSessionId,
          mode: 'continuable',
        })
        return false
      }
      throw new Error('无法打开指导对话：当前部署既没有侧栏对话页，也没有主界面会话导航')
    }

    /**
     * Best-effort close of the native chat tab bound to one thread. Archiving
     * stops and hides the session; leaving its tab behind would show a dead
     * page, so we drop the tab when the controller can enumerate it.
     */
    function closeThreadTab(ctx, seatSessionId, childSessionId) {
      const right = serviceOf(ctx, 'sidebarRight')
      if (typeof right?.tabsIn !== 'function' || typeof right?.close !== 'function') return
      try {
        const tabs = right.tabsIn(seatSessionId)
        if (!Array.isArray(tabs)) return
        for (const tab of tabs) {
          const address = typeof tab?.contentId === 'string' ? tab.contentId : ''
          if (!address.includes(childSessionId) && !address.includes(encodeURIComponent(childSessionId))) continue
          right.close(tab.id)
          return
        }
      } catch {
        // A tab that cannot be enumerated simply stays until the user closes it.
      }
    }

    // ── hooks ────────────────────────────────────────────────────────────
    function useSessionList(ctx) {
      const service = serviceOf(ctx, 'sessions')
      const subscribe = React.useCallback((onChange) => {
        try {
          return service?.list?.subscribe?.(onChange) ?? (() => {})
        } catch {
          return () => {}
        }
      }, [service])
      const getSnapshot = React.useCallback(() => {
        try {
          return service?.list?.getSnapshot?.() ?? EMPTY_LIST
        } catch {
          return EMPTY_LIST
        }
      }, [service])
      return React.useSyncExternalStore(subscribe, getSnapshot)
    }

    function useArchivedSessionIds(ctx) {
      const service = serviceOf(ctx, 'workspaces')
      const subscribe = React.useCallback((onChange) => {
        try {
          return service?.list?.subscribe?.(onChange) ?? (() => {})
        } catch {
          return () => {}
        }
      }, [service])
      const getSnapshot = React.useCallback(() => {
        try {
          return service?.list?.getSnapshot?.()?.archivedSessionIds ?? EMPTY_IDS
        } catch {
          return EMPTY_IDS
        }
      }, [service])
      return React.useSyncExternalStore(subscribe, getSnapshot)
    }

    function formatTime(timestamp) {
      if (!Number.isFinite(timestamp) || timestamp <= 0) return ''
      try {
        return new Intl.DateTimeFormat(undefined, {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(timestamp))
      } catch {
        return ''
      }
    }

    function threadTitle(label, displayTitle, id) {
      if (typeof label === 'string' && label.startsWith(LABEL_PREFIX)) {
        const rest = label.slice(LABEL_PREFIX.length).trim()
        if (rest !== '') return rest
      }
      if (typeof displayTitle === 'string' && displayTitle !== '') return displayTitle
      return id.slice(0, 8)
    }

    // ── authorization entry (W1) ─────────────────────────────────────────
    // Pure model behind the authorization card. The panel only PREVIEWS an
    // existing command; the command/run + command/done events remain the one
    // authority, so nothing in this model (or component state) records a grant.

    const AUTH_REASON_KEYS = {
      'no-item': 'authReasonNoItem',
      deferred: 'authReasonDeferred',
      verified: 'authReasonVerified',
      blocked: 'authReasonBlocked',
      'preconditions-unmet': 'authReasonPreconditions',
      'goal-future': 'authReasonFuture',
      'goal-out-of-scope': 'authReasonOutOfScope',
      'not-allowed': 'authReasonNotAllowed',
    }

    /** Status label per brief status; an unrecognized status shows verbatim. */
    const ITEM_STATUS_KEYS = {
      todo: 'authStatusTodo',
      doing: 'authStatusDoing',
      done: 'authStatusDone',
      verified: 'authStatusVerified',
      blocked: 'authStatusBlocked',
      deferred: 'authStatusDeferred',
    }

    /**
     * Selector text for one work item: `id · status · title`.
     *
     * The status is display-only and comes straight from the brief, so a stale
     * or hand-edited file shows what it declares. The `/guide-mode` command
     * re-reads and validates the brief; the panel never claims eligibility.
     */
    function workItemOptionLabel(item, t) {
      const id = typeof item?.id === 'string' ? item.id : ''
      const title = typeof item?.title === 'string' && item.title !== '' ? item.title : id
      const status = typeof item?.status === 'string' && item.status !== '' ? item.status : 'unknown'
      const key = ITEM_STATUS_KEYS[status]
      return `${id} · ${key === undefined ? status : t(key)} · ${title}`
    }

    /** Work items the panel can safely address (id-bearing objects only). */
    function projectWorkItems(project) {
      const items = project?.workItems
      if (!Array.isArray(items)) return EMPTY_ENTRIES
      return items.filter(item => item !== null && typeof item === 'object'
        && typeof item.id === 'string' && item.id !== '')
    }

    function projectItem(project, id) {
      if (typeof id !== 'string' || id === '') return undefined
      return projectWorkItems(project).find(item => item.id === id)
    }

    /** The selector default: current focus when it resolves, else the first item. */
    function defaultProjectItemId(project) {
      const focus = project?.currentFocus
      if (typeof focus === 'string' && projectItem(project, focus) !== undefined) return focus
      return projectWorkItems(project)[0]?.id ?? null
    }

    /**
     * The exact existing `/guide-mode` line one action sends. discuss/pause
     * never carry an id; plan/execute require one.
     */
    function authorizationLine(mode, id) {
      if (mode === 'discuss' || mode === 'pause') return `/guide-mode ${mode}`
      if (mode !== 'plan' && mode !== 'execute') return ''
      const itemId = typeof id === 'string' ? id.trim() : ''
      return itemId === '' ? '' : `/guide-mode ${mode} ${itemId}`
    }

    /**
     * The four authorization actions for one project/selection.
     *
     * `execute` is disabled when the host summary says so and carries the
     * host's stable reason code; `plan` is disabled only for a deferred item
     * (the command accepts blocked items for planning). discuss/pause never
     * need an item and never need confirmation.
     */
    function authorizationActions(project, selectedId) {
      const item = projectItem(project, selectedId)
      const noItem = item === undefined
      const deferred = !noItem && item.status === 'deferred'
      const executeDisabled = noItem || item.executeAllowed !== true
      return [
        {
          action: 'discuss', mode: 'discuss', labelKey: 'authDiscuss',
          line: authorizationLine('discuss'), confirm: false, disabled: false, reasonCode: null,
        },
        {
          action: 'plan', mode: 'plan', labelKey: 'authPlan',
          line: noItem ? '' : authorizationLine('plan', item.id),
          confirm: true, disabled: noItem || deferred,
          reasonCode: noItem ? 'no-item' : deferred ? 'deferred' : null,
        },
        {
          action: 'execute', mode: 'execute', labelKey: 'authExecute',
          line: noItem ? '' : authorizationLine('execute', item.id),
          confirm: true, disabled: executeDisabled,
          reasonCode: noItem ? 'no-item'
            : executeDisabled
              ? (typeof item.executeReason === 'string' && item.executeReason !== '' ? item.executeReason : 'not-allowed')
              : null,
        },
        {
          action: 'pause', mode: 'pause', labelKey: 'authPause',
          line: authorizationLine('pause'), confirm: false, disabled: false, reasonCode: null,
        },
      ]
    }

    /** The confirmation card's data model; null when there is nothing to confirm. */
    function confirmPreview(project, id, mode) {
      if (mode !== 'plan' && mode !== 'execute') return null
      const item = projectItem(project, id)
      if (item === undefined) return null
      return {
        mode,
        id: item.id,
        title: typeof item.title === 'string' ? item.title : item.id,
        completionCriteria: typeof item.completionCriteria === 'string' ? item.completionCriteria : '',
        line: authorizationLine(mode, item.id),
      }
    }

    // ── standing delegation entry (W1 UI for W6) ─────────────────────────
    // Three buttons send the existing `/guide-mode delegate <scope> <id>`
    // lines. Like the authorization card they only PREVIEW/SEND strings: no
    // grant, thread id or scope is stored as authority here, the host command
    // event is the authority. Clicking a delegate button deliberately creates
    // a NEW guide thread (startGuide) instead of writing into whichever thread
    // is currently focused.

    /** Standing-delegation scopes the panel offers; the host validates them. */
    const DELEGATE_SCOPES = ['plan', 'verify', 'execute']

    /** The exact existing `/guide-mode delegate` line one button sends. */
    function delegateCommand(scope, id) {
      if (!DELEGATE_SCOPES.includes(scope)) return ''
      const itemId = typeof id === 'string' ? id.trim() : ''
      return itemId === '' ? '' : `/guide-mode delegate ${scope} ${itemId}`
    }

    /**
     * The three delegate actions for one project/selection. All three require
     * an item and are disabled only for that or while busy; eligibility
     * (deferred/blocked/verified, scope) is re-checked by the host command, not
     * claimed here. `execute` carries `confirm: true` because it may modify
     * code; plan/verify start a thread immediately.
     */
    function delegateActions(project, selectedId) {
      const item = projectItem(project, selectedId)
      const noItem = item === undefined
      const verified = !noItem && item.status === 'verified'
      const deferred = !noItem && item.status === 'deferred'
      return DELEGATE_SCOPES.map((scope) => {
        const reasonCode = noItem ? 'no-item'
          : verified ? 'verified'
            : deferred ? 'deferred' : null
        return {
          action: `delegate-${scope}`,
          scope,
          id: noItem ? '' : item.id,
          labelKey: scope === 'plan' ? 'authDelegatePlan'
            : scope === 'verify' ? 'authDelegateVerify' : 'authDelegateExecute',
          line: noItem ? '' : delegateCommand(scope, item.id),
          confirm: scope === 'execute',
          disabled: reasonCode !== null,
          reasonCode,
        }
      })
    }

    /** Inline confirmation model for a delegate action; null when absent. */
    function delegatePreview(project, id, scope) {
      if (!DELEGATE_SCOPES.includes(scope)) return null
      const item = projectItem(project, id)
      if (item === undefined) return null
      return {
        scope,
        id: item.id,
        title: typeof item.title === 'string' ? item.title : item.id,
        line: delegateCommand(scope, item.id),
      }
    }

    /**
     * The per-main-session uniqueness rule: one visible thread per
     * (scope, item) command.
     *
     * This is a UI-level rule over the labels this parent already publishes
     * (local records + subagent catalog); it is NOT a registry, not global and
     * not authority. It only avoids minting a second conversation for the same
     * command; the host command still decides whether the delegation is
     * created or refused. Labels are truncated by the host, so a very long
     * item id may go unfound and a duplicate can still be created.
     */
    function findDelegateThread(threads, scope, id) {
      if (!DELEGATE_SCOPES.includes(scope)) return undefined
      const itemId = typeof id === 'string' ? id.trim() : ''
      if (itemId === '') return undefined
      const token = `delegate ${scope} ${itemId}`
      for (const thread of Array.isArray(threads) ? threads : EMPTY_ENTRIES) {
        const label = typeof thread?.label === 'string' ? thread.label : ''
        const index = label.indexOf(token)
        if (index === -1) continue
        // Exact token only: `delegate plan W1` must not match `W10`.
        const next = label.slice(index + token.length, index + token.length + 1)
        if (next === '' || /\s/u.test(next)) return thread
      }
      return undefined
    }

    /** Localize one host reason code; unknown codes degrade to the generic line. */
    function authReasonText(code, t) {
      if (code === null || code === undefined || code === '') return ''
      return t(AUTH_REASON_KEYS[code] ?? AUTH_REASON_KEYS['not-allowed'])
    }

    function criterionRows(items = []) {
      return items.map(c => ({ id:c.id, text:c.text, required:c.required !== false,
        type:c.method === 'test' ? c.check?.kind : c.method, binding:c.check?.path ?? c.check?.script ?? '' }))
    }
    function addCriterion({rows, originalAcceptance = []}) {
      const ids = new Set([...rows, ...originalAcceptance].map(c => c.id))
      let i = 1
      while (ids.has('C' + i)) i++
      return [...rows, {id:'C' + i, text:'', required:true, type:'user', binding:''}]
    }
    const criterionTypes = { user:'criterionUser', review:'criterionReview', 'node-test':'criterionNode', 'npm-test':'criterionNpm' }
    function criterionValue(entry, t) {
      const { id, type, required } = entry
      const text = entry.text.trim()
      const binding = entry.binding.trim()
      if (!text || !Object.hasOwn(criterionTypes, type)
        || (type === 'node-test' && !/\.(?:test|spec)\.[cm]?js$/.test(binding))
        || (type === 'npm-test' && !/^test(?::[a-zA-Z0-9_-]+)?$/.test(binding))) {
        throw new Error(id + ' · ' + t('criterionInvalid'))
      }
      if (type === 'review' || type === 'user') return { id, text, method:type, required }
      const check = type === 'node-test' ? {kind:type,path:binding} : {kind:type,script:binding}
      return { id, text, method:'test', required, check }
    }

    function firstDraft(goal, t) {
      const lines = goal.split(/[。！？!?；;\n]+/u).map(line => line.trim()).filter(Boolean)
      const field = pattern => lines.map(line => pattern.exec(line)?.[1]?.trim()).find(Boolean)
      const first = field(/^(?:第一步|首项|first step)\s*[：:]?\s*(.+)/iu)
        ?? field(/(?:^|[，,])\s*(?:我想)?先(?!生)(?:做一下)?\s*(.+)/u)
        ?? field(/^(?:目标|项目目标|goal)\s*[：:]\s*(.+)/iu)
        ?? lines[0] ?? goal
      const action = first.split(/[，,]\s*再(?=.+)/u, 1)[0].replace(/^(?:我想要?|我要|请帮我|帮我)\s*/u, '').trim()
      const title = Array.from(action || first).slice(0, 96).join('')
      const reading = /读书|书评|阅读记录|reading (?:note|log)/iu.test(title)
      const weekly = /每周.*学习|学习.*周计划|一周.*学习|周学习计划|weekly study/iu.test(title)
      const timer = /学习计时|学习时长|记录.*学习时间|study timer/iu.test(title)
      const completion = field(/^(?:完成标准|完成条件|definition of done)\s*[：:]?\s*(.+)/iu)
      const completionCriteria = completion ?? (weekly ? t('weekGoal') : reading ? t('readingCompletion') : timer ? t('timeCompletion')
        : t('draftCompletion').replace('{task}', () => title))
      const acceptance = field(/^(?:验收(?:条目|标准|方式)?|acceptance)\s*[：:]?\s*(.+)/iu)
        ?? (!completion && weekly ? t('weekCheck') : !completion && reading ? t('readingCheck') : !completion && timer ? t('timeCheck')
          : t('draftCheck').replace('{result}', () => completion || title))
      return {title, why:t('draftWhy'), completionCriteria, acceptance}
    }

    function draftLine(goal, draft, t) {
      const clean = value => value.trim().replace(/[\r\n\t]+/g, ' ')
      if (![goal,draft.title,draft.why,draft.completionCriteria,draft.acceptance].every(value => clean(value))) throw new Error(t('draftRequired'))
      const item = {
        title: clean(draft.title), why: clean(draft.why), completionCriteria: clean(draft.completionCriteria),
        acceptanceCriteria: [{id:'C1',method:'user',required:true,text:clean(draft.acceptance)}],
      }
      const line = '/guide-mode draft ' + JSON.stringify({ goal:clean(goal), item })
      if (line.length > 4096) throw new Error(t('itemTooLong'))
      return line
    }

    function summaryStep(item) {
      if (['stale','needs-review'].includes(item.verification)) return 'summaryReview'
      if (item.status === 'verified') return 'summaryEnd'
      if (!item.executeAllowed) return 'summaryWait'
      if (!item.completionCriteria?.trim() || !item.acceptanceCriteria?.some(entry => entry.required !== false)) return 'summaryPlan'
      return item.status === 'done' ? 'summaryCheck' : 'summaryApply'
    }
    function acceptLine(project, id, criterionId, renew = false) {
      if (!Number.isSafeInteger(project?.version) || project.version < 1 || !/^[a-zA-Z][\w-]*$/.test(id)
        || !/^[a-zA-Z][\w-]*$/.test(criterionId)) return ''
      const entry = projectItem(project,id)?.acceptanceCriteria?.find(c => c.id === criterionId)
      if (entry?.method !== 'review' && entry?.method !== 'user') return ''
      return '/guide-mode accept ' + id + ' ' + criterionId + ' --version ' + project.version + ' --verify' + (entry.recorded && !renew ? ' --reuse' : '')
    }
    function accessLabel(info) {
      if (!info) return 'limitStatus'
      if (info.paused) return 'pausedTag'
      if (info.scope) return AUTH_LEVEL_KEYS[info.level] ?? 'limitStatus'
      return {discuss:'authDiscuss',plan:'authPlan',verify:'limitVerify',execute:'authExecute'}[info.mode] ?? 'limitStatus'
    }
    function accessNotes(info, version) {
      if (!info) return ['limitStatus']
      const notes = []
      if (Number.isSafeInteger(info.briefVersion) && Number.isSafeInteger(version) && info.briefVersion !== version) notes.push('limitStale')
      if (info.paused) notes.push('pausedTag')
      else if (!notes.length) notes.push(({discuss:'limitDiscuss',plan:'limitPlan',verify:'limitVerify',execute:'limitExecute'})[info.mode] ?? 'limitStatus')
      if (info.mode === 'discuss' && info.scope) notes.push('limitDelegated')
      if (info.mode === 'execute' && info.scope === 'execute' && !info.paused) notes.push('limitCheckpoint')
      return notes
    }
    function recoveryFor(message) {
      if (/GUIDE_RETRY_LIMIT/.test(message)) return 'recoverTests'
      if (/GUIDE_(?:AUTH_REQUIRED|DELEGATION_EXPIRED|TASK_SCOPE)/.test(message)) return 'recoverAuth'
      if (/GUIDE_CHECKPOINT_/.test(message)) return 'recoverCheck'
      if (/GUIDE_STALE_STATE/.test(message)) return 'recoverDraft'
      return ''
    }

    /** Build one editor payload from the panel form; validation stays local. */
    function editorPayload(editor, t) {
      if (editor === null) return null
      const title = String(editor.title ?? '').trim()
      if (title === '') throw new Error(t('itemNeedTitle'))
      const completion = String(editor.completion ?? '').trim()
      const original = Array.isArray(editor.originalAcceptance) ? editor.originalAcceptance : []
      const acceptanceCriteria = editor.rows.map(row => criterionValue(row,t))
      const item = {
        title,
        why: String(editor.why ?? '').trim() || '用户通过面板编辑工作项',
        acceptanceCriteria,
      }
      // revise_work_item rejects an empty completionCriteria; omitting it
      // preserves the existing value (and lets title-only edits work).
      if (completion !== '') item.completionCriteria = completion
      else if (editor.mode === 'add') item.completionCriteria = ''
      if (editor.mode === 'edit') item.id = editor.id
      return { op: editor.mode, item }
    }

    /** One-line note for a project probe that returned an error code. */
    function projectErrorNote(error, t) {
      if (error === 'GUIDE_STATE_TOO_LARGE') return t('projectTooLarge')
      if (error === 'GUIDE_STATE_UNREADABLE') return t('projectUnreadable')
      return t('projectInvalid')
    }

    /** This session's guide threads: local records + catalog + summary fallback. */
    function threadsOf(records, list, sessionId) {
      const byId = new Map()
      for (const [id, record] of Object.entries(records)) {
        if (record === null || typeof record !== 'object') continue
        if (record.parentSessionId !== sessionId) continue
        byId.set(id, {
          id,
          label: typeof record.label === 'string' ? record.label : '',
          createdAt: Number(record.createdAt) || 0,
        })
      }
      const raw = list?.projectionsBySession?.[sessionId]?.values?.subagentCatalog
      const entries = Array.isArray(raw) ? raw : EMPTY_ENTRIES
      for (const entry of entries) {
        if (entry === null || typeof entry !== 'object') continue
        const label = typeof entry.label === 'string' ? entry.label : ''
        if (!label.startsWith(LABEL_PREFIX)) continue
        const previous = byId.get(entry.id)
        byId.set(entry.id, {
          id: entry.id,
          label,
          createdAt: Number(entry.createdAt) || previous?.createdAt || 0,
        })
      }
      // Fallback for hosts that do not publish the parent catalog: the child
      // is still a durable subagent row of this session, and the host pinned
      // its title to the same label.
      for (const summary of Object.values(list?.byId ?? {})) {
        if (summary === null || typeof summary !== 'object') continue
        if (summary.origin !== 'subagent' || summary.parentId !== sessionId) continue
        if (typeof summary.displayTitle !== 'string' || !summary.displayTitle.startsWith(LABEL_PREFIX)) continue
        if (byId.has(summary.id)) continue
        byId.set(summary.id, { id: summary.id, label: summary.displayTitle, createdAt: 0 })
      }
      return [...byId.values()].sort((left, right) => right.createdAt - left.createdAt)
    }

    /**
     * The main session of one parent chain. Mirrors the official sidebar's
     * rootAncestor(): an unknown/hydrating start degrades to itself, and a
     * broken chain also falls back to the current session rather than guessing.
     */
    function rootAncestor(byId, sessionId) {
      if (sessionId === undefined) return undefined
      const start = byId?.[sessionId]
      if (start === undefined) return sessionId
      const seen = new Set()
      let current = start
      while (current?.origin === 'subagent' && current.parentId !== undefined && !seen.has(current.id)) {
        seen.add(current.id)
        const parent = byId?.[current.parentId]
        if (parent === undefined) return sessionId
        current = parent
      }
      return current?.id ?? sessionId
    }

    /**
     * Q7 C: the task-page section keeps this chat's guides and adds the
     * remaining guides under the same root session. The current session is
     * excluded from the root group (a guide's own page must not list itself),
     * and the same row never appears twice.
     */
    function sectionThreadGroups(records, list, sessionId) {
      const current = threadsOf(records, list, sessionId).map(thread => ({ ...thread, seat: sessionId }))
      const rootId = rootAncestor(list?.byId, sessionId)
      if (rootId === undefined || rootId === sessionId) return { rootId, current, root: [] }
      const seen = new Set(current.map(thread => thread.id))
      seen.add(sessionId)
      const root = threadsOf(records, list, rootId)
        .filter(thread => !seen.has(thread.id))
        .map(thread => ({ ...thread, seat: rootId }))
      return { rootId, current, root }
    }

    // ── panel ────────────────────────────────────────────────────────────
    function GuidePanel({ ctx, sessionId: seatSessionId, scope, initialProject, initialQuestion, initialProposal, initialDelegateConfirm }) {
      const t = ctx.locale.bind(NS)
      // Native right-sidebar tab bodies receive the seat session as a standard
      // prop; `scope` stays supported for the old better-sidebar mount.
      const sessionId = seatSessionId ?? (scope && scope.sessionId)
      const list = useSessionList(ctx)
      const archivedIds = useArchivedSessionIds(ctx)
      const inputRef = React.useRef(null)
      const draftRef = React.useRef('')
      const debugRef = React.useRef(null)
      const [preview, setPreview] = React.useState(null)
      const [explanation, setExplanation] = React.useState('together')
      const [acceptTarget, setAcceptTarget] = React.useState('')
      const [acceptResult, setAcceptResult] = React.useState(null)
      const wizardGoalRef = React.useRef(null)
      const [busy, setBusy] = React.useState(null)
      const [note, setNote] = React.useState('')
      const [hostReady, setHostReady] = React.useState(null)
      const [capNote, setCapNote] = React.useState('')
      const [panelSupported, setPanelSupported] = React.useState(null)
      const [stateAttempt, setStateAttempt] = React.useState(0)
      const [stateFailed, setStateFailed] = React.useState(false)
      const [goalNote, setGoalNote] = React.useState('')
      const [shieldNote, setShieldNote] = React.useState('')
      const [modelNote, setModelNote] = React.useState('')
      const [sidebarNote, setSidebarNote] = React.useState('')
      // W1 authorization entry: the project summary comes from the read-only
      // host probe. `initialProject` is the render-test seed (production
      // omits it and the mount effect fetches); no UI state below ever claims
      // a grant succeeded — only the command event can say that.
      const [projectSeat, setProjectSeat] = React.useState({sessionId, value:initialProject ?? null})
      const project = projectSeat.sessionId === sessionId ? projectSeat.value : null
      const projectRequest = React.useRef(0)
      const [question, setQuestion] = React.useState(initialQuestion ?? null)
      const [runtimes, setRuntimes] = React.useState({})
      const [proposal, setProposal] = React.useState(initialProposal ?? null)
      const [dismissedProposalId, setDismissedProposalId] = React.useState(null)
      const askInputRef = React.useRef(null)
      const [selectedItemId, setSelectedItemId] = React.useState(null)
      const [confirm, setConfirm] = React.useState(null)
      // W1 delegate: the only UI state is the inline execute-scope
      // confirmation. It holds `{ scope, id }` for display, never a grant;
      // only the host command event can establish or revoke a delegation.
      // `initialDelegateConfirm` is the render-test seed (production omits it).
      const [delegateConfirm, setDelegateConfirm] = React.useState(initialDelegateConfirm ?? null)
      // W2 editor is a local draft. The project is written only by the
      // `item apply` user command below; this state is never an authority.
      const [itemEditor, setItemEditor] = React.useState(null)
      const [itemPreview, setItemPreview] = React.useState(null)
      const [records, setRecords] = React.useState(loadRecords)
      const [, setLegacyRevision] = React.useState(0)
      const [legacyNote, setLegacyNote] = React.useState('')
      const oldTabs = legacyTabs(serviceOf(ctx, 'sidebarRight'), sessionId)
      React.useEffect(() => {
        const right = serviceOf(ctx, 'sidebarRight')
        return right?.openTabs?.subscribe?.(() => setLegacyRevision(value => value + 1))
      }, [sessionId])
      const cleanOldTabs = async () => {
        const result = await cleanLegacyTabs(serviceOf(ctx, 'sidebarRight'), sessionId)
        setLegacyNote(result.failed ? t('legacyCleanFailed') : '')
        setLegacyRevision(value => value + 1)
      }

      // Read-only project probe: the first-run wizard and the authorization
      // card both depend on it. A host that has not loaded the project route
      // yet (or is still rebuilding) must not break the rest of the panel.
      const refreshProject = async () => {
        if (typeof sessionId !== 'string' || sessionId === '') return
        const request = ++projectRequest.current
        try {
          const value = await callHost(ctx, 'project', { sessionId }, t)
          if (request === projectRequest.current) {
            setProjectSeat({ sessionId, value:value !== null && typeof value === 'object' ? value : null })
          }
        } catch {
          if (request === projectRequest.current) setProjectSeat({ sessionId, value:null })
        }
      }

      React.useEffect(() => {
        void refreshProject()
        return () => { projectRequest.current++ }
      }, [sessionId, hostReady])
      React.useEffect(() => {
        if (project !== null || !sessionId) return
        const timers = [800, 2400, 6000, 12000].map(delay => setTimeout(() => void refreshProject(), delay))
        return () => timers.forEach(clearTimeout)
      }, [sessionId, project === null])

      // Probe the host half once per mount. A stale bundle answers the SPA
      // fallback (405 for any non-GET), so the banner names the real fix
      // instead of letting the user discover it on the first question.
      React.useEffect(() => {
        let cancelled = false
        callHost(ctx, 'ping', {}, t)
          .then(() => {
            if (!cancelled) setHostReady(true)
          })
          .catch(() => {
            if (!cancelled) setHostReady(false)
          })
        return () => {
          cancelled = true
        }
      }, [])

      React.useEffect(() => {
        let cancelled = false
        const off = ctx.inject(['guideSidebarAdapter'], host => {
          const service = host.get('guideSidebarAdapter')
          const update = () => { if (!cancelled) setSidebarNote(service?.getState?.().mode === 'native' ? t('sidebarNative') : '') }
          update()
          return service?.subscribe?.(update)
        })
        return () => {
          cancelled = true
          // ctx.inject returns a Cordis fiber, not a disposer; without this
          // every remount leaves a second adapter subscription behind.
          if (typeof off === 'function') off()
          else if (typeof off?.dispose === 'function') off.dispose()
        }
      }, [])

      // Display compatibility; the service owns the live per-pool budget.
      React.useEffect(() => {
        let cancelled = false
        callHost(ctx, 'state', { sessionId }, t)
          .then((value) => {
            if (cancelled || value === null || typeof value !== 'object') return
            setStateFailed(false)
            setGoalNote(value.goalAdapter?.mode === 'native' ? t('goalNative')
              : value.goalAdapter?.mode === 'absent' ? t('goalAbsent') : '')
            setShieldNote(shieldNoteFor(value.settlementShield, t))
            setModelNote(modelNoteFor(value.modelProjection, t))
            setPanelSupported(value.panelCompat?.writable === true)
            const admission = value.admission
            setCapNote(!admission || ['unsupported', 'off', 'reconciling'].includes(admission.mode)
              ? t('capNote') : '')
          })
          .catch(() => {
            setStateFailed(true)
            setCapNote(t('capNote'))
          })
        return () => {
          cancelled = true
        }
      }, [sessionId, stateAttempt])

      // Restore the draft of the session this seat shows, and put it into the
      // (uncontrolled) field. A seat keeps its body mounted across tab
      // switches, so this runs again only when the session changes.
      React.useEffect(() => {
        const draft = loadDraft(sessionId)
        draftRef.current = draft
        if (inputRef.current !== null) inputRef.current.value = draft
      }, [sessionId])

      React.useEffect(() => {
        saveRecords(records)
      }, [records])

      // Optional field diagnostics: `window.__guideDebug = true` in the
      // console makes the panel print the native events the field actually
      // receives (focus is best-effort above, so this is the only way to
      // tell "no event reached the field" from "state never updated").
      React.useEffect(() => {
        const input = inputRef.current
        if (input === null) return undefined
        const print = (text) => {
          const line = debugRef.current
          if (line === null) return
          if (window.__guideDebug !== true) {
            line.style.display = 'none'
            return
          }
          line.style.display = 'block'
          line.textContent = text
        }
        const report = (type) => (event) => {
          print(`${type}${typeof event.key === 'string' ? ` key=${event.key}` : ''} active=${document.activeElement === input} value=${JSON.stringify(input.value)}`)
        }
        const handlers = {
          focus: report('focus'),
          blur: report('blur'),
          pointerdown: report('pointerdown'),
          keydown: report('keydown'),
          beforeinput: report('beforeinput'),
          input: report('input'),
          compositionstart: report('compositionstart'),
          compositionend: report('compositionend'),
        }
        for (const [type, handler] of Object.entries(handlers)) input.addEventListener(type, handler, true)
        return () => {
          for (const [type, handler] of Object.entries(handlers)) input.removeEventListener(type, handler, true)
        }
      }, [])

      const archived = React.useMemo(() => new Set(archivedIds), [archivedIds])

      const threads = React.useMemo(() => threadsOf(records, list, sessionId), [records, list, sessionId])

      // Sleeping threads stay visible; each row carries its own tag and wake action.
      const visibleThreads = threads

      const threadIdKey = visibleThreads.map(thread => thread.id).join(',')

      // W7: read-only runtime/status probe for the thread cards. It is separate
      // from the question probe because the card needs the level even when no
      // question is pending.
      React.useEffect(() => {
        if (threadIdKey === '') { setRuntimes({}); return undefined }
        let cancelled = false
        const childIds = threadIdKey.split(',')
        const load = async () => {
          try {
            const value = await callHost(ctx, 'runtime', { sessionId, childIds }, t)
            if (!cancelled) setRuntimes(value?.runtimes ?? {})
          } catch {}
        }
        void load()
        const timer = setInterval(() => { void load() }, 2500)
        return () => {
          cancelled = true
          clearInterval(timer)
        }
      }, [sessionId, threadIdKey])

      // W5-ASK: the guide model may be parked on a question. Poll even when no
      // thread is visible: a cold-started or restored child may be missing from
      // the list, while the host can still resolve the parent-scoped question.
      React.useEffect(() => {
        let cancelled = false
        const childIds = threadIdKey === '' ? [] : threadIdKey.split(',')
        const load = async () => {
          try {
            const value = await callHost(ctx, 'question', { sessionId, childIds }, t)
            if (!cancelled) setQuestion(value?.question ?? null)
          } catch {
            // A stale host half must not break the rest of the panel.
          }
        }
        void load()
        const timer = typeof window !== 'undefined' && typeof window.setInterval === 'function'
          ? window.setInterval(() => { void load() }, 1000)
          : null
        return () => {
          cancelled = true
          if (timer !== null && typeof window.clearInterval === 'function') window.clearInterval(timer)
        }
      }, [sessionId, threadIdKey])

      // W5-PROPOSE: recommendations change rarely, so this poll is slower than
      // the question card. A proposal is display data; sending it still goes
      // through sendGuideLine() and the real command event.
      React.useEffect(() => {
        if (threadIdKey === '') {
          setProposal(null)
          return undefined
        }
        let cancelled = false
        const childIds = threadIdKey.split(',')
        const load = async () => {
          try {
            const value = await callHost(ctx, 'proposal', { sessionId, childIds }, t)
            if (!cancelled) setProposal(value?.proposal ?? null)
          } catch {
            // Optional surface: a stale host half must not break the panel.
          }
        }
        void load()
        const timer = typeof window !== 'undefined' && typeof window.setInterval === 'function'
          ? window.setInterval(() => { void load() }, 5000)
          : null
        return () => {
          cancelled = true
          if (timer !== null && typeof window.clearInterval === 'function') window.clearInterval(timer)
        }
      }, [sessionId, threadIdKey])

      const flash = (text) => {
        setNote(text)
        window.setTimeout(() => setNote((current) => (current === text ? '' : current)), 2200)
      }

      const retryState = () => {
        setStateFailed(false)
        setCapNote('')
        setPanelSupported(null)
        setStateAttempt((value) => value + 1)
      }

      /**
       * Create one guide thread through the ONLY creator route and remember
       * it locally. Shared by the question field, the wizard and the
       * command-as-first-line fallback; it never claims a command result.
       */
      const startGuide = async (question) => {
        const value = await callHost(ctx, 'start', { sessionId, question, explanation }, t)
        const childId = value && value.childId
        if (typeof childId !== 'string' || childId === '') throw new Error(t('failed'))
        setRecords((current) => ({
          ...current,
          [childId]: {
            label: typeof value.label === 'string' ? value.label : `${LABEL_PREFIX}${question}`,
            createdAt: Date.now(),
            parentSessionId: sessionId,
          },
        }))
        // Better Sidebar opens its Tasks page 500 ms after the first child
        // appears. Let that background tab settle before revealing our answer.
        if (!visibleThreads.length && typeof window.setTimeout === 'function') {
          await new Promise(resolve => window.setTimeout(resolve, 800))
        }
        return { value, childId }
      }

      const start = async () => {
        if (panelSupported !== true) { setNote(t('compatibilityUnavailable')); return }
        const text = inputRef.current !== null ? inputRef.current.value.trim() : draftRef.current.trim()
        if (busy !== null) return
        if (text === '') {
          setNote(t('needQuestion'))
          try {
            inputRef.current?.focus()
          } catch {
            // A field that cannot be focused still shows the note above.
          }
          return
        }
        setBusy('start')
        setNote('')
        try {
          const { value, childId } = await startGuide(text)
          draftRef.current = ''
          saveDraft(sessionId, '')
          if (inputRef.current !== null) inputRef.current.value = ''
          // Non-blocking: a slow probe must never delay opening the new
          // thread; the card updates when the read lands.
          void refreshProject()
          const inSidebar = await openThread(ctx, sessionId, childId)
          if (!inSidebar) setNote(t('noThreadsSurface'))
          if (typeof value?.remainderError === 'string' && value.remainderError !== '') setNote(value.remainderError)
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        } finally {
          setBusy(null)
        }
      }

      const archive = async (thread) => {
        if (panelSupported !== true) { setNote(t('compatibilityUnavailable')); return }
        if (busy !== null) return
        const workspace = serviceOf(ctx, 'uiWorkspace')
        if (typeof workspace?.archiveSession !== 'function') {
          setNote(t('unavailable'))
          return
        }
        setBusy(`archive:${thread.id}`)
        setNote('')
        try {
          await workspace.archiveSession(thread.id, { stopActivity: true })
          closeThreadTab(ctx, sessionId, thread.id)
          void refreshProject()
          flash(t('archivedDone'))
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        } finally {
          setBusy(null)
        }
      }

      const unarchive = async (thread) => {
        if (panelSupported !== true) { setNote(t('compatibilityUnavailable')); return }
        if (busy !== null) return
        const workspace = serviceOf(ctx, 'uiWorkspace')
        if (typeof workspace?.unarchiveSession !== 'function') {
          setNote(t('unavailable'))
          return
        }
        setBusy(`archive:${thread.id}`)
        setNote('')
        try {
          await workspace.unarchiveSession(thread.id)
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        } finally {
          setBusy(null)
        }
      }

      const copy = (thread) => {
        if (!navigator.clipboard) return
        navigator.clipboard.writeText(thread.id)
          .then(() => flash(t('copied')))
          .catch(() => setNote(thread.id))
      }

      const open = async (thread) => {
        if (busy !== null) return
        setBusy(`open:${thread.id}`)
        try {
          await openThread(ctx, sessionId, thread.id)
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        } finally {
          setBusy(null)
        }
      }

      const legacy = () => {
        const workspace = serviceOf(ctx, 'uiWorkspace')
        if (typeof workspace?.startSession !== 'function') {
          setNote(t('unavailable'))
          return
        }
        try {
          workspace.startSession(undefined, { agentPreset: 'guide' })
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        }
      }

      // ── W1: authorization entry + first-run wizard ──────────────────────
      // The card only previews/sends the EXISTING /guide-mode lines. Nothing
      // below stores a grant: the command event is the authority, and the
      // note shows the backend's own text.
      const projectItems = projectWorkItems(project)
      const selectedId = projectItem(project, selectedItemId) !== undefined
        ? selectedItemId
        : defaultProjectItemId(project)

      const openItemEditor = (mode) => {
        if (panelSupported !== true) { setNote(t('compatibilityUnavailable')); return }
        setNote('')
        setItemPreview(null)
        if (mode === 'edit') {
          const item = projectItem(project, selectedId)
          if (item === undefined) { setNote(t('itemNoItem')); return }
          setItemEditor({
            mode: 'edit', id: item.id, title: item.title, why: item.why ?? '',
            completion: item.completionCriteria ?? '', rows: criterionRows(item.acceptanceCriteria),
            originalAcceptance: Array.isArray(item.acceptanceCriteria) ? item.acceptanceCriteria : [],
            version: project.version,
          })
          return
        }
        setItemEditor({ mode: 'add', id: null, title: '', why: '', completion: '', version: project.version, rows: addCriterion({rows:[]}) })
      }

      const changeEditor = (field, value) => {
        setItemEditor(current => current === null ? current : { ...current, [field]: value })
        setItemPreview(null)
      }

      const previewItem = async () => {
        try {
          if (!Number.isSafeInteger(itemEditor.version) || itemEditor.version !== project?.version) throw new Error(t('recoverDraft'))
          const payload = editorPayload(itemEditor, t)
          if (payload === null) return
          const line = `/guide-mode item propose ${JSON.stringify({
            ...payload, expectedVersion: Number.isSafeInteger(project?.version) ? project.version : undefined,
          })}`
          if (line.length > 4 * 1024) { setNote(t('itemTooLong')); return }
          const outcome = await sendGuideLine(line)
          if (outcome?.ok !== true) {
            if (typeof outcome?.text === 'string' && outcome.text !== '') setNote(outcome.text)
            return
          }
          const match = /已生成工作项预览 ([0-9a-f-]{36})/u.exec(outcome.text ?? '')
          if (!match || !outcome.childId) { setNote(t('recoverDraft')); return }
          setItemPreview({ ...payload, proposalId: match[1], childId: outcome.childId })
          setNote(t('itemProposal'))
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        }
      }

      const applyItem = async () => {
        if (busy !== null || itemPreview === null || itemEditor === null) return
        if (itemEditor.version !== project?.version) { setNote(t('recoverDraft')); return }
        const body = { proposalId: itemPreview.proposalId }
        const line = `/guide-mode item apply ${JSON.stringify(body)}`
        if (line.length > 4 * 1024) { setNote(t('itemTooLong')); return }
        try {
          const outcome = await sendGuideLine(line, itemPreview.childId)
          if (outcome?.kind !== 'success') {
            setNote(outcome?.text || t('acceptPending'))
            return
          }
          setItemEditor(null)
          setItemPreview(null)
          await refreshProject()
          flash(t('itemSaved'))
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        } finally {
          setBusy(null)
        }
      }
      const actions = authorizationActions(project, selectedId)
      const delegations = delegateActions(project, selectedId)
      const executeAction = actions.find(action => action.action === 'execute')
      const executeReason = authReasonText(executeAction?.reasonCode, t)
      const delegateModel = delegateConfirm === null
        ? null
        : delegatePreview(project, delegateConfirm.id, delegateConfirm.scope)
      const projectNote = project !== null && typeof project.error === 'string' && project.error !== ''
        ? projectErrorNote(project.error, t)
        : ''

      /** The newest non-archived thread of this session, or undefined. */
      const newestThread = () => visibleThreads.find(thread => !archived.has(thread.id))

      /**
       * Deliver one existing command line. The newest non-archived thread of
       * this session receives it through the scoped command route; with no
       * thread, `/start` makes the command the first prompt line — the same
       * existing path the start field uses. Backend text/error is surfaced
       * verbatim; success is never inferred client-side.
       */
      const sendGuideLine = async (line, targetChildId, stayOnPanel = false) => {
        if (panelSupported !== true) { setNote(t('compatibilityUnavailable')); return { ok: false, text: t('compatibilityUnavailable') } }
        if (busy !== null || typeof line !== 'string' || line === '') return { ok: false, text: '' }
        const thread = typeof targetChildId === 'string' && targetChildId !== ''
          ? (visibleThreads.find(item => item.id === targetChildId) ?? { id: targetChildId })
          : newestThread()
        setBusy('command')
        setNote('')
        let outcome = { ok: false, kind: null, text: '', childId: null }
        try {
          let childId
          let notice = ''
          let kind = null
          if (thread !== undefined) {
            const value = await callHost(ctx, 'command', { sessionId, childId: thread.id, line }, t)
            childId = thread.id
            kind = typeof value?.kind === 'string' ? value.kind : null
            if (typeof value?.text === 'string' && value.text !== '') notice = value.text
            else if (value?.kind === 'queued') notice = t('authQueued')
            outcome = { ok: kind !== 'error', kind, text: notice, childId }
          } else {
            const started = await startGuide(line)
            childId = started.childId
            if (typeof started.value?.remainderError === 'string' && started.value.remainderError !== '') {
              notice = started.value.remainderError
            }
            outcome = { ok: notice === '', kind: started.value.commandKind, text: notice || started.value.commandText || '', childId }
          }
          // Keep the selected conversation and the expanded checks while recording results.
          if (stayOnPanel && kind !== 'queued') await refreshProject()
          else void refreshProject()
          const inSidebar = (stayOnPanel && kind !== 'queued') || await openThread(ctx, sessionId, childId)
          if (notice !== '') setNote(notice)
          else if (!inSidebar) setNote(t('noThreadsSurface'))
        } catch (error) {
          const message = String(error && error.message ? error.message : error)
          setNote(message)
          outcome = { ok: false, kind: 'error', text: message, childId: null }
        } finally {
          setBusy(null)
        }
        return outcome
      }

      /**
       * Open the standing-delegation thread of this main session, or create a
       * new guide thread seeded with the command.
       *
       * Uniqueness is a UI-level, per-parent rule (`findDelegateThread`): it
       * scans only the labels this parent already publishes, so another panel
       * or a longer truncated id is invisible to it. It exists to avoid a
       * second conversation for the same command, NOT as an authority or a
       * global registry — the host command event still decides whether the
       * delegation is created or refused.
       */
      const startDelegation = async (scope, itemId) => {
        if (panelSupported !== true) { setNote(t('compatibilityUnavailable')); return }
        if (busy !== null) return
        const line = delegateCommand(scope, itemId)
        if (line === '') { setNote(t('authReasonNoItem')); return }
        setBusy(`delegate:${scope}`)
        setNote('')
        try {
          const existing = findDelegateThread(visibleThreads.filter(thread => !archived.has(thread.id)), scope, itemId)
          if (existing !== undefined) {
            if (scope === 'execute') {
              const result = await callHost(ctx,'command',{sessionId,childId:existing.id,line},t)
              setNote(result?.text || t('authQueued'))
              await openThread(ctx,sessionId,existing.id)
              return
            }
            const inSidebar = await openThread(ctx, sessionId, existing.id)
            if (!inSidebar) setNote(t('noThreadsSurface'))
            else flash(t('authDelegateExisting'))
            return
          }
          // The ONLY creator path: the command is the new thread's first
          // prompt, so the host executes it instead of sending to the
          // currently focused thread.
          const started = await startGuide(line)
          let notice = ''
          if (typeof started.value?.remainderError === 'string' && started.value.remainderError !== '') {
            notice = started.value.remainderError
          }
          // Non-blocking: the command already returned; refresh the summary
          // without delaying the thread it is about to open.
          void refreshProject()
          const inSidebar = await openThread(ctx, sessionId, started.childId)
          if (notice !== '') setNote(notice)
          else if (!inSidebar) setNote(t('noThreadsSurface'))
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        } finally {
          setBusy(null)
        }
      }

      /**
       * Delegate click: plan/verify start a thread at once; execute first opens
       * the inline confirmation because it may modify code. Neither branch
       * stores a grant — only the command event can do that.
       */
      const chooseDelegation = (delegation) => {
        if (delegation.disabled || busy !== null) return
        if (typeof delegation.line !== 'string' || delegation.line === '') {
          setNote(authReasonText(delegation.reasonCode, t))
          return
        }
        setConfirm(null)
        if (delegation.confirm === true) {
          setDelegateConfirm({ scope: delegation.scope, id: delegation.id })
          return
        }
        setDelegateConfirm(null)
        void startDelegation(delegation.scope, delegation.id)
      }

      /** The inline execute confirmation was accepted. */
      const sendDelegationConfirmed = () => {
        if (delegateModel === null) { setDelegateConfirm(null); return }
        const { scope, id } = delegateModel
        setDelegateConfirm(null)
        void startDelegation(scope, id)
      }

      const wizardGoal = () => {
        const field = wizardGoalRef.current
        return field !== null && typeof field.value === 'string' ? field.value.trim() : ''
      }

      /** One-click first-run brief: the existing `/guide-mode setup <goal>` start. */
      const createBrief = async (preview = null) => {
        if (panelSupported !== true) { setNote(t('compatibilityUnavailable')); return }
        if (busy !== null) return
        const goal = wizardGoal()
        if (goal === '') { setNote(t('wizardNeedGoal')); return }
        setBusy('wizard')
        setNote('')
        try {
          const started = await startGuide(preview
            ? draftLine(goal, preview, t) + '\n' + t('draftPrompt')
            : '/guide-mode setup ' + goal.replace(/[\r\n]+/g,' '))
          let notice = ''
          if (typeof started.value?.remainderError === 'string' && started.value.remainderError !== '') {
            notice = started.value.remainderError
          }
          void refreshProject()
          const inSidebar = await openThread(ctx, sessionId, started.childId)
          if (notice !== '') setNote(notice)
          else if (!inSidebar) setNote(t('noThreadsSurface'))
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        } finally {
          setBusy(null)
        }
      }

      /** First-run "先讨论": a normal question in a new guide thread. */
      const discussFirst = async () => {
        if (panelSupported !== true) { setNote(t('compatibilityUnavailable')); return }
        if (busy !== null) return
        const goal = wizardGoal()
        if (goal === '') { setNote(t('wizardNeedGoal')); return }
        setBusy('wizard')
        setNote('')
        try {
          const { childId } = await startGuide(goal)
          void refreshProject()
          const inSidebar = await openThread(ctx, sessionId, childId)
          if (!inSidebar) setNote(t('noThreadsSurface'))
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        } finally {
          setBusy(null)
        }
      }

      React.useEffect(() => {
        setAcceptTarget('')
        setAcceptResult(null)
        setPreview(null)
        setItemEditor(null)
        setItemPreview(null)
        setSelectedItemId(null)
      }, [sessionId])
      const selectItem = (event) => {
        setAcceptResult(null)
        setItemEditor(null)
        setItemPreview(null)
        setSelectedItemId(event.target.value)
        setConfirm(null)
        setDelegateConfirm(null)
      }

      /**
       * discuss/pause send immediately; plan/execute only open the
       * confirmation card, the one new UI gate. The command stays the
       * authority — clicking a button never records a grant.
       */
      const chooseAction = (action) => {
        if (action.disabled || busy !== null) return
        setDelegateConfirm(null)
        if (action.confirm !== true) {
          setConfirm(null)
          void sendGuideLine(action.line)
          return
        }
        if (typeof action.line !== 'string' || action.line === '') {
          setNote(authReasonText(action.reasonCode, t))
          return
        }
        setConfirm({ mode: action.mode, id: selectedId })
      }

      const confirmModel = confirm === null ? null : confirmPreview(project, confirm.id, confirm.mode)
      const sendConfirmed = () => {
        if (confirmModel === null) { setConfirm(null); return }
        const line = confirmModel.line
        setConfirm(null)
        void sendGuideLine(line)
      }

      const answerQuestion = async (choiceId, customText, action = 'answer') => {
        if (question === null || busy !== null) return
        setBusy('ask')
        setNote('')
        try {
          const value = await callHost(ctx, 'answer', {
            sessionId,
            childId: question.childId,
            questionId: question.questionId,
            action,
            choiceId: choiceId ?? null,
            customText: customText ?? null,
          }, t)
          if (value?.ok !== true) {
            setNote(value?.code === 'GUIDE_ASK_STALE' ? t('askStale') : t('askUnavailable'))
          }
          setQuestion(null)
          if (askInputRef.current !== null) askInputRef.current.value = ''
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        } finally {
          setBusy(null)
        }
      }

      const questionCard = question === null ? null : h(
        'div',
        { style: row, 'data-guide-question': true },
        h('div', { style: sectionTitle }, t('askTitle')),
        h('p', { style: { ...hint, whiteSpace:'pre-wrap', overflowWrap:'anywhere' } }, question.question),
        h(
          'div',
          { style: rowActions },
          (Array.isArray(question.options) ? question.options : []).map(option => h(
            'button',
            {
              key: option.id,
              type: 'button',
              style: secondary,
              disabled: busy !== null,
              onClick: () => void answerQuestion(option.id, null),
              'data-guide-ask-option': option.id,
            },
            option.description ? `${option.label} — ${option.description}` : option.label,
          )),
        ),
        question.allowCustom === true
          ? h(
            'div',
            null,
            h('textarea', {
              ref: askInputRef,
              style: textarea,
              defaultValue: '',
              placeholder: question.customLabel || t('askCustomPlaceholder'),
              spellCheck: false,
            }),
            h('button', {
              type: 'button',
              style: secondary,
              disabled: busy !== null,
              onClick: () => {
                const text = askInputRef.current !== null && typeof askInputRef.current.value === 'string'
                  ? askInputRef.current.value.trim()
                  : ''
                if (text !== '') void answerQuestion(null, text)
              },
            }, t('askSubmit')),
          )
          : null,
        h('p', { style: hint }, question.kind === 'checkpoint' ? t('authDelegateHint') : t('askHint')),
        h(
          'div',
          { style: rowActions },
          h('button', {
            type: 'button',
            style: secondary,
            disabled: busy !== null,
            'data-guide-ask-action': question.kind === 'checkpoint' ? 'pause' : 'skip',
            onClick: () => void answerQuestion(null, null, question.kind === 'checkpoint' ? 'pause' : 'skip'),
          }, question.kind === 'checkpoint' ? t('authPauseExplain') : t('authSkipQuestion')),
        ),
      )

      const proposalLine = proposal === null ? ''
        : `${authorizationLine(proposal.action, proposal.workItemId)}${typeof proposal.task === 'string' && proposal.task !== '' ? ` ${proposal.task}` : ''}`
      const proposalActionLabel = proposal === null ? ''
        : proposal.action === 'execute' ? t('authExecute') : proposal.action === 'plan' ? t('authPlan') : t('authDiscuss')
      // A child may still have a recommendation from before a different child verified this item.
      const proposedItem = projectItem(project, proposal?.workItemId)
      const proposalCard = proposal === null || proposal.id === dismissedProposalId ||
        !proposedItem || ['verified','deferred'].includes(proposedItem.status) ||
        (proposal.action === 'execute' && !proposedItem.executeAllowed) ? null : h(
        'div',
        { style: row, 'data-guide-proposal': true },
        h('div', { style: sectionTitle }, t('proposeTitle')),
        h('p', { style: hint }, `${proposalActionLabel} ${proposal.workItemId} — ${proposal.reason}`),
        h('code', { style: { fontSize: 11, wordBreak: 'break-all' } }, proposalLine),
        h(
          'div',
          { style: rowActions },
          h('button', {
            type: 'button',
            style: secondary,
            disabled: busy !== null || proposalLine === '',
            onClick: () => {
              setDismissedProposalId(proposal.id)
              void sendGuideLine(proposalLine, proposal.childId)
            },
          }, t('proposeSend')),
          h('button', {
            type: 'button',
            style: secondary,
            disabled: busy !== null,
            onClick: () => setDismissedProposalId(proposal.id),
          }, t('proposeIgnore')),
        ),
        h('p', { style: hint }, t('proposeHint')),
      )

      const selected = projectItem(project, selectedId)
      const choices = visibleThreads.filter(thread => !archived.has(thread.id))
      const target = choices.find(thread => thread.id === acceptTarget) ?? choices[0]
      const recordCheck = async (entry, renew = false) => {
        const line = acceptLine(project, selectedId, entry.id, renew)
        if (!line || busy !== null) return
        setAcceptResult(null)
        const result = await sendGuideLine(line, target?.id, true)
        setAcceptResult({id:selectedId,text:result.text || t('acceptPending')})
      }
      const fieldStyle = {...textarea,minHeight:32,width:'100%',boxSizing:'border-box'}
      const checks = !selected?.acceptanceCriteria?.length ? null : h('details', {
        key:selectedId,style:{...hint,overflowWrap:'anywhere'},'data-guide-checks':true },
        h('summary',{style:{cursor:'pointer'}},t('acceptTitle')),
        h('p',null,t('acceptHint')),
        h('label',null,t('acceptThread'), choices.length ? h('select',{
          style:fieldStyle,value:target.id,onChange:e=>setAcceptTarget(e.target.value)
        },choices.map(thread=>h('option',{key:thread.id,value:thread.id},(thread.label || thread.id) + ' · ' + t(accessLabel(runtimes[thread.id]))))) : t('acceptNew')),
        selected.acceptanceCriteria.map(entry=>h('div',{key:entry.id,style:row},
          h('span',null,entry.id + ' · ' + t(criterionTypes[entry.check?.kind ?? entry.method] ?? 'itemAcceptance')),
          h('p',null,entry.text),
          entry.method === 'test' ? t('acceptTest') : selected.status === 'verified' && entry.recorded ? t('confirmed') : h('button',{
            type:'button', style:secondary, disabled:busy !== null || !acceptLine(project,selectedId,entry.id),
            'data-guide-accept':entry.id,onClick:()=>void recordCheck(entry)
          },entry.recorded ? t('reuse') : t('acceptAction')),
          entry.recorded && acceptResult?.id === selectedId && acceptResult.text.includes('原确认已失效')
            ? h('button',{type:'button',style:secondary,disabled:busy !== null,onClick:()=>void recordCheck(entry,true)},t('again')) : null)),
        target && selected.status !== 'verified' ? h('div',null,
          h('p',null,t('verifyInfo')),
          h('button',{type:'button',style:secondary,disabled:busy!==null,
            onClick:async()=>{
              const result = await sendGuideLine(delegateCommand('verify',selectedId),target.id,true)
              setAcceptResult({id:selectedId,text:result.text || t('acceptPending')})
            }},t('verifyHere'))) : null,
        acceptResult?.id === selectedId ? h('p',{role:'status'},acceptResult.text) : null)
      const updateRow = (id,patch) => changeEditor('rows',itemEditor.rows.map(c=>c.id === id ? {...c,...patch} : c))
      const wizardCard = project !== null && project.exists === false
        ? h(
          'div',
          { style: row, 'data-guide-wizard': true },
          h('div', { style: sectionTitle }, t('wizardTitle')),
          h('p', { style: hint }, t('wizardIntro')),
          h('p', { style: fieldLabel }, t('wizardGoalLabel')),
          h('textarea', {
            ref: wizardGoalRef, onChange:()=>setPreview(null),
            style: textarea,
            defaultValue: '',
            placeholder: t('wizardGoalPlaceholder'),
            spellCheck: false,
            'data-guide-wizard-goal': true,
          }),
          preview ? h('div',{style:row},
            Object.entries({title:'itemTitle',why:'itemWhy',completionCriteria:'itemCompletion',acceptance:'itemAcceptance'}).map(([key,label])=>
              h('label',{key,style:fieldLabel},t(label),h('textarea',{style:fieldStyle,value:preview[key],
                onChange:e=>setPreview({...preview,[key]:e.target.value})}))),
            h('div',{style:{display:'flex',gap:6,flexWrap:'wrap'}},
            h('button',{type:'button',style:{...primary,width:'auto',flex:1},disabled:busy !== null,onClick:()=>void createBrief(preview)},t('draftConfirm')),
            h('button',{type:'button',style:secondary,onClick:()=>setPreview(null)},t('itemCancel'))))
          : h('button',{type:'button',style:secondary,'data-guide-draft-preview-start':true,disabled:busy !== null,
            onClick:()=>wizardGoal() ? setPreview(firstDraft(wizardGoal(),t)) : setNote(t('wizardNeedGoal'))},t('draftStart')),
          preview ? null : h(
            'div',
            { style: rowActions },
            h('button', {
              type: 'button',
              style: busy === 'wizard' ? { ...primary, opacity: 0.6, cursor: 'default' } : primary,
              onClick: () => void createBrief(),
              disabled: busy !== null || panelSupported !== true,
              'data-guide-wizard-create': true,
            }, busy === 'wizard' ? t('wizardCreating') : t('wizardCreate')),
            h('button', {
              type: 'button',
              style: secondary,
              onClick: () => void discussFirst(),
              disabled: busy !== null || panelSupported !== true,
              'data-guide-wizard-discuss': true,
            }, t('wizardDiscuss')),
          ),
          h('p', { style: hint }, t('wizardHint')),
        )
        : null

      const authorizationCard = project !== null && project.exists === true && projectNote === ''
        ? h(
          'div',
          { style: row, 'data-guide-auth': true },
          h('div', { style: sectionTitle }, t('authTitle')),
          h('p', { style: hint }, t('authIntro')),
          h('div',{'data-guide-progress':true,style:hint},
            t('progress') + ' ' + projectItems.filter(x=>x.status==='verified').length + '/' + projectItems.length,
            h('button',{type:'button',style:secondary,onClick:()=>void refreshProject()},t('refreshBrief'))),
          Number.isSafeInteger(project.version)
            ? h('p', { style: hint, 'data-guide-brief-version': true }, `${t('authVersion')} v${project.version}`)
            : null,
          h('p', { style: fieldLabel }, t('authSelectLabel')),
          projectItems.length === 0
            ? h('p', { style: empty }, t('authNoItems'))
            : h(
              'select',
              {
                style: { ...textarea, minHeight: 0, padding: '4px 8px' },
                value: selectedId ?? '',
                onChange: selectItem,
                'data-guide-item-select': true,
              },
              projectItems.map(item => h(
                'option',
                { key: item.id, value: item.id },
                workItemOptionLabel(item, t),
              )),
            ),
          h('p', { style: hint, 'data-guide-auth-hint': true }, t('authSummaryHint')),
          h(
            'div',
            { style: rowActions },
            actions.map(action => h(
              'button',
              {
                key: action.action,
                type: 'button',
                style: secondary,
                onClick: () => chooseAction(action),
                disabled: action.disabled || busy !== null,
                'data-guide-action': action.action,
              },
              t(action.labelKey),
            )),
          ),
          h(
            'div',
            { style: rowActions, 'data-guide-item-editor-entry': true },
            h('button', {
              type: 'button', style: secondary, disabled: busy !== null || panelSupported !== true,
              onClick: () => openItemEditor('add'), 'data-guide-item-new': true,
            }, t('itemNew')),
            h('button', {
              type: 'button', style: secondary, disabled: busy !== null || panelSupported !== true || selectedId === null,
              onClick: () => openItemEditor('edit'), 'data-guide-item-edit': true,
            }, t('itemEdit')),
          ),
          selected ? h('p',{style:hint},t(summaryStep(selected))) : null,
          checks,
          itemEditor === null
            ? null
            : h(
              'div',
              { style: { ...row, gap: 6 }, 'data-guide-item-editor': itemEditor.mode },
              h('div', { style: sectionTitle }, itemEditor.mode === 'edit' ? t('itemEditTitle') : t('itemNewTitle')),
              h('p', { style: fieldLabel }, t('itemTitle')),
              h('input', {
                style: { ...textarea, minHeight: 0, padding: '4px 8px' },
                value: itemEditor.title,
                onChange: event => changeEditor('title', event.target.value),
                'data-guide-item-title': true,
              }),
              h('p', { style: fieldLabel }, t('itemWhy')),
              h('textarea', {
                style: { ...textarea, minHeight: 54 },
                value: itemEditor.why,
                onChange: event => changeEditor('why', event.target.value),
                'data-guide-item-why': true,
              }),
              h('p', { style: fieldLabel }, t('itemCompletion')),
              h('textarea', {
                style: { ...textarea, minHeight: 54 },
                value: itemEditor.completion,
                onChange: event => changeEditor('completion', event.target.value),
                'data-guide-item-completion': true,
              }),
              h('p', { style: fieldLabel }, t('itemAcceptance')),
              itemEditor.rows.map(entry=>h('div',{key:entry.id,style:row},
                h('label',{style:fieldLabel},entry.id,h('select',{style:fieldStyle,value:entry.type,
                  onChange:e=>updateRow(entry.id,{type:e.target.value,binding:''})},
                  Object.entries(criterionTypes).map(([key,label])=>h('option',{key,value:key},t(label))))),
                h('textarea',{style:fieldStyle,placeholder:t('criterionText'),value:entry.text,
                  onChange:e=>updateRow(entry.id,{text:e.target.value})}),
                entry.type.endsWith('-test') ? h('input',{style:fieldStyle,placeholder:t('criterionBinding'),value:entry.binding,
                  onChange:e=>updateRow(entry.id,{binding:e.target.value})}) : null,
                h('label',null,h('input',{type:'checkbox',checked:entry.required,
                  onChange:e=>updateRow(entry.id,{required:e.target.checked})}),t('criterionRequired')),
                h('button',{type:'button',style:secondary,onClick:()=>changeEditor('rows',itemEditor.rows.filter(c=>c.id!==entry.id))},t('criterionRemove')))),
              h('button',{type:'button',style:secondary,onClick:()=>changeEditor('rows',addCriterion(itemEditor))},t('criterionAdd')),
              h('p', { style: hint }, t('itemAcceptanceHint')),
              itemEditor.mode === 'edit' ? h('p', { role: 'status', style: warn }, t('itemInvalidation')) : null,
              itemPreview === null
                ? h('div', { style: rowActions },
                  h('button', {
                    type: 'button', style: primary, disabled: busy !== null || panelSupported !== true,
                    onClick: previewItem, 'data-guide-item-preview': true,
                  }, t('itemPreview')),
                  h('button', {
                    type: 'button', style: secondary, disabled: busy !== null || panelSupported !== true,
                    onClick: () => { setItemEditor(null); setItemPreview(null) },
                  }, t('itemCancel')),
                )
                : h('div', { style: { ...row, gap: 6 }, 'data-guide-item-confirm': true },
                  h('p', { style: hint }, `${t('itemProposal')} ${itemPreview.op} ${itemPreview.item.title}`),
                  itemEditor.mode === 'edit' ? h('p', { role: 'status', style: warn }, t('itemInvalidation')) : null,
                  h('div', { style: rowActions },
                    h('button', {
                      type: 'button', style: primary, disabled: busy !== null || panelSupported !== true,
                      onClick: applyItem, 'data-guide-item-apply': true,
                    }, t('itemConfirm')),
                    h('button', {
                      type: 'button', style: secondary, disabled: busy !== null || panelSupported !== true,
                      onClick: () => { setItemPreview(null); setItemEditor(null) },
                    }, t('itemCancel')),
                  ),
                ),
            ),
          executeReason === ''
            ? null
            : h('p', { style: hint, 'data-guide-auth-reason': true }, executeReason),
          // W1 delegate entry: each click opens a NEW guidance conversation
          // seeded with the exact delegate command (never a command into the
          // focused thread). Repeating a click for the same item+scope focuses
          // the thread this parent already has (see findDelegateThread).
          h(
            'div',
            { style: rowActions, 'data-guide-delegate-row': true },
            delegations.map(delegation => h(
              'button',
              {
                key: delegation.action,
                type: 'button',
                style: secondary,
                onClick: () => chooseDelegation(delegation),
                disabled: delegation.disabled || busy !== null,
                // The tooltip is the exact command this click sends; when the
                // action is disabled it carries the reason instead.
                title: delegation.reasonCode === 'verified' || delegation.reasonCode === 'deferred'
                  ? authReasonText(delegation.reasonCode, t)
                  : delegation.line === '' ? undefined : delegation.line,
                'data-guide-delegate': delegation.scope,
                ...(delegation.reasonCode === 'verified' || delegation.reasonCode === 'deferred'
                  ? { 'data-guide-delegate-reason': delegation.reasonCode } : {}),
              },
              delegation.scope === 'execute' && findDelegateThread(choices,'execute',selectedId)
                ? t('renew') : t(delegation.labelKey),
            )),
          ),
          (() => {
            const blocked = delegations.find(delegation =>
              delegation.reasonCode === 'verified' || delegation.reasonCode === 'deferred')
            return blocked === undefined ? null : h('p', {
              style: hint, role: 'status', 'data-guide-delegate-reason-text': true,
            }, authReasonText(blocked.reasonCode, t))
          })(),
          h('p', { style: hint, 'data-guide-delegate-hint': true }, t('authDelegateHint')),
          delegateModel === null
            ? null
            : h(
              'div',
              { style: { ...row, gap: 6 }, 'data-guide-delegate-confirm': delegateModel.scope },
              h('div', { style: sectionTitle }, t('authDelegateConfirmTitle')),
              h('p', { style: hint }, `${t('authConfirmItem')}：${delegateModel.id} ${delegateModel.title}`),
              h('p', { style: hint }, `${t('authConfirmLine')}：`),
              h('code', { style: { fontSize: 11, wordBreak: 'break-all' } }, delegateModel.line),
              h('p', { role: 'alert', style: warn }, t('authDelegateExecuteWarn')),
              h(
                'div',
                { style: rowActions },
                h('button', {
                  type: 'button',
                  style: primary,
                  onClick: sendDelegationConfirmed,
                  disabled: busy !== null,
                  'data-guide-delegate-confirm-send': true,
                }, t('authDelegateConfirmSend')),
                h('button', {
                  type: 'button',
                  style: secondary,
                  onClick: () => setDelegateConfirm(null),
                  disabled: busy !== null,
                }, t('authCancel')),
              ),
            ),
          confirmModel === null
            ? null
            : h(
              'div',
              { style: { ...row, gap: 6 }, 'data-guide-confirm': true },
              h('div', { style: sectionTitle }, t('authConfirmTitle')),
              h('p', { style: hint }, `${t('authConfirmMode')}：${confirmModel.mode === 'execute' ? t('authExecute') : t('authPlan')}`),
              h('p', { style: hint }, `${t('authConfirmItem')}：${confirmModel.id} ${confirmModel.title}`),
              h('p', { style: hint }, `${t('authConfirmCriteria')}：${confirmModel.completionCriteria !== '' ? confirmModel.completionCriteria : t('authConfirmNoCriteria')}`),
              h('p', { style: hint }, `${t('authConfirmLine')}：`),
              h('code', { style: { fontSize: 11, wordBreak: 'break-all' } }, confirmModel.line),
              h(
                'div',
                { style: rowActions },
                h('button', {
                  type: 'button',
                  style: primary,
                  onClick: sendConfirmed,
                  disabled: busy !== null,
                  'data-guide-confirm-send': true,
                }, t('authConfirmSend')),
                h('button', {
                  type: 'button',
                  style: secondary,
                  onClick: () => setConfirm(null),
                  disabled: busy !== null,
                }, t('authCancel')),
              ),
            ),
        )
        : null

      const rows = visibleThreads.map((thread) => {
        const summary = list?.byId?.[thread.id]
        const running = summary?.running === true
        const isArchived = archived.has(thread.id)
        const archiving = busy === `archive:${thread.id}`
        const runtimeInfo = runtimes[thread.id]
        const level = runtimeInfo?.level ?? 1
        const waiting = runtimeInfo?.waiting === true
        const paused = runtimeInfo?.paused === true
        const rowStyle = {
          ...row,
          borderLeft: `3px solid ${paused ? 'var(--dsw-alias-state-error-primary, #dc2626)' : `color-mix(in srgb, rgb(${authLevelColor(level)}) 58%, var(--dsw-alias-border-l2))`}`,
          background: `color-mix(in srgb, rgb(${authLevelColor(level)}) ${level === 1 ? 4 : 7}%, var(--dsw-alias-bg-l1))`,
        }
        return h(
          'div',
          { key: thread.id, style: rowStyle, 'data-guide-level': level },
          h(
            'div',
            { style: rowHead },
            h('span', { style: dot(running, waiting, paused), 'aria-hidden': true }),
            h('span', { style: authLevelBadgeStyle(level) }, t(accessLabel(runtimeInfo))),
            h('div', { style: rowTitle }, threadTitle(thread.label, summary?.displayTitle, thread.id)),
          ),
          h(
            'div',
            { style: rowMeta },
            waiting ? h('span', null, t('waitingTag')) : null,
            paused ? h('span', null, t('pausedTag')) : null,
            Number.isSafeInteger(runtimeInfo?.briefVersion)
              ? h('span', { 'data-guide-brief-read': runtimeInfo.briefVersion }, `${t('briefReadTag')}${runtimeInfo.briefVersion}`)
              : null,
            running ? h('span', null, t('runningTag')) : null,
            isArchived ? h('span', null, t('sleepTag')) : null,
            h('span', null, formatTime(thread.createdAt)),
            h('span',{style:hint},accessNotes(runtimeInfo,project?.version).map(key=>t(key)).join(' · ')),
            !isArchived && runtimeInfo && (runtimeInfo.scope || ['execute','plan','verify'].includes(runtimeInfo.mode))
              ? h('button',{type:'button',style:secondary,disabled:running || busy !== null,
                onClick:()=>void sendGuideLine('/guide-mode discuss',thread.id)},t('revoke')) : null,
          ),
          h(
            'div',
            { style: rowActions },
            h(
              'button',
              {
                type: 'button',
                style: secondary,
                onClick: () => void open(thread),
              },
              isArchived ? t('reopen') : t('open'),
            ),
            isArchived
              ? h(
                'button',
                { type: 'button', style: secondary, onClick: () => void unarchive(thread), disabled: busy !== null || panelSupported !== true },
                archiving ? t('unarchiving') : t('unarchive'),
              )
              : h(
                'button',
                { type: 'button', style: secondary, onClick: () => void archive(thread), disabled: busy !== null || panelSupported !== true },
                archiving ? t('archiving') : t('archive'),
              ),
            h('button', { type: 'button', style: secondary, onClick: () => copy(thread) }, t('copyId')),
          ),
        )
      })

      return h(
        'div',
        { style: box },
        h('div', { style: heading }, t('title')),
        h('p', { style: intro }, t('intro')),
        hostReady === false ? h('p', { style: warn }, t('hostStaleBanner')) : null,
        oldTabs.length ? h('div', { role: 'status', style: warn, 'data-guide-legacy-layout': true },
          h('p', null, t('legacyLayout')),
          h('button', { type: 'button', style: secondary, onClick: () => void cleanOldTabs() }, t('cleanLegacy'))) : null,
        legacyNote ? h('p', { role: 'status', style: warn }, legacyNote) : null,
        panelSupported === false ? h('p', { role: 'status', style: warn }, t('compatibilityUnavailable')) : null,
        capNote === '' ? null : h('div', { style: { ...warn, display: 'flex', alignItems: 'center', gap: 8 }, 'data-guide-capacity': true },
          h('span', null, capNote),
          stateFailed ? h('button', { type: 'button', style: secondary, onClick: retryState }, t('retry')) : null),
        project === null || projectNote !== '' ? h('div', { role:'status', style:hint },
          h('p', { 'data-guide-project-error': projectNote !== '' || undefined }, projectNote || t('loadingBrief')),
          h('button',{ type:'button',style:secondary,onClick:()=>void refreshProject() },t('refreshBrief'))) : null,
        questionCard,
        proposalCard,
        h('div',{style:rowActions},['learn','together','brief'].map(key=>h('button',{
          type:'button',key,'data-guide-explanation':key,'aria-pressed':explanation===key,
          style:{...(explanation===key ? primary : secondary),width:'auto',flex:'1 0 auto'},onClick:()=>setExplanation(key)
        },t(key)))),
        wizardCard,
        authorizationCard,
        h('p', { style: fieldLabel }, t('questionLabel')),
        h('textarea', {
          ref: inputRef,
          style: textarea,
          defaultValue: '',
          placeholder: t('placeholder'),
          spellCheck: false,
          // Explicit focus on pointerdown: a pane-level drag/focus handler
          // that calls preventDefault() would otherwise keep the caret off
          // the field while clicks on buttons still work.
          onPointerDown: (event) => {
            try {
              event.currentTarget.focus()
            } catch {
              // Focus is best-effort; typing probes the field either way.
            }
          },
          onChange: (event) => {
            draftRef.current = event.target.value
            saveDraft(sessionId, event.target.value)
          },
          onKeyDown: (event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              void start()
            }
          },
        }),
        h(
          'button',
          {
            type: 'button',
            style: busy === 'start' ? { ...primary, opacity: 0.6, cursor: 'default' } : primary,
            onClick: () => void start(),
            disabled: busy !== null || panelSupported !== true,
          },
          busy === 'start' ? t('starting') : t('start'),
        ),
        h('p', { style: hint }, t('startHint')),
        h(
          'div',
          { style: sectionRow },
          h('div', { style: sectionTitle }, t('threads')),
          h('span', { style: count }, String(threads.length)),
        ),
        threads.length > 0 ? h('p', { style: hint }, t('composerHint')) : null,
        threads.length === 0 ? h('p', { style: empty }, t('empty')) : null,
        rows,
        goalNote ? h('p', { style: hint }, goalNote) : null,
        shieldNote ? h('p', { style: hint }, shieldNote) : null,
        modelNote ? h('p', { style: hint }, modelNote) : null,
        sidebarNote ? h('p', { style: hint }, sidebarNote) : null,
        note ? h('p', { style: status }, note, recoveryFor(note) ? ' ' + t(recoveryFor(note)) : '') : null,
        h('p', { ref: debugRef, style: { ...status, display: 'none', fontFamily: 'monospace' } }, ''),
        h('p', { style: hint }, t('closeHint')),
        h('button', { type: 'button', style: linkButton, onClick: legacy }, t('legacy')),
      )
    }

    /**
     * The Tasks-page section: this session's guide threads, with the same
     * open/wake actions as the panel. The host renders the heading and the
     * scrolling band; the section owns only the rows.
     */
    function GuideTaskSection({ ctx, scope }) {
      const t = ctx.locale.bind(NS)
      const sessionId = scope && scope.sessionId
      const list = useSessionList(ctx)
      const archivedIds = useArchivedSessionIds(ctx)
      const records = React.useMemo(loadRecords, [])
      const archived = React.useMemo(() => new Set(archivedIds), [archivedIds])
      const groups = React.useMemo(() => sectionThreadGroups(records, list, sessionId), [records, list, sessionId])
      const [busy, setBusy] = React.useState(null)
      const [note, setNote] = React.useState('')
      const [runtimes, setRuntimes] = React.useState({})

      const runtimeKey = React.useMemo(() => {
        const parts = []
        for (const [seat, threads] of [[sessionId, groups.current], [groups.rootId, groups.root]]) {
          if (typeof seat !== 'string' || seat === '') continue
          parts.push(`${seat}:${(threads ?? []).map(thread => thread.id).join(',')}`)
        }
        return parts.join('|')
      }, [groups, sessionId])

      React.useEffect(() => {
        if (runtimeKey === '') { setRuntimes({}); return undefined }
        let cancelled = false
        const seats = runtimeKey.split('|').map(part => part.split(':'))
        const load = async () => {
          const next = {}
          for (const [seat, ids] of seats) {
            const childIds = ids === '' ? [] : ids.split(',')
            if (childIds.length === 0) continue
            try {
              const value = await callHost(ctx, 'runtime', { sessionId: seat, childIds }, t)
              Object.assign(next, value?.runtimes ?? {})
            } catch {}
          }
          if (!cancelled) setRuntimes(next)
        }
        void load()
        const timer = setInterval(() => { void load() }, 2500)
        return () => {
          cancelled = true
          clearInterval(timer)
        }
      }, [ctx, t, runtimeKey])

      const open = async (thread) => {
        if (busy !== null) return
        setBusy(thread.id)
        setNote('')
        try {
          // Root-group rows carry their own parent; current-group rows use the
          // seat session. The address is what the native chat page consumes.
          await openThread(ctx, thread.seat ?? sessionId, thread.id)
        } catch (error) {
          setNote(String(error && error.message ? error.message : error))
        } finally {
          setBusy(null)
        }
      }

      const openPanel = () => {
        const right = serviceOf(ctx, 'sidebarRight')
        if (typeof right?.openTab !== 'function') return
        try {
          right.openTab(PANEL_KIND)
        } catch {
          // The panel is still reachable through the right Sidebar's + menu.
        }
      }

      const rowOf = (thread) => {
        const summary = list?.byId?.[thread.id]
        const running = summary?.running === true
        const sleeping = archived.has(thread.id)
        const runtimeInfo = runtimes[thread.id]
        const level = runtimeInfo?.level ?? 1
        const waiting = runtimeInfo?.waiting === true
        const paused = runtimeInfo?.paused === true
        return h(
          'div',
          {
            key: thread.id,
            style: {
              ...taskRow,
              borderLeft: `3px solid ${paused ? 'var(--dsw-alias-state-error-primary, #dc2626)' : `color-mix(in srgb, rgb(${authLevelColor(level)}) 58%, var(--dsw-alias-border-l2))`}`,
              paddingLeft: 6,
            },
            'data-guide-level': level,
          },
          h('span', { style: dot(running, waiting, paused), 'aria-hidden': true }),
          h('span', { style: authLevelBadgeStyle(level) }, t(accessLabel(runtimeInfo))),
          h('span', { style: taskTitle }, threadTitle(thread.label, summary?.displayTitle, thread.id)),
          waiting ? h('span', { style: taskMeta }, t('waitingTag')) : null,
          paused ? h('span', { style: taskMeta }, t('pausedTag')) : null,
          running ? h('span', { style: taskMeta }, t('runningTag')) : null,
          sleeping ? h('span', { style: taskMeta }, t('sleepTag')) : null,
          h(
            'button',
            {
              type: 'button',
              style: secondary,
              disabled: busy !== null,
              onClick: () => void open(thread),
            },
            busy === thread.id
              ? t('taskSectionOpening')
              : sleeping ? t('reopen') : t('open'),
          ),
        )
      }

      const currentRows = groups.current.map(rowOf)
      const rootRows = groups.root.map(rowOf)
      const hasCurrent = currentRows.length > 0
      const hasRoot = rootRows.length > 0
      const emptyKey = groups.rootId !== undefined && groups.rootId !== sessionId
        ? 'taskSectionEmptyTree'
        : 'taskSectionEmpty'

      return h(
        'div',
        { style: taskBox },
        !hasCurrent && !hasRoot ? h('p', { style: hint }, t(emptyKey)) : null,
        hasCurrent && hasRoot ? h('p', { style: groupHeading }, t('taskGroupCurrent')) : null,
        hasCurrent ? h('div', { style: taskList }, currentRows) : null,
        hasRoot ? h('p', { style: groupHeading }, t(hasCurrent ? 'taskGroupRoot' : 'taskGroupRootOnly')) : null,
        hasRoot ? h('div', { style: taskList }, rootRows) : null,
        h(
          'button',
          { type: 'button', style: linkButton, onClick: openPanel },
          t('taskSectionOpenPanel'),
        ),
        note ? h('p', { style: status }, note) : null,
      )
    }

    function Icon({ size = 16 }) {
      return h(
        'svg',
        { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', 'aria-hidden': true },
        h('circle', { cx: 12, cy: 12, r: 9, stroke: 'currentColor', strokeWidth: 1.8 }),
        h('path', { d: 'M15.8 8.2 13.9 13.9 8.2 15.8 10.1 10.1Z', fill: 'currentColor' }),
      )
    }

    function clientCompatibility(ctx) {
      const missing = []
      for (const [key, methods] of Object.entries({ sidebarRightTabs: ['register', 'get'], slots: ['inject', 'register'],
        sidebarRight: ['tabsIn', 'openResource'], uiWorkspace: ['openSession'] })) {
        for (const method of methods) if (typeof serviceOf(ctx, key)?.[method] !== 'function') missing.push(`${key}.${method}`)
      }
      const list = serviceOf(ctx, 'sessions')?.list
      if (typeof list?.getSnapshot !== 'function' || typeof list?.subscribe !== 'function') missing.push('sessions.list')
      if (typeof serviceOf(ctx, 'uiWorkspace')?.selection?.getSnapshot !== 'function') missing.push('uiWorkspace.selection')
      const inventory = serviceOf(ctx, 'sidebarRight')?.openTabs
      if (typeof inventory?.getSnapshot !== 'function' || typeof inventory?.subscribe !== 'function') missing.push('sidebarRight.openTabs')
      return { mode: missing.length ? 'unsupported' : 'ready', missing }
    }

    return {
      inject: ['uiWorkspace', 'sessions', 'sidebarRight', 'locale'],
      apply(ctx) {
        const compatibility = clientCompatibility(ctx)
        ctx.provide?.('guidePanelClientCompatibility', { getState: () => compatibility })
        if (compatibility.mode !== 'ready') {
          console.warn('[guide-panel] unsupported client contract', compatibility.missing)
          return
        }
        const offZh = ctx.locale.register(NS, 'zh', zh)
        const offEn = ctx.locale.register(NS, 'en', en)
        // Native right-sidebar registration: the panel is its OWN tab type
        // (kind `guide-panel`), so it coexists with the host's start page and
        // with better-sidebar's own kinds. See PANEL_KIND above: reusing the
        // built-in `guide` kind would shadow the start page.
        const offNative = ctx.inject(['sidebarRightTabs', 'slots'], (host) => {
          const cleanups = []
          try {
            cleanups.push(host.sidebarRightTabs.register({
              id: PANEL_TAB_ID,
              kind: PANEL_KIND,
              // Extension band: our kind never shadows a built-in tab type.
              priority: 'extension',
              title: () => host.locale.bind(NS)('title'),
              guide: [{
                id: PANEL_TAB_ID,
                order: 40,
                title: () => host.locale.bind(NS)('title'),
                description: () => host.locale.bind(NS)('description'),
              }],
            }))
            cleanups.push(host.slots.inject('sidebar.right.pane.tab', () => host.slots.register(
              { name: 'sidebar.right.pane.tab', key: PANEL_TAB_ID, locale: NS },
              (props) => h(GuidePanel, { ...props, ctx: host }),
            )))
          } catch (error) {
            // A partial registration is worse than none: report and unwind.
            for (const cleanup of cleanups.splice(0).reverse()) {
              try { cleanup() } catch {}
            }
            if (typeof console !== 'undefined') console.error('[guide-panel] native sidebar registration failed', error)
            return
          }
          return () => {
            for (const cleanup of cleanups.splice(0).reverse()) {
              try { cleanup() } catch {}
            }
          }
        })
        // Prefer the independent adapter once active; keep the old seam only
        // as a migration fallback. Exactly one face owns our contributions.
        let adapterFace, legacyFace, attachedFace, offAdapterState
        let taskCleanups = [], refreshingTasks = false
        const refreshTasks = () => {
          if (refreshingTasks) return
          const preferred = adapterFace?.getState?.().mode === 'active' ? adapterFace : legacyFace
          const sidebar = typeof preferred?.registerTaskFilter === 'function'
            && typeof preferred?.registerTaskSection === 'function' ? preferred : undefined
          if (sidebar === attachedFace) return
          refreshingTasks = true
          for (const cleanup of taskCleanups.splice(0).reverse()) { try { cleanup() } catch {} }
          attachedFace = sidebar
          if (!sidebar) { refreshingTasks = false; return }
          try {
            taskCleanups.push(sidebar.registerTaskFilter((entry, summary) => {
              const label = entry?.label ?? summary?.displayTitle ?? ''
              return typeof label === 'string' && label.startsWith(LABEL_PREFIX)
            }))
            taskCleanups.push(sidebar.registerTaskSection({
              id: 'guide:threads',
              title: () => ctx.locale.bind(NS)('taskSectionTitle'),
              order: 10,
              component: (props) => h(GuideTaskSection, { ...props, ctx }),
            }))
          } catch (error) {
            for (const cleanup of taskCleanups.splice(0).reverse()) {
              try { cleanup() } catch {}
            }
            if (typeof console !== 'undefined') console.warn('[guide-panel] task page integration unavailable', error)
            attachedFace = undefined
          }
          refreshingTasks = false
        }
        const offTask = ctx.inject(['betterSidebar'], host => {
          legacyFace = host.get('betterSidebar'); refreshTasks()
          return () => { legacyFace = undefined; refreshTasks() }
        })
        const offTaskAdapter = ctx.inject(['guideSidebarAdapter'], host => {
          adapterFace = host.get('guideSidebarAdapter')
          if (typeof adapterFace?.subscribe !== 'function') return
          offAdapterState = adapterFace.subscribe(refreshTasks)
          refreshTasks()
          return () => {
            offAdapterState?.(); adapterFace = undefined; refreshTasks()
          }
        })
        ctx.effect(() => () => {
          if (typeof offNative === 'function') {
            try { offNative() } catch {}
          }
          if (typeof offTask === 'function') {
            try { offTask() } catch {}
          }
          if (typeof offTaskAdapter === 'function') { try { offTaskAdapter() } catch {} }
          for (const cleanup of taskCleanups.splice(0).reverse()) { try { cleanup() } catch {} }
          offZh()
          offEn()
        })


      },
      // Pure scheduling and authorization models, exposed for tests only (no host access).
      __internals: { clientCompatibility, resourceChild, threadOpen, isLegacyGuideTab, legacyTabs, cleanLegacyTabs, rootAncestor, sectionThreadGroups, shieldNoteFor, modelNoteFor, authorizationLine, authorizationActions, confirmPreview, delegateCommand, delegateActions, delegatePreview, findDelegateThread, defaultProjectItemId, projectErrorNote, workItemOptionLabel, criterionRows, addCriterion, criterionValue, firstDraft, draftLine, acceptLine, summaryStep, accessLabel, accessNotes, recoveryFor, editorPayload },
    }
  },
})
