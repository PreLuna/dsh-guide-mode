/** guide_prepare: prepare a task and reuse a real skill from ctx.skills. */

import { defineTool } from '../define-tool.js'
import { buildCommand, classifySkill, effectEntryFor, rankSkillCandidates, reviewSkill } from '../engine/index.js'
import { rememberState } from '../state-block.js'
import { SELECTED_BMAD, digest } from '../runtime.js'
import { markLoadedSkill } from '../skill-access.js'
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

function taskText(item, extra = '') {
  return [
    item.id, item.title, item.why, item.outcome ?? '', item.completionCriteria ?? '',
    ...(item.acceptanceCriteria ?? []).map((criterion) => criterion.text),
    extra ?? '',
  ].join('\n')
}

function fallbackText(item, reason = '') {
  return [
    `继续用只读事实推进 ${item.id}；不要重复尝试加载同一个技能。`,
    '可继续：guide_brief(read) 核对现状、guide_probe(changes) 查看改动、read/grep 读取相关文件，或在聊天里给出候选方案与下一步。',
    reason === '' ? '' : `未加载原因：${reason}`,
  ].filter(Boolean).join('\n')
}

function skillSummary(summary, { includePath = false } = {}) {
  const result = { name: summary.name }
  if (typeof summary.description === 'string') result.description = summary.description
  if (typeof summary.whenToUse === 'string') result.whenToUse = summary.whenToUse
  if (includePath && typeof summary.path === 'string') result.path = summary.path
  if (summary.invocation !== undefined) result.invocation = summary.invocation
  if (typeof summary.source === 'string') result.source = summary.source
  if (typeof summary.provider === 'string') result.provider = summary.provider
  return result
}

/** The `/name` escape hatch belongs to the turn that carried the user invocation. */
function userStartedNow(run, name) {
  return run.userSkills.includes(name) && run.userSkillSeq !== null && run.userSkillSeq === run.turnSeq
}

// Per-session/per-turn attempt ledger: a refused or attempted skill is not retried
// within the same user turn. New user messages (including `/name`) reset it.
const attempts = new WeakMap()

function attemptScope(run) {
  return `${run.turnSeq ?? 0}|${run.mode}|${run.grant?.digest ?? ''}`
}

function alreadyAttempted(session, scope, name) {
  if (!session) return false
  const state = attempts.get(session)
  return state?.scope === scope && state.tried.has(name)
}

function markAttempt(session, scope, name) {
  if (!session) return
  const state = attempts.get(session)
  if (state?.scope === scope) state.tried.add(name)
  else attempts.set(session, { scope, tried: new Set([name]) })
}

function candidateLine(candidate, index) {
  const availability = candidate.modeSatisfied ? '可用' : `需先授权 ${candidate.requiredMode}`
  return `${index + 1}. ${candidate.name}［${candidate.fit}，${availability}］${candidate.description === '' ? '' : `：${candidate.description}`}`
}

export function createPrepareTool(deps) {
  const { store, cache, ctx, runtime } = deps
  return defineTool({
    name: 'guide_prepare',
    description: [
      '为下一步准备任务或加载技能正文。从 ctx.skills 的实际目录取技能，不重写技能方法。',
      'action=handoff 直接生成只读交接消息，引用现有记录；不加载技能、不建文件、不启动会话、不转移权限。',
      '四个维度分开：availability（存在/启用）、permission（auto/consent/user）、effect（已审查效果与所需授权级别）、authorization（工作项是否授权）。',
      '自动加载只对已审查 auto 候选成立：来源/提供方要匹配审查身份，fit 不能 poor，副作用技能还要当前工作项已达到所需 plan/execute 授权。',
      '未知技能、同名覆盖、pending 技能默认失败关闭；用户 /name 是唯一逃生门，模型参数不能代替。',
      '加载技能不代表可以写、执行或验收；副作用仍由工作项授权和工具守卫决定。',
      '同一轮次同一技能最多尝试一次；被拒后不自动重试，返回任务文本和只读 fallback。',
      '用户发送 /name 后先记 requested；确认加载成功才记 loaded，失败记 failed。',
    ].join(''),
    parameters: {
      workItemId: { type: 'string', required: true, description: '当前工作项 id。' },
      skillName: { type: 'string', description: '技能名；省略则返回 1–3 个按任务匹配的已审查候选。' },
      action: { type: 'string', enum: ['prepare', 'load', 'context', 'handoff'], required: true, description: 'prepare 准备任务；load 加载；context 准备 BMAD 专业上下文；handoff 只读生成接续消息，不建文件、不转移授权。' },
      resource: { type: 'string', enum: ['config', 'workflow', 'memory'] },
      path: { type: 'string' }, text: { type: 'string' }, entryType: { type: 'string', enum: ['decision', 'change', 'override', 'assumption', 'event'] },
      fit: { type: 'string', enum: ['recommended', 'possible', 'poor', 'unknown'], description: '当前任务适合度；只是建议，不能提升权限。' },
      sideEffect: { type: 'boolean', description: '任务是否有写/执行副作用；有副作用时检查 authorization.scope。技能自身效果表也会补足。' },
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
          nextCommand: { type: 'string' },
          criteria: { type: 'string' },
          skill: { type: 'object', additionalProperties: true },
          content: { type: 'string' },
          reason: { type: 'string' },
          message: { type: 'string' },
          fallback: { type: 'string' },
          catalog: { type: 'object', additionalProperties: true },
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
        if (value.status === 'skill-required') {
          const lines = (value.available ?? []).map(candidateLine)
          return [{ type: 'text', text: `${value.task ?? ''}\n\n${value.message ?? ''}\n${lines.join('\n')}` }]
        }
        if (value.status === 'consent-required') {
          return [{ type: 'text', text: `${value.message ?? ''}\n\n${value.fallback ?? ''}` }]
        }
        if (value.status === 'user-start-required') {
          return [{ type: 'text', text: `这个技能需要你自己发送命令启动：\n${value.command}\n\n发送后我会先记 requested，确认加载成功才记 loaded；失败会记 failed。\n\n${value.fallback ?? ''}` }]
        }
        if (value.status === 'authorization-required') {
          return [{ type: 'text', text: `${value.message ?? ''}\n${value.nextCommand ? `\n需要授权：${value.nextCommand}\n` : ''}\n${value.fallback ?? ''}` }]
        }
        if (value.status === 'review-required') {
          return [{ type: 'text', text: `${value.message ?? ''}\n\n${value.fallback ?? ''}` }]
        }
        if (value.status === 'fallback') {
          return [{ type: 'text', text: `${value.message ?? ''}\n\n${value.task ?? ''}\n\n${value.fallback ?? ''}` }]
        }
        const text = value.message ?? value.reason ?? `状态：${value.status}`
        return [{ type: 'text', text: value.fallback ? `${text}\n\n${value.fallback}` : text }]
      },
    },
    execute: async (args, exec) => {
      try {
        if (Object.keys(args).some(key => !['workItemId', 'skillName', 'action', 'fit', 'sideEffect', 'context', 'resource', 'path', 'text', 'entryType'].includes(key))) throw new Error('GUIDE_CONTRACT_CHANGED: 已删除技能授权参数；用户调用只看宿主记录')
        if (args.action === 'context') return await bmadContext(deps, args, exec)
        const record = await store.read(exec)
        if (!record.exists) return { status: 'missing', message: '没有项目简报。先问用户项目目标和第一版范围（1–2 个问题），推荐用户点指导面板“一键创建项目简报”或发送 /guide-mode setup 项目目标；模型不写 .guide/PROJECT.md。' }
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
        const run = runtime.stateFor(exec.agent.session)
        const session = exec.agent?.session
        const name = args.skillName ?? record.state.next?.skill?.name ?? undefined
        const task = taskFor(item, args.context)
        const criteria = item.completionCriteria ?? record.state.next?.criteria ?? ''
        if (name === undefined || name === null || name === '') {
          const candidates = rankSkillCandidates(summaries, taskText(item, args.context), { mode: run.mode, limit: 3 })
          const reviewed = summaries.filter((entry) => effectEntryFor(entry.name) !== undefined && reviewSkill(entry).reviewed).length
          return {
            status: 'skill-required',
            task,
            available: candidates,
            catalog: { visible: summaries.length, reviewed, unreviewed: summaries.length - reviewed },
            message: '先选一个技能名；下面是与当前任务最匹配的已审查候选（最多 3 个）。未列出的技能默认不自动加载，用户可发送 /技能名。',
          }
        }
        const summary = summaries.find((entry) => entry.name === name)
        const userStarted = userStartedNow(run, name)
        const authorization = run.grant?.workItemId === item.id
          ? { granted: true, scope: run.mode === 'execute' ? 'execute' : 'read' }
          : null
        const policy = classifySkill(summary ?? null, {
          fit: args.fit,
          mode: run.mode,
          authorization,
          skillConsent: userStarted ? 'once' : 'none',
          userStarted,
          sideEffect: args.sideEffect === true,
        })
        const command = buildCommand(name, task)
        const base = {
          task,
          command,
          criteria,
          skill: { ...skillSummary(summary ?? { name, description: '', invocation: {} }), ...policy },
        }
        const scope = attemptScope(run)
        // Writing a skill event is a plan-level project write. `run.mode` is not
        // authority by itself: an expired delegation can leave mode=plan, so the
        // digest-bound requireMode check must run before every store.update.
        const requireSkillWrite = () => {
          if (run.mode === 'discuss') return null
          try {
            runtime.requireMode(exec, record.state, run.grant?.workItemId ?? run.delegation?.workItemId ?? item.id, 'plan')
          } catch (error) {
            return error
          }
          return null
        }
        const finish = (result, { mark = true } = {}) => {
          if (mark) markAttempt(session, scope, name)
          return result
        }
        const fallback = fallbackText(item, policy.reasons.join('；'))
        if (policy.availability !== 'available') {
          return finish({
            status: 'unavailable',
            ...base,
            fallback,
            message: `技能 ${name} 不可用：${policy.reasons.join('；')}。`,
          })
        }
        if (policy.fit === 'poor') {
          return finish({
            status: 'fit-poor',
            ...base,
            fallback,
            message: `技能 ${name} 不适合当前任务；继续用通用只读方法推进，不要重复尝试。`,
          })
        }
        if (policy.effectReview.identity === 'override') {
          return finish({
            status: 'review-required',
            ...base,
            fallback,
            message: `技能 ${name} 的来源/提供方与审查身份不一致（同名覆盖），已拒绝加载。用户 /${name} 由宿主直接注入，本工具不会加载未审查覆盖；如需重新审查，请更新效果表后再用。`,
          })
        }
        if (args.action === 'prepare') {
          if (run.mode === 'discuss') return { status: 'prepared', ...base, fallback, persisted: false }
          const denied = requireSkillWrite()
          if (denied !== null) return { status: 'authorization-required', ...base, fallback, message: `${denied.message}；未记录技能准备状态。` }
          const updated = await store.update(exec, {
            action: 'record_skill',
            payload: { workItemId: item.id, skill: name, phase: 'prepared', ref: task.slice(0, 200) },
            expectedVersion: record.state.version,
          })
          rememberState(cache, exec, updated.state)
          return { status: 'prepared', ...base, fallback }
        }
        if (alreadyAttempted(session, scope, name)) {
          return {
            status: 'fallback',
            ...base,
            fallback,
            message: `本轮已尝试过技能 ${name}；不自动重试。`,
          }
        }
        if (policy.requiresUserStart && !userStarted) {
          return finish({
            status: 'user-start-required',
            ...base,
            fallback,
            message: `技能 ${name} 需要用户启动。`,
          })
        }
        if (policy.requiresConsent) {
          return finish({
            status: 'consent-required',
            ...base,
            fallback,
            message: `技能 ${name} 需要用户发送 /${name} 确认；任务授权与模型参数不能代替技能级同意。`,
          })
        }
        if (!userStarted && policy.requiresMode) {
          return finish({
            status: 'authorization-required',
            ...base,
            fallback,
            nextCommand: `/guide-mode ${policy.requiredMode} ${item.id}`,
            message: `技能 ${name} 要求 ${policy.requiredMode} 授权，当前为 ${policy.currentMode}；没有加载正文。`,
          })
        }
        if (!userStarted && policy.requiredMode !== 'discuss') {
          try {
            runtime.requireMode(exec, record.state, item.id, policy.requiredMode)
          } catch (error) {
            return finish({
              status: 'authorization-required',
              ...base,
              fallback,
              nextCommand: `/guide-mode ${policy.requiredMode} ${item.id}`,
              message: `${error.message}；没有加载正文。`,
            })
          }
        }
        if (name.startsWith('bmad-') && !SELECTED_BMAD.includes(name)) {
          return finish({ status: 'blocked', ...base, fallback, message: '指导试点仅开放精选 BMAD 专业技能，自主构建请交给主会话。' })
        }
        if (!policy.canLoad) {
          return finish({ status: 'blocked', ...base, fallback, message: policy.reasons.join('；') })
        }
        let skill
        try {
          skill = await ctx.skills.get(name, lookup)
        } catch (error) {
          markAttempt(session, scope, name)
          const denied = requireSkillWrite()
          if (denied !== null) return { status: 'authorization-required', ...base, fallback, message: `${denied.message}；未记录技能失败事件。` }
          const updated = run.mode === 'discuss' ? { state: record.state } : await store.update(exec, {
            action: 'record_skill',
            payload: { workItemId: item.id, skill: name, phase: 'failed', note: `技能加载抛错：${error.message}` },
            expectedVersion: record.state.version,
          })
          rememberState(cache, exec, updated.state)
          return { status: 'failed', ...base, fallback, message: `技能 ${name} 加载失败：${error.code ?? error.message}；已记 failed，不记 loaded。` }
        }
        if (!skill || typeof skill.content !== 'string') {
          markAttempt(session, scope, name)
          const denied = requireSkillWrite()
          if (denied !== null) return { status: 'authorization-required', ...base, fallback, message: `${denied.message}；未记录技能失败事件。` }
          const updated = run.mode === 'discuss' ? { state: record.state } : await store.update(exec, {
            action: 'record_skill',
            payload: { workItemId: item.id, skill: name, phase: 'failed', note: '技能加载返回空' },
            expectedVersion: record.state.version,
          })
          rememberState(cache, exec, updated.state)
          return { status: 'failed', ...base, fallback, message: `技能 ${name} 加载失败；已记 failed，不记 loaded。` }
        }
        if (policy.contentHash !== null && digest(skill.content) !== policy.contentHash) {
          return finish({
            status: 'review-required',
            ...base,
            fallback,
            message: `技能 ${name} 的正文与审查版本不同，已拒绝自动加载。用户 /${name} 由宿主直接注入，本工具不会返回未审查正文；请重新审查效果表后再用。`,
          })
        }
        // The catalog can change between list() and get(); re-check the winning
        // provider/source instead of trusting the earlier summary.
        const loadedReview = reviewSkill({
          name: skill.name,
          source: skill.source ?? summary?.source,
          provider: skill.provider ?? summary?.provider,
        })
        if (policy.effectReview.reviewed && !loadedReview.reviewed) {
          return finish({
            status: 'review-required',
            ...base,
            fallback,
            message: `技能 ${name} 在加载时身份发生变化（${loadedReview.reasons.join('；')}），已拒绝返回正文。`,
          })
        }
        const denied = requireSkillWrite()
        if (denied !== null) return { status: 'authorization-required', ...base, fallback, message: `${denied.message}；未返回未记录正文。` }
        const updated = run.mode === 'discuss' ? { state: record.state } : await store.update(exec, {
          action: 'record_skill',
          payload: { workItemId: item.id, skill: name, phase: 'loaded', ref: skill.path },
          expectedVersion: record.state.version,
        })
        rememberState(cache, exec, updated.state)
        markAttempt(session, scope, name)
        markLoadedSkill(session, skill.path ?? summary?.path)
        const bridge = name.startsWith('openspec-') ? '\n\n【DSH 指导接线】OpenSpec 命令通过 guide_openspec 调用，不调用裸 openspec shell。all_done 不等于功能已验证，须 guide_check + guide_verify。'
          : SELECTED_BMAD.includes(name) ? '\n\n【DSH 指导接线】只采用专业方法，具体任务保存在 openspec/。配置/工作流/记忆请用 guide_prepare(action=context, resource=config|workflow|memory)，这些上下文不是验收证据。本版不委派子代理。' : ''
        return {
          status: 'loaded',
          ...base,
          fallback,
          skill: { ...base.skill, ...typeof skill.path === 'string' ? { path: skill.path } : {} },
          content: skill.content + bridge,
        }
      } catch (error) {
        return { status: 'error', message: `${error.code ?? 'GUIDE_ERROR'}: ${error.message}` }
      }
    },
  })
}
