/** guide_prepare: prepare a task and reuse a real skill from ctx.skills. */

import { defineTool } from '../define-tool.js'
import { buildCommand, classifySkill } from '../engine/index.js'
import { rememberState } from '../state-block.js'
import { SELECTED_BMAD } from '../runtime.js'
import { bmadContext } from './bmad-context.js'
import { handoffMessage } from '../project-view.js'

function taskFor(item, extra = '') {
  const lines = [
    `工作项 ${item.id}：${item.title}`,
    `为什么：${item.why}`,
    `完成标准：${item.completionCriteria ?? '尚未定义；先和用户确认'}`,
  ]
  if (item.outcome) lines.push(`做完能解决：${item.outcome}`)
  for (const criterion of item.acceptanceCriteria ?? []) lines.push(`验收 ${criterion.id}：${criterion.text}（${criterion.method}${criterion.required === false ? '，可选' : '，必需'}）`)
  if (item.changeRefs?.length) lines.push(`具体任务来源：OpenSpec ${item.changeRefs.join('、')}`)
  if (extra.trim() !== '') lines.push(`补充：${extra.trim()}`)
  lines.push('请先按技能方法执行；只在这个任务范围内行动，不要扩大范围。')
  return lines.join('\n')
}

function skillSummary(summary) {
  const result = { name: summary.name }
  if (typeof summary.description === 'string') result.description = summary.description
  if (typeof summary.path === 'string') result.path = summary.path
  if (summary.invocation !== undefined) result.invocation = summary.invocation
  return result
}

export function createPrepareTool(deps) {
  const { store, cache, ctx, runtime } = deps
  return defineTool({
    name: 'guide_prepare',
    description: [
      '为下一步准备任务或加载技能正文。从 ctx.skills 的实际目录取技能，不重写技能方法。',
      'action=handoff 直接生成只读交接消息，引用现有记录；不加载技能、不建文件、不启动会话、不转移权限。',
      '四个维度分开：availability（存在/启用）、permission（auto/consent/user）、fit（是否适合当前任务）、authorization（工作项是否授权）。',
      'auto 只代表允许自动加载；有副作用仍需工作项 authorization 的 write/execute。',
      'consent 是技能级同意，不能用任务授权代替：以宿主记录的用户 /技能名 调用为准，模型参数不授予权限。',
      'user 技能只生成 /name + 具体需求，用户自己发送；不能直接加载。',
      '用户发送 /name 后先记 requested；确认加载成功才记 loaded，失败记 failed。',
    ].join(''),
    parameters: {
      workItemId: { type: 'string', required: true, description: '当前工作项 id。' },
      skillName: { type: 'string', description: '技能名；省略则先返回可选技能。' },
      action: { type: 'string', enum: ['prepare', 'load', 'context', 'handoff'], required: true, description: 'prepare 准备任务；load 加载；context 准备 BMAD 专业上下文；handoff 只读生成接续消息，不建文件、不转移授权。' },
      resource: { type: 'string', enum: ['config', 'workflow', 'memory'] },
      path: { type: 'string' }, text: { type: 'string' }, entryType: { type: 'string', enum: ['decision', 'change', 'override', 'assumption', 'event'] },
      fit: { type: 'string', enum: ['recommended', 'possible', 'poor', 'unknown'], description: '当前任务适合度。' },
      sideEffect: { type: 'boolean', description: '任务是否有写/执行副作用；有副作用时检查 authorization.scope。' },
      context: { type: 'string', description: '可选：补充给技能的已知上下文。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          status: { type: 'string', required: true },
          task: { type: 'string' },
          command: { type: 'string' },
          criteria: { type: 'string' },
          skill: { type: 'object', additionalProperties: true },
          content: { type: 'string' },
          reason: { type: 'string' },
          message: { type: 'string' },
          available: { type: 'array', items: { type: 'object', additionalProperties: true } },
        },
      },
      render: (_args, value) => {
        if (value.status === 'handoff') return [{ type: 'text', text: value.task }]
        if (value.status === 'loaded') {
          return [{ type: 'text', text: `已加载技能 ${value.skill?.name}（${value.skill?.mode}）。\n\n${value.task ?? ''}\n\n${value.content ?? ''}` }]
        }
        if (value.status === 'prepared') {
          return [{ type: 'text', text: `${value.task ?? ''}\n\n${value.command ? `可粘贴命令：${value.command}\n` : ''}完成标准：${value.criteria ?? '未定义'}` }]
        }
        if (value.status === 'consent-required') {
          return [{ type: 'text', text: `此技能需要用户调用：请发送 /${value.skill?.name}。任务授权不能代替技能级同意，模型填 skillConsent 不生效。` }]
        }
        if (value.status === 'user-start-required') {
          return [{ type: 'text', text: `这个技能需要你自己发送命令启动：\n${value.command}\n\n发送后我会先记 requested，确认加载成功才记 loaded；失败会记 failed。` }]
        }
        return [{ type: 'text', text: value.message ?? value.reason ?? `状态：${value.status}` }]
      },
    },
    execute: async (args, exec) => {
      try {
        if (Object.keys(args).some(key => !['workItemId', 'skillName', 'action', 'fit', 'sideEffect', 'context', 'resource', 'path', 'text', 'entryType'].includes(key))) throw new Error('GUIDE_CONTRACT_CHANGED: 已删除技能授权参数；用户调用只看宿主记录')
        if (args.action === 'context') return await bmadContext(deps, args, exec)
        const record = await store.read(exec)
        if (!record.exists) return { status: 'missing', message: '没有项目简报；请用户先发送 /guide-mode setup 项目目标。' }
        const item = record.state.workItems.find((entry) => entry.id === args.workItemId)
        if (!item) return { status: 'missing', message: `工作项 ${args.workItemId} 不存在。` }
        if (args.action === 'handoff') {
          if (Object.keys(args).some(key => !['action', 'workItemId', 'context'].includes(key))) throw new Error('交接消息仅接受 workItemId 与可选 context，不加载技能或写文件')
          rememberState(cache, exec, record.state)
          return handoffMessage(record.state, item, await store.freshness(record, exec), deps.config.statePath, args.context)
        }
        const lookup = { cwd: record.cwd, scope: exec.agent, signal: exec.signal }
        let summaries = []
        try {
          summaries = await ctx.skills.list(lookup)
          summaries = summaries.filter(entry => !/^(bmad-|gds-)/.test(entry.name) || SELECTED_BMAD.includes(entry.name))
        } catch (error) {
          return { status: 'unavailable', message: `读取技能目录失败：${error.message}` }
        }
        const name = args.skillName ?? record.state.next?.skill?.name ?? undefined
        if (name === undefined || name === null || name === '') {
          return {
            status: 'skill-required',
            task: taskFor(item, args.context),
            available: summaries.slice(0, 12).map(skillSummary),
            message: '先选一个技能名，或直接按任务文本执行（skillName 省略）。',
          }
        }
        const summary = summaries.find((entry) => entry.name === name)
        const run = runtime.stateFor(exec.agent.session)
        const userStarted = run.userSkills.includes(name)
        const policy = classifySkill(summary ?? null, {
          fit: args.fit,
          authorization: run.grant?.workItemId === item.id ? { granted: true, scope: run.mode === 'execute' ? 'execute' : 'read' } : null,
          skillConsent: userStarted ? 'once' : 'none',
          userStarted,
          sideEffect: args.sideEffect === true,
        })
        const task = taskFor(item, args.context)
        const command = buildCommand(name, task)
        const criteria = item.completionCriteria ?? record.state.next?.criteria ?? ''
        const base = { task, command, criteria, skill: { ...skillSummary(summary ?? { name, description: '', invocation: {} }), ...policy } }
        if (policy.availability !== 'available') {
          return { status: 'unavailable', ...base, message: `技能 ${name} 不可用：${policy.reasons.join('；')}` }
        }
        if (policy.fit === 'poor') return { status: 'fit-poor', ...base, message: `技能 ${name} 不适合当前任务。` }
        if (args.action === 'prepare') {
          if (run.mode === 'discuss') return { status: 'prepared', ...base, persisted: false }
          const updated = await store.update(exec, {
            action: 'record_skill',
            payload: { workItemId: item.id, skill: name, phase: 'prepared', ref: task.slice(0, 200) },
            expectedVersion: record.state.version,
          })
          rememberState(cache, exec, updated.state)
          return { status: 'prepared', ...base }
        }
        if (policy.requiresUserStart && !userStarted) {
          return { status: 'user-start-required', ...base, message: '需要用户发送 /name；不能由指导直接加载。' }
        }
        if (policy.requiresConsent) {
          return { status: 'consent-required', ...base, message: '需要技能级同意；任务授权不能替代。' }
        }
        if (name.startsWith('bmad-') && !SELECTED_BMAD.includes(name)) return { status: 'blocked', ...base, message: '指导试点仅开放精选 BMAD 专业技能，自主构建请交给主会话。' }
        if ((name.startsWith('openspec-') && name !== 'openspec-explore') || SELECTED_BMAD.includes(name)) runtime.requireMode(exec, record.state, item.id, 'plan')
        const userStartedLoad = policy.requiresUserStart && userStarted
        if (!policy.canLoad && !userStartedLoad) return { status: 'blocked', ...base, message: policy.reasons.join('；') }
        let skill
        try {
          skill = await ctx.skills.get(name, lookup)
        } catch (error) {
          const updated = run.mode === 'discuss' ? { state: record.state } : await store.update(exec, {
            action: 'record_skill',
            payload: { workItemId: item.id, skill: name, phase: 'failed', note: `技能加载抛错：${error.message}` },
            expectedVersion: record.state.version,
          })
          rememberState(cache, exec, updated.state)
          return { status: 'failed', ...base, message: `技能 ${name} 加载失败：${error.code ?? error.message}；已记 failed，不记 loaded。` }
        }
        if (!skill || typeof skill.content !== 'string') {
          const updated = run.mode === 'discuss' ? { state: record.state } : await store.update(exec, {
            action: 'record_skill',
            payload: { workItemId: item.id, skill: name, phase: 'failed', note: '技能加载返回空' },
            expectedVersion: record.state.version,
          })
          rememberState(cache, exec, updated.state)
          return { status: 'failed', ...base, message: `技能 ${name} 加载失败；已记 failed，不记 loaded。` }
        }
        const updated = run.mode === 'discuss' ? { state: record.state } : await store.update(exec, {
          action: 'record_skill',
          payload: { workItemId: item.id, skill: name, phase: 'loaded', ref: skill.path },
          expectedVersion: record.state.version,
        })
        rememberState(cache, exec, updated.state)
        const bridge = name.startsWith('openspec-') ? '\n\n【DSH 指导接线】OpenSpec 命令通过 guide_openspec 调用，不调用裸 openspec shell。all_done 不等于功能已验证，须 guide_check + guide_verify。'
          : SELECTED_BMAD.includes(name) ? '\n\n【DSH 指导接线】只采用专业方法，具体任务保存在 openspec/。配置/工作流/记忆请用 guide_prepare(action=context, resource=config|workflow|memory)，这些上下文不是验收证据。本版不委派子代理。' : ''
        return { status: 'loaded', ...base, content: skill.content + bridge }
      } catch (error) {
        return { status: 'error', message: `${error.code ?? 'GUIDE_ERROR'}: ${error.message}` }
      }
    },
  })
}
