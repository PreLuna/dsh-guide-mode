/** Host-owned, replayable execution facts. Project JSON never grants authority. */
import { createHash } from 'node:crypto'

export const RUNTIME_KEY = 'guide.runtime'
export const RUNTIME_RECORD = 'plugin:guide/runtime'
/**
 * Runtime modes in ascending authority order. `requireMode` compares indexes,
 * so plan < verify < execute and each level contains the ones before it.
 * `verify` is entered only by a user W6 standing delegation
 * (`/guide-mode delegate verify <item>`), never by the model.
 */
export const MODES = ['discuss', 'plan', 'verify', 'execute']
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

/**
 * Scope identity of one work item. It contains what the item *is* (project,
 * id, title, preconditions, goal relevance) and excludes the document fields
 * (why/completionCriteria/acceptanceCriteria/outcome) and scopeRevision, so a
 * standing plan/verify delegation can follow document-only edits by the same
 * session without being renewed.
 */
export function taskScopeDigest(state, id) {
  const item = state.workItems.find(entry => entry.id === id)
  if (!item) throw new Error(`工作项 ${id} 不存在`)
  return digest({ project: state.project, id, title: item.title,
    preconditions: item.preconditions ?? [], relevance: item.goalRelevance ?? 'current', contract: 2 })
}

/** Document fields a standing plan/verify delegation may follow by self-rebase. */
export function taskDocDigest(state, id) {
  const item = state.workItems.find(entry => entry.id === id)
  if (!item) throw new Error(`工作项 ${id} 不存在`)
  return digest({ why: item.why ?? '', completionCriteria: item.completionCriteria ?? '',
    acceptanceCriteria: item.acceptanceCriteria ?? [], outcome: item.outcome ?? '' })
}

/**
 * Whether a standing plan/verify delegation may follow this session's
 * document-only edits. A title/preconditions/goalRelevance/project change, an
 * execute delegation, or another session's write ends the delegation.
 */
export function delegationSelfRebased(delegation, state, id, sessionId) {
  if (delegation?.standing !== true || delegation.workItemId !== id) return false
  if (delegation.scope !== 'plan' && delegation.scope !== 'verify') return false
  if (typeof delegation.sessionId !== 'string' || delegation.sessionId !== sessionId) return false
  try {
    const item = state.workItems.find(entry => entry.id === id)
    return item !== undefined && delegation.scopeDigest === taskScopeDigest(state, id)
      && item.updatedBy === `guide:${sessionId}`
  } catch { return false }
}

export function initialRuntime(header = {}, inherited = 0) {
  return { schema: 1, sessionId: header.id ?? null, inherited, mode: 'discuss', phase: 'aligning',
    grant: null, receipts: [], failures: {}, paused: false, reason: '', latestUser: null, userSkills: [],
    lastUndo: null, turnSeq: 0, userSkillSeq: null, proposal: null, delegation: null, lastAsk: null, checkpoint: null,
    briefVersion: null, briefDigest: null, briefReadAt: null }
}

/** Public read evidence: what a caller can cite without exposing runtime field names. */
export function briefRead(state) {
  return {
    version: Number.isSafeInteger(state?.version) ? state.version : null,
    digest: state === null || state === undefined ? null : digest(state),
    readAt: new Date().toISOString(),
  }
}

/** Immutable provenance of the brief snapshot a guide turn actually read. */
export function briefSnapshot(state) {
  const read = briefRead(state)
  return { briefVersion: read.version, briefDigest: read.digest, briefReadAt: read.readAt }
}

/** Record read provenance in the session runtime; never writes project data. */
export async function recordBriefRead(runtime, exec, state) {
  if (runtime === undefined || runtime === null || typeof runtime.record !== 'function') return undefined
  return runtime.record(exec, current => ({ ...current, ...briefSnapshot(state) }))
}

export function foldRuntime(state, event) {
  if (event.seq < state.inherited) return state
  const data = event.data ?? {}
  if (event.type === RUNTIME_RECORD && event.ignorable === true) {
    const next = data.state
    if (next?.schema !== 1 || next.sessionId !== state.sessionId || !MODES.includes(next.mode)
      || !Array.isArray(next.receipts) || !next.failures || typeof next.failures !== 'object') return state
    return { ...next, inherited: state.inherited, latestUser: state.latestUser, userSkills: state.userSkills,
      turnSeq: Math.max(state.turnSeq ?? 0, next.turnSeq ?? 0),
      userSkillSeq: Math.max(state.userSkillSeq ?? 0, next.userSkillSeq ?? 0) || null }
  }
  if (event.type === 'user/message') {
    const kind = data.source?.kind
    // Only real user input starts a new per-skill attempt window. Internal
    // catalog messages are not user turns.
    if (kind === 'user') {
      const text = (data.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')
      return { ...state, turnSeq: event.seq, latestUser: { seq: event.seq, text } }
    }
    if (kind === 'skill-invocation') {
      // The user-explicit /name start is the escape hatch, but it belongs to
      // this turn only; a later turn needs a new explicit invocation.
      return { ...state, turnSeq: event.seq, userSkillSeq: event.seq,
        userSkills: [...new Set([...state.userSkills, data.source.name])] }
    }
    return state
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
      const executingAuthorized = next.mode === 'execute'
        ? Boolean(next.grant) || next.delegation?.scope === 'execute'
        : next.mode === 'verify'
          ? next.delegation?.scope === 'verify' || next.delegation?.scope === 'execute'
          : false
      if (!PHASES.includes(next.phase) || next.phase === 'executing' && (!executingAuthorized || next.paused)) throw new Error('GUIDE_PHASE_INVALID: 执行阶段必须持有有效执行授权')
      writer(session, RUNTIME_RECORD, { state: next })
      return next
    })
    queues.set(session, pending)
    return pending
  }
  /**
   * Gate one action against the current runtime facts.
   *
   * `minimum` is a level, not a mode: `plan` is satisfied by plan/verify/execute,
   * `verify` only by verify/execute, and `execute` only by execute. Existing
   * callers with 'plan'/'execute' keep their meaning.
   *
   * Authority comes from a user grant (unchanged) or a standing delegation the
   * user created with `/guide-mode delegate <scope> <item>`:
   * - plan delegation: plan minimum, mode plan, full digest match;
   * - verify delegation: plan or verify minimum, mode verify, full digest match;
   * - execute delegation: any of the three minimums, mode execute, full digest
   *   match and never a self-rebase.
   * Standing plan/verify delegations also follow document-only edits made by
   * this same session (`delegationSelfRebased`). A legacy plan delegation
   * without `standing` keeps working on a full digest match.
   *
   * @param {object} exec host tool execution.
   * @param {object} state project state used for the taskDigest binding.
   * @param {string} id work item id.
   * @param {'plan'|'verify'|'execute'} [minimum] required level.
   */
  function requireMode(exec, state, id, minimum = 'plan') {
    const current = stateFor(exec.agent.session)
    if (current.lastCheck?.cleanupConfirmed === false) {
      throw new Error('GUIDE_CHECK_CLEANUP: 上次执行的进程清理未获宿主确认；请先检查并停止残留进程，重启宿主后在新会话继续')
    }
    if (!MODES.includes(minimum) || minimum === 'discuss') throw new Error(`GUIDE_MODE_INVALID: 未知的最低权限 ${minimum}`)
    let full = null
    try { full = typeof id === 'string' && id !== '' ? taskDigest(state, id) : null } catch { full = null }
    const granted = full !== null && current.grant !== null && current.grant !== undefined
      && current.grant.workItemId === id && current.grant.digest === full
    const delegation = current.delegation
    let delegated = false
    if (full !== null && delegation !== null && delegation !== undefined && delegation.workItemId === id) {
      if (delegation.scope === 'plan' && (delegation.standing === true || delegation.standing === undefined)) {
        const matches = delegation.digest === full
          || delegationSelfRebased(delegation, state, id, current.sessionId)
        delegated = minimum === 'plan' && current.mode === 'plan' && matches
      } else if (delegation.scope === 'verify' && delegation.standing === true) {
        const matches = delegation.digest === full
          || delegationSelfRebased(delegation, state, id, current.sessionId)
        delegated = (minimum === 'plan' || minimum === 'verify') && current.mode === 'verify' && matches
      } else if (delegation.scope === 'execute' && delegation.standing === true) {
        // An execute delegation never self-rebases: any brief change ends it.
        delegated = current.mode === 'execute' && delegation.digest === full
      }
    }
    if (!available() || current.paused || MODES.indexOf(current.mode) < MODES.indexOf(minimum)
      || (!granted && !delegated)) {
      const command = minimum === 'plan' ? `/guide-mode plan ${id}` : `/guide-mode delegate ${minimum} ${id}`
      throw new Error(`GUIDE_AUTH_REQUIRED: 当前仅可讨论或授权已失效。请用户在本指导会话发送 ${command}`)
    }
    const item = state.workItems.find(entry => entry.id === id)
    // verify/execute authority and an already-executing session check blocked,
    // deferred and unmet preconditions; a plain plan authority may still plan
    // around a blocked item.
    const strict = minimum === 'execute' || minimum === 'verify' || current.mode === 'execute' || current.mode === 'verify'
    if (item.status === 'deferred' || (strict
      && (item.goalRelevance && item.goalRelevance !== 'current' || item.status === 'blocked'
        || item.preconditions?.some(entry => entry.status !== 'met')))) throw new Error('GUIDE_PRECONDITION: 工作项当前不可执行')
    if ((current.failures[id] ?? 0) >= config.failureThreshold) throw new Error('GUIDE_RETRY_LIMIT: 本次授权的失败预算已用尽；由用户核查后重新授权恢复')
    return current
  }
  function blockedReason(exec, state) {
    const current = stateFor(exec.agent.session)
    if (current.lastCheck?.cleanupConfirmed === false) return 'process-cleanup-unconfirmed'
    if (current.paused && current.lastCheck && current.reason.startsWith('GUIDE_CHECK_')) return 'check-incomplete'
    if (current.paused) return 'user-paused'
    if (current.mode === 'discuss') return 'authorization-required'
    if (current.grant === null && current.delegation !== null && current.delegation !== undefined) {
      try { requireMode(exec, state, current.delegation.workItemId, 'plan') } catch { return 'authorization-expired' }
      return null
    }
    if (!current.grant) return 'authorization-required'
    try { requireMode(exec, state, current.grant.workItemId) }
    catch (error) { return error.message.startsWith('GUIDE_RETRY_LIMIT') ? 'retry-budget-exhausted' : error.message.startsWith('GUIDE_PRECONDITION') ? 'precondition-unmet' : 'authorization-expired' }
    return null
  }
  return { stateFor, record, available, requireMode, blockedReason }
}
