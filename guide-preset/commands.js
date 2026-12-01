/** Human command, outside the model tool surface, is the authorization origin. */
import { taskDigest } from './runtime.js'
import { rememberState } from './state-block.js'
import { workspaceDigest } from './integrations.js'

export function registerGuideCommand(ctx, { store, cache, runtime, createUserMessage }) {
  ctx.commands?.register({
    name: 'guide-mode', description: 'setup 目标 | migrate | add 工作包标题 | resume W1 | discuss | plan W1 [任务] | execute W1 [任务] | pause | accept W1 [C2,C3]',
    input: { hint: 'discuss' },
    async handler(invocation) {
      const exec = { agent: invocation.agent, signal: invocation.signal }
      const input = invocation.rawInput.trim()
      const parsed = /^(\S+)(?:\s+(\S+))?(?:\s+([\s\S]*))?$/.exec(input)
      const mode = parsed?.[1] ?? 'discuss', id = parsed?.[2], task = parsed?.[3]?.trim() ?? ''
      try {
        if (mode === 'setup') {
          const goal = invocation.rawInput.trim().replace(/^setup\s*/, '').trim()
          if (!goal) throw new Error('用法：/guide-mode setup 你要实现的目标')
          const created = await store.create(exec, { goal })
          await runtime.record(exec, state => ({ ...state, mode: 'discuss', grant: null, phase: 'aligning', paused: false, reason: '' }))
          rememberState(cache, exec, created.state)
          return { kind: 'success', text: `已${created.created ? '创建' : '读取'}项目简报；当前仍是讨论模式。请让指导先整理 W1 的目标与完成标准，再发送 /guide-mode plan W1 授权规划。` }
        }
        if (mode === 'migrate') {
          if (id) throw new Error('用法：/guide-mode migrate')
          const record = await store.ensureCurrent(exec)
          if (!record.exists) throw new Error('没有可迁移的项目')
          rememberState(cache, exec, record.state)
          return { kind: 'success', text: '项目已使用 schema 2；旧格式首次落盘前已备份，历史授权没有恢复。' }
        }
        if (mode === 'add') {
          const title = input.replace(/^add\s*/, '').trim()
          if (!title) throw new Error('用法：/guide-mode add 工作包标题')
          const result = await store.update(exec, { action: 'add_work_item', userApproved: true, payload: { title, why: '用户通过宿主命令新增项目工作包' } })
          await runtime.record(exec, state => ({ ...state, mode: 'discuss', grant: null, phase: 'aligning' }))
          rememberState(cache, exec, result.state)
          return { kind: 'success', text: `已建立 ${result.state.workItems.at(-1).id}，仍未授权执行；先明确完成标准。` }
        }
        if (mode === 'resume') {
          const record = await store.ensureCurrent(exec)
          const item = record.state?.workItems.find(entry => entry.id === id)
          if (!item || task || item.status !== 'deferred') throw new Error('resume W1 仅恢复用户暂缓的工作项；不会跳过阻塞条件')
          const result = await store.update(exec, { action: 'set_status', expectedVersion: record.state.version,
            payload: { id, status: 'doing', note: `${item.note ?? ''}；用户通过 /guide-mode resume 恢复` } })
          await runtime.record(exec, state => ({ ...state, mode: 'discuss', phase: 'aligning', paused: false, grant: null, reason: '' }))
          rememberState(cache, exec, result.state)
          return { kind: 'success', text: `已恢复 ${id}，尚未授予执行权限。` }
        }
        if (mode === 'discuss' || mode === 'pause') {
          if (id) throw new Error(`/guide-mode ${mode} 不接受附加文字；请单独发送命令，再发送你的问题。当前权限未改变。`)
          await runtime.record(exec, state => ({ ...state, mode: 'discuss', phase: 'aligning', grant: null,
            paused: mode === 'pause', reason: mode === 'pause' ? '用户暂停' : '' }))
          return { kind: 'success', text: mode === 'pause' ? '已暂停指导执行；仍可读取和解释。' : '已切换为讨论：可以读取和解释，不能修改项目文件或执行命令。' }
        }
        if (!['plan', 'execute', 'accept'].includes(mode) || !id) throw new Error('用法：/guide-mode discuss，或 /guide-mode plan W1，或 /guide-mode execute W1，或 /guide-mode accept W1')
        let followup
        if (task && mode !== 'accept') {
          if (typeof invocation.agent.followup !== 'function') throw new Error('当前宿主不支持命令后续消息；请先单独发送授权命令，再另发任务。当前权限未改变。')
          const makeMessage = createUserMessage ?? (await import('@deepseek-ai/dsh-llm')).createUserMessage
          followup = makeMessage({ content: [{ type: 'text', text: task }], source: { kind: 'user' } })
        }
        // Invalid work-item commands must remain read-only, including legacy projects.
        const current = await store.read(exec)
        const cwd = exec.agent.session.header.cwd
        if (!current.exists) throw new Error(`当前目录没有指导项目：${cwd}\n请先选择正确的工作区；新项目可发送 /guide-mode setup 项目目标 建立草案。`)
        if (!current.state.workItems.some(entry => entry.id === id)) {
          const choices = current.state.workItems.slice(0, 12).map(entry => `${entry.id}：${entry.title}`).join('；') || '暂无工作项'
          throw new Error(`工作项 ${id} 不存在。\n当前目录：${cwd}\n当前工作项：${choices}${current.state.workItems.length > 12 ? '；…' : ''}\n请先核对工作区和编号，再发送指令。本次没有新增授权，也没有提交附带任务。`)
        }
        const record = await store.ensureCurrent(exec)
        const item = record.state.workItems.find(entry => entry.id === id)
        if (!item) throw new Error('项目在读取后发生变化，请重新核对工作项并发送指令。')
        const basis = taskDigest(record.state, id)
        if (mode === 'accept') {
          const manual = (item.acceptanceCriteria ?? []).filter(criterion => ['user', 'review'].includes(criterion.method))
          const criterionIds = task ? task.split(/[\s,，]+/).filter(Boolean) : manual.filter(criterion => criterion.required !== false).map(criterion => criterion.id)
          if (!criterionIds.length || criterionIds.some(criterionId => !manual.some(criterion => criterion.id === criterionId))) throw new Error('GUIDE_CONFIRMATION_SCOPE: 只能确认已定义的人工/审查条目；自动测试项必须实际运行检查。用法：accept W1 C2,C3')
          const receipt = {
            id: `user:${invocation.commandId}`, workItemId: id, taskDigest: basis, kind: 'confirmation',
            issuer: 'guide-v2', sessionId: exec.agent.session.header.id, evidenceEpoch: item.evidenceEpoch ?? 0, criterionIds,
            ok: true, at: new Date().toISOString(), ref: `用户通过 /guide-mode accept ${id} 确认当前完成标准`,
            snapshot: workspaceDigest(exec.agent.session.header.cwd),
          }
          await runtime.record(exec, state => ({ ...state, receipts: [...state.receipts.slice(-63), receipt] }))
          await store.update(exec, { action: 'record_check', payload: { id, ok: true, evidence: { kind: 'confirmation', ref: receipt.id, at: receipt.at,
            sessionId: receipt.sessionId, criterionIds, evidenceEpoch: receipt.evidenceEpoch } } })
          return { kind: 'success', text: `已记录 ${id} 的人工确认：${criterionIds.join('、')}。未替代任何自动测试项。` }
        }
        if (item.status === 'deferred') throw new Error('工作项已暂缓；请用户先 /guide-mode resume 工作项id')
        if (runtime.stateFor(exec.agent.session).lastCheck?.cleanupConfirmed === false) throw new Error('GUIDE_CHECK_CLEANUP: 上次进程清理未获确认；请先检查残留进程、重启宿主并在新会话继续，当前不授予新权限')
        if (mode === 'execute' && (item.status === 'blocked' || item.preconditions?.some(entry => entry.status !== 'met') || item.goalRelevance && item.goalRelevance !== 'current')) throw new Error('工作项阻塞、范围或前置条件未满足；可以先授权 plan 核查条件')
        await runtime.record(exec, state => ({ ...state, mode, phase: 'ready', paused: false, reason: '',
          grant: { workItemId: id, digest: basis, source: `command:${invocation.commandId}`, at: new Date().toISOString() },
          failures: { ...state.failures, [id]: 0 } }))
        rememberState(cache, exec, record.state)
        const message = mode === 'plan'
          ? `已授权为 ${id} 编写规划，允许修改 openspec/ 和 _bmad-output/；代码执行需切换 execute。`
          : `已授权执行 ${id}：${item.title}。任务范围内可修改工作区并执行命令；宿主沙箱和审批继续生效。`
        const budget = ' 本轮授权的功能失败次数从 0 开始；不会恢复旧的失效证据。'
        if (followup) {
          try { invocation.agent.followup(followup) }
          catch (error) { return { kind: 'error', text: `${message}${budget} 但后续任务提交失败：${error.message}。请另发任务文字，授权已生效。` } }
        }
        return { kind: 'success', text: `${message}${budget}${followup ? ' 附带任务已作为本会话的新消息提交。' : ' 如需开始工作，请再发送一条任务消息；此命令本身只切换权限。'}` }
      } catch (error) { return { kind: 'error', text: error.message } }
    },
  })
}
