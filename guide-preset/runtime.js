/** Host-owned, replayable execution facts. Project JSON never grants authority. */
import { createHash } from 'node:crypto'

export const RUNTIME_KEY = 'guide.runtime'
export const RUNTIME_RECORD = 'plugin:guide/runtime'
export const MODES = ['discuss', 'plan', 'execute']
export const PHASES = ['aligning', 'ready', 'executing', 'checking']
export const SELECTED_BMAD = Object.freeze([
  'bmad-product-brief', 'bmad-prd', 'bmad-architecture',
  'bmad-create-epics-and-stories', 'bmad-correct-course', 'bmad-code-review',
  'bmad-qa-generate-e2e-tests', 'bmad-project-context',
])

export const digest = value => `sha256:${createHash('sha256').update(typeof value === 'string' || ArrayBuffer.isView(value) ? value : JSON.stringify(value)).digest('hex')}`
export function taskDigest(state, id) {
  const item = state.workItems.find(entry => entry.id === id)
  if (!item) throw new Error(`工作项 ${id} 不存在`)
  return digest({ project: state.project, id, title: item.title, why: item.why,
    criteria: item.completionCriteria ?? '', acceptanceCriteria: item.acceptanceCriteria ?? [],
    preconditions: item.preconditions ?? [], relevance: item.goalRelevance ?? 'current', scopeRevision: item.scopeRevision ?? 0, contract: 2 })
}

export function initialRuntime(header = {}, inherited = 0) {
  return { schema: 1, sessionId: header.id ?? null, inherited, mode: 'discuss', phase: 'aligning',
    grant: null, receipts: [], failures: {}, paused: false, reason: '', latestUser: null, userSkills: [] }
}

export function foldRuntime(state, event) {
  if (event.seq < state.inherited) return state
  const data = event.data ?? {}
  if (event.type === RUNTIME_RECORD && event.ignorable === true) {
    const next = data.state
    if (next?.schema !== 1 || next.sessionId !== state.sessionId || !MODES.includes(next.mode)
      || !Array.isArray(next.receipts) || !next.failures || typeof next.failures !== 'object') return state
    return { ...next, inherited: state.inherited, latestUser: state.latestUser, userSkills: state.userSkills }
  }
  if (event.type === 'user/message' && data.source?.kind === 'user') {
    const text = (data.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')
    return { ...state, latestUser: { seq: event.seq, text } }
  }
  if (event.type === 'user/message' && data.source?.kind === 'skill-invocation') {
    return { ...state, userSkills: [...new Set([...state.userSkills, data.source.name])] }
  }
  return state
}

function parseRuntime(value) {
  if (value?.schema !== 1 || !MODES.includes(value.mode) || !Array.isArray(value.receipts)) throw new Error('Invalid guide runtime checkpoint')
  return value
}

export function createRuntime(ctx, config, appendRecord) {
  ctx.sessionProjections?.register({ key: RUNTIME_KEY, stateVersion: 1, stateSchema: { parse: parseRuntime },
    init: initialRuntime, apply: foldRuntime })
  const queues = new WeakMap()
  const stateFor = session => ctx.sessionProjections?.stateOf(session, RUNTIME_KEY) ?? initialRuntime(session?.header)
  const available = () => typeof ctx.sessionProjections?.stateOf === 'function'
  const record = async (exec, change) => {
    const session = exec?.agent?.session
    if (!session || !available()) throw new Error('GUIDE_RUNTIME_UNAVAILABLE: 缺少宿主会话投影，副作用保持关闭')
    const previous = queues.get(session) ?? Promise.resolve()
    const pending = previous.catch(() => {}).then(async () => {
      const writer = appendRecord ?? (await import('@deepseek-ai/dsh-session')).appendPluginRecord
      const next = change(structuredClone(stateFor(session)))
      if (!PHASES.includes(next.phase) || next.phase === 'executing' && (next.mode !== 'execute' || !next.grant || next.paused)) throw new Error('GUIDE_PHASE_INVALID: 执行阶段必须持有有效执行授权')
      writer(session, RUNTIME_RECORD, { state: next })
      return next
    })
    queues.set(session, pending)
    return pending
  }
  function requireMode(exec, state, id, minimum = 'plan') {
    const current = stateFor(exec.agent.session)
    if (current.lastCheck?.cleanupConfirmed === false) {
      throw new Error('GUIDE_CHECK_CLEANUP: 上次执行的进程清理未获宿主确认；请先检查并停止残留进程，重启宿主后在新会话继续')
    }
    if (!available() || current.paused || MODES.indexOf(current.mode) < MODES.indexOf(minimum)
      || !current.grant || current.grant.workItemId !== id || current.grant.digest !== taskDigest(state, id)) {
      throw new Error(`GUIDE_AUTH_REQUIRED: 当前仅可讨论或授权已失效。请用户在本指导会话发送 /guide-mode ${minimum} ${id}`)
    }
    const item = state.workItems.find(entry => entry.id === id)
    if (item.status === 'deferred' || (minimum === 'execute' || current.mode === 'execute')
      && (item.goalRelevance && item.goalRelevance !== 'current' || item.status === 'blocked'
        || item.preconditions?.some(entry => entry.status !== 'met'))) throw new Error('GUIDE_PRECONDITION: 工作项当前不可执行')
    if ((current.failures[id] ?? 0) >= config.failureThreshold) throw new Error('GUIDE_RETRY_LIMIT: 本次授权的失败预算已用尽；由用户核查后重新授权恢复')
    return current
  }
  function blockedReason(exec, state) {
    const current = stateFor(exec.agent.session)
    if (current.lastCheck?.cleanupConfirmed === false) return 'process-cleanup-unconfirmed'
    if (current.paused && current.lastCheck && current.reason.startsWith('GUIDE_CHECK_')) return 'check-incomplete'
    if (current.paused) return 'user-paused'
    if (!current.grant || current.mode === 'discuss') return 'authorization-required'
    try { requireMode(exec, state, current.grant.workItemId) }
    catch (error) { return error.message.startsWith('GUIDE_RETRY_LIMIT') ? 'retry-budget-exhausted' : error.message.startsWith('GUIDE_PRECONDITION') ? 'precondition-unmet' : 'authorization-expired' }
    return null
  }
  return { stateFor, record, available, requireMode, blockedReason }
}
