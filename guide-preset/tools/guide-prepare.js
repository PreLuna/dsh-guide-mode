/** guide_prepare: prepare a task and reuse a real skill from ctx.skills. */

import { defineTool } from '../define-tool.js'
import { buildCommand, classifySkill } from '../engine/index.js'
import { rememberState } from '../state-block.js'

function taskFor(item, extra = '') {
  const lines = [
    `工作项 ${item.id}：${item.title}`,
    `为什么：${item.why}`,
    `完成标准：${item.completionCriteria ?? '尚未定义；先和用户确认'}`,
  ]
  if (item.outcome) lines.push(`做完能解决：${item.outcome}`)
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
  const { store, cache, ctx } = deps
  return defineTool({
    name: 'guide_prepare',
    description: [
      '为下一步准备任务或加载技能正文。从 ctx.skills 的实际目录取技能，不重写技能方法。',
      '四个维度分开：availability（存在/启用）、permission（auto/consent/user）、fit（是否适合当前任务）、authorization（工作项是否授权）。',
      'auto 只代表允许自动加载；有副作用仍需工作项 authorization 的 write/execute。',
      'consent 是技能级同意，不能用任务授权代替：skillConsent=once|standing 才加载。',
      'user 技能只生成 /name + 具体需求，用户自己发送；不能直接加载。',
      '用户发送 /name 后先记 requested；确认加载成功才记 loaded，失败记 failed。',
    ].join(''),
    parameters: {
      workItemId: { type: 'string', required: true, description: '当前工作项 id。' },
      skillName: { type: 'string', description: '技能名；省略则先返回可选技能。' },
      action: { type: 'string', enum: ['prepare', 'load'], required: true, description: 'prepare 准备任务；load 加载技能正文（仅 auto/consent）。' },
      fit: { type: 'string', enum: ['recommended', 'possible', 'poor', 'unknown'], description: '当前任务适合度。' },
      sideEffect: { type: 'boolean', description: '任务是否有写/执行副作用；有副作用时检查 authorization.scope。' },
      skillConsent: { type: 'string', enum: ['none', 'once', 'standing'], description: '技能级同意范围；省略为 none。' },
      userStarted: { type: 'boolean', description: '手动技能是否已由用户 /name 启动。' },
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
        if (value.status === 'loaded') {
          return [{ type: 'text', text: `已加载技能 ${value.skill?.name}（${value.skill?.mode}）。\n\n${value.task ?? ''}\n\n${value.content ?? ''}` }]
        }
        if (value.status === 'prepared') {
          return [{ type: 'text', text: `${value.task ?? ''}\n\n${value.command ? `可粘贴命令：${value.command}\n` : ''}完成标准：${value.criteria ?? '未定义'}` }]
        }
        if (value.status === 'consent-required') {
          return [{ type: 'text', text: `需要你同意：这次是否加载技能 ${value.skill?.name}？\n任务不会因为“任务已授权”自动获得技能级同意。同意范围可选 once（本次）或 standing（以后这类手动技能通过指导入口加载）。` }]
        }
        if (value.status === 'user-start-required') {
          return [{ type: 'text', text: `这个技能需要你自己发送命令启动：\n${value.command}\n\n发送后我会先记 requested，确认加载成功才记 loaded；失败会记 failed。` }]
        }
        return [{ type: 'text', text: value.message ?? value.reason ?? `状态：${value.status}` }]
      },
    },
    execute: async (args, exec) => {
      try {
        const record = await store.read(exec)
        if (!record.exists) return { status: 'missing', message: '没有项目简报；先 guide_brief(init)。' }
        const item = record.state.workItems.find((entry) => entry.id === args.workItemId)
        if (!item) return { status: 'missing', message: `工作项 ${args.workItemId} 不存在。` }
        const lookup = { cwd: record.cwd, scope: exec.agent, signal: exec.signal }
        let summaries = []
        try {
          summaries = await ctx.skills.list(lookup)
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
        const policy = classifySkill(summary ?? null, {
          fit: args.fit,
          authorization: item.authorization ?? null,
          skillConsent: args.skillConsent,
          userStarted: args.userStarted === true,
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
          const updated = await store.update(exec, {
            action: 'record_skill',
            payload: { workItemId: item.id, skill: name, phase: 'prepared', ref: task.slice(0, 200) },
            expectedVersion: record.state.version,
          })
          rememberState(cache, exec, updated.state)
          return { status: 'prepared', ...base }
        }
        if (policy.requiresUserStart && args.userStarted !== true) {
          return { status: 'user-start-required', ...base, message: '需要用户发送 /name；不能由指导直接加载。' }
        }
        if (policy.requiresConsent) {
          return { status: 'consent-required', ...base, message: '需要技能级同意；任务授权不能替代。' }
        }
        const userStartedLoad = policy.requiresUserStart && args.userStarted === true
        if (!policy.canLoad && !userStartedLoad) return { status: 'blocked', ...base, message: policy.reasons.join('；') }
        let skill
        try {
          skill = await ctx.skills.get(name, lookup)
        } catch (error) {
          const updated = await store.update(exec, {
            action: 'record_skill',
            payload: { workItemId: item.id, skill: name, phase: 'failed', note: `技能加载抛错：${error.message}` },
            expectedVersion: record.state.version,
          })
          rememberState(cache, exec, updated.state)
          return { status: 'failed', ...base, message: `技能 ${name} 加载失败：${error.code ?? error.message}；已记 failed，不记 loaded。` }
        }
        if (!skill || typeof skill.content !== 'string') {
          const updated = await store.update(exec, {
            action: 'record_skill',
            payload: { workItemId: item.id, skill: name, phase: 'failed', note: '技能加载返回空' },
            expectedVersion: record.state.version,
          })
          rememberState(cache, exec, updated.state)
          return { status: 'failed', ...base, message: `技能 ${name} 加载失败；已记 failed，不记 loaded。` }
        }
        const updated = await store.update(exec, {
          action: 'record_skill',
          payload: { workItemId: item.id, skill: name, phase: 'loaded', ref: skill.path },
          expectedVersion: record.state.version,
        })
        rememberState(cache, exec, updated.state)
        return { status: 'loaded', ...base, content: skill.content }
      } catch (error) {
        return { status: 'error', message: `${error.code ?? 'GUIDE_ERROR'}: ${error.message}` }
      }
    },
  })
}
