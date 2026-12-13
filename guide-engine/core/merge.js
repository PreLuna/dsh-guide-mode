/** Deterministic updates and three-way merges for guide states. Pure: the caller supplies `now`. */

import {
  AUTHORIZATION_SCOPES,
  DECIDED_BY,
  SKILL_PHASES,
  WORK_ITEM_STATUSES,
} from './constants.js'
import { GuideStateError } from './errors.js'
import { assertValidState, isIsoTimestamp } from './state.js'

const clone = (value) => structuredClone(value)

function requireNow(options) {
  if (!isIsoTimestamp(options?.now)) throw new GuideStateError('GUIDE_CLOCK_REQUIRED', 'options.now must be an ISO-8601 timestamp')
  if (typeof options?.writerId !== 'string' || options.writerId.trim() === '') {
    throw new GuideStateError('GUIDE_WRITER_REQUIRED', 'options.writerId must be a non-empty string')
  }
  return { now: options.now, writerId: options.writerId }
}

function workItemOf(state, id) {
  const item = state.workItems.find((entry) => entry.id === id)
  if (!item) throw new GuideStateError('GUIDE_WORK_ITEM_NOT_FOUND', `unknown work item ${id}`, 'workItems')
  return item
}

function unknownOf(state, id) {
  const item = state.unknowns.find((entry) => entry.id === id)
  if (!item) throw new GuideStateError('GUIDE_UNKNOWN_NOT_FOUND', `unknown unknown ${id}`, 'unknowns')
  return item
}

function nextId(list, prefix) {
  let max = 0
  const pattern = new RegExp(`^${prefix}(\\d+)$`)
  for (const item of list) {
    const match = pattern.exec(item.id)
    if (match) max = Math.max(max, Number(match[1]))
  }
  return `${prefix}${max + 1}`
}

function touch(item, now, writerId) {
  item.updatedAt = now
  item.updatedBy = writerId
}

function normaliseEvidence(evidence, now) {
  if (evidence === null || typeof evidence !== 'object' || Array.isArray(evidence)) {
    throw new GuideStateError('GUIDE_EVIDENCE_INVALID', 'evidence must be an object')
  }
  return { ...evidence, at: evidence.at ?? now }
}

/**
 * Apply one `guide_update` action to a state copy.
 * @param {object} state current state.
 * @param {{action: string, payload?: object, userApproved?: boolean}} update
 * @param {{now: string, writerId: string}} options
 * @returns {object} new state (version incremented).
 */
export function applyUpdate(state, update, options) {
  const { now, writerId } = requireNow(options)
  if (update === null || typeof update !== 'object' || typeof update.action !== 'string') {
    throw new GuideStateError('GUIDE_UPDATE_INVALID', 'update.action is required')
  }
  const next = clone(state)
  const payload = update.payload ?? {}
  switch (update.action) {
    case 'revise_work_item': {
      const item = workItemOf(next, payload.id)
      for (const field of ['title', 'why', 'completionCriteria', 'outcome']) {
        if (payload[field] !== undefined) {
          if (typeof payload[field] !== 'string' || payload[field].trim() === '') throw new GuideStateError('GUIDE_WORK_ITEM_INVALID', `${field} must be a non-empty string`)
          item[field] = payload[field]
        }
      }
      if (payload.acceptanceCriteria !== undefined) item.acceptanceCriteria = clone(payload.acceptanceCriteria)
      if (payload.preconditions !== undefined) item.preconditions = clone(payload.preconditions)
      if (payload.goalRelevance !== undefined) item.goalRelevance = payload.goalRelevance
      item.scopeRevision = (item.scopeRevision ?? 0) + 1
      item.verification = { status: 'needs-review' }
      if (['done', 'verified'].includes(item.status)) item.status = 'doing'
      touch(item, now, writerId)
      break
    }
    case 'bind_change': {
      const item = workItemOf(next, payload.id)
      item.changeRefs = [...new Set([...(item.changeRefs ?? []), payload.change])]
      touch(item, now, writerId)
      break
    }
    case 'record_check': {
      const item = workItemOf(next, payload.id)
      const outcomes = ['passed', 'failed', 'timed-out', 'cancelled', 'execution-error', 'incomplete']
      if (payload.outcome !== undefined && (!outcomes.includes(payload.outcome) || payload.ok !== (payload.outcome === 'passed'))) {
        throw new GuideStateError('GUIDE_CHECK_OUTCOME', 'check outcome must agree with ok')
      }
      if (payload.ok === false) {
        item.evidenceEpoch = (item.evidenceEpoch ?? 0) + 1
        const incomplete = payload.outcome !== undefined && payload.outcome !== 'failed'
        item.verification = { status: incomplete ? 'needs-review' : 'failed', checkedAt: now,
          method: incomplete ? `plugin check ${payload.outcome}` : 'plugin test check' }
        if (!['blocked', 'deferred'].includes(item.status)) item.status = 'doing'
      }
      if (payload.evidence) item.evidence.push(normaliseEvidence(payload.evidence, now))
      next.basis.evidenceCheckedAt = now
      touch(item, now, writerId)
      break
    }
    case 'set_project': {
      for (const field of ['goal', 'name', 'nonGoals', 'constraints']) if (payload[field] !== undefined) next.project[field] = clone(payload[field])
      for (const item of next.workItems) {
        item.scopeRevision = (item.scopeRevision ?? 0) + 1
        item.verification = { status: 'needs-review' }
        if (['done', 'verified'].includes(item.status)) item.status = 'doing'
        touch(item, now, writerId)
      }
      break
    }
    case 'set_status': {
      if (!WORK_ITEM_STATUSES.includes(payload.status)) {
        throw new GuideStateError('GUIDE_INVALID_TRANSITION', `unknown status ${payload.status}`)
      }
      const item = workItemOf(next, payload.id)
      if (payload.note !== undefined) item.note = String(payload.note)
      if (payload.status === 'done' && item.evidence.length === 0) {
        throw new GuideStateError('GUIDE_INVALID_TRANSITION', 'done requires evidence; add evidence first')
      }
      if (payload.status === 'verified' && item.verification.status !== 'passed') {
        throw new GuideStateError('GUIDE_INVALID_TRANSITION', 'verified requires a passed verification')
      }
      if ((payload.status === 'blocked' || payload.status === 'deferred') && !item.note) {
        throw new GuideStateError('GUIDE_INVALID_TRANSITION', `${payload.status} requires a note`)
      }
      item.status = payload.status
      touch(item, now, writerId)
      break
    }
    case 'add_evidence': {
      const item = workItemOf(next, payload.id)
      item.evidence.push(normaliseEvidence(payload.evidence, now))
      touch(item, now, writerId)
      break
    }
    case 'verify': {
      const item = workItemOf(next, payload.id)
      if (!['passed', 'failed', 'stale'].includes(payload.result)) {
        throw new GuideStateError('GUIDE_VERIFICATION_INVALID', 'result must be passed, failed or stale')
      }
      const refs = Array.isArray(payload.evidenceRefs) ? payload.evidenceRefs : []
      if (payload.result === 'passed' && refs.length === 0) {
        throw new GuideStateError('GUIDE_VERIFICATION_INVALID', 'passed verification needs evidenceRefs')
      }
      const matched = item.evidence.filter((entry) => refs.includes(entry.ref))
      if (refs.length > 0 && matched.length === 0) {
        throw new GuideStateError('GUIDE_VERIFICATION_INVALID', 'evidenceRefs do not match this work item')
      }
      if (payload.result === 'passed' && payload.method === 'user confirmation'
        && !matched.some((entry) => entry.kind === 'confirmation')) {
        throw new GuideStateError('GUIDE_VERIFICATION_INVALID', 'user confirmation requires a confirmation evidence entry')
      }
      item.verification = {
        status: payload.result,
        checkedAt: now,
        ...payload.method === undefined ? {} : { method: String(payload.method) },
        ...payload.sourceRef === undefined ? {} : { sourceRef: clone(payload.sourceRef) },
        ...payload.criteria === undefined ? {} : { criteria: clone(payload.criteria) },
        ...payload.snapshot === undefined ? {} : { snapshot: payload.snapshot },
      }
      item.status = payload.result === 'passed' ? 'verified' : 'doing'
      touch(item, now, writerId)
      break
    }
    case 'add_decision': {
      if (typeof payload.question !== 'string' || typeof payload.choice !== 'string'
        || typeof payload.rationale !== 'string' || !DECIDED_BY.includes(payload.decidedBy)) {
        throw new GuideStateError('GUIDE_DECISION_INVALID', 'question/choice/rationale/decidedBy are required')
      }
      next.decisions.push({
        id: payload.id ?? nextId(next.decisions, 'D'),
        question: payload.question,
        choice: payload.choice,
        decidedBy: payload.decidedBy,
        rationale: payload.rationale,
        at: payload.at ?? now,
      })
      break
    }
    case 'add_unknown': {
      if (typeof payload.question !== 'string' || typeof payload.affects !== 'string') {
        throw new GuideStateError('GUIDE_UNKNOWN_INVALID', 'question/affects are required')
      }
      next.unknowns.push({
        id: payload.id ?? nextId(next.unknowns, 'U'),
        question: payload.question,
        affects: payload.affects,
        relevance: payload.relevance ?? 'current',
        status: 'open',
        at: payload.at ?? now,
      })
      break
    }
    case 'resolve_unknown': {
      const unknown = unknownOf(next, payload.id)
      if (!['resolved', 'deferred'].includes(payload.status ?? 'resolved')) {
        throw new GuideStateError('GUIDE_UNKNOWN_INVALID', 'status must be resolved or deferred')
      }
      unknown.status = payload.status ?? 'resolved'
      if (payload.resolution !== undefined) unknown.resolution = String(payload.resolution)
      unknown.resolvedAt = now
      break
    }
    case 'set_focus': {
      if (payload.id !== null && typeof payload.id !== 'string') {
        throw new GuideStateError('GUIDE_WORK_ITEM_NOT_FOUND', 'focus id must be a work item id or null')
      }
      if (payload.id !== null) workItemOf(next, payload.id)
      next.currentFocus = payload.id ?? null
      break
    }
    case 'set_next': {
      if (payload.next !== null && (typeof payload.next !== 'object' || Array.isArray(payload.next))) {
        throw new GuideStateError('GUIDE_NEXT_INVALID', 'next must be an object or null')
      }
      next.next = payload.next === null ? null : structuredClone(payload.next)
      break
    }
    case 'record_observation': {
      const sources = payload.sources
      if (!Array.isArray(sources) || sources.length === 0
        || sources.some((source) => typeof source !== 'string' || source.trim() === '')) {
        throw new GuideStateError('GUIDE_OBSERVATION_INVALID', 'sources must be a non-empty array of non-empty strings')
      }
      if (payload.evidenceChecked !== undefined && typeof payload.evidenceChecked !== 'boolean') {
        throw new GuideStateError('GUIDE_OBSERVATION_INVALID', 'evidenceChecked must be a boolean when present')
      }
      const observed = options?.observed ?? {}
      const at = isIsoTimestamp(observed.at) ? observed.at : now
      const threadAt = observed.threadCreatedAt
      next.basis.observedThrough = {
        at,
        sessionId: typeof observed.sessionId === 'string' ? observed.sessionId : null,
        turnEndSeq: Number.isInteger(observed.turnEndSeq) && observed.turnEndSeq >= 0 ? observed.turnEndSeq : null,
        sources: [...new Set(sources.map((source) => source.trim()))],
      }
      next.basis.coverage = isIsoTimestamp(threadAt) && Date.parse(threadAt) > Date.parse(at)
        ? 'state-behind-thread'
        : isIsoTimestamp(threadAt) ? 'current' : 'unknown'
      if (payload.evidenceChecked === true) next.basis.evidenceCheckedAt = at
      break
    }
    case 'set_authorization': {
      const item = workItemOf(next, payload.id)
      if (typeof payload.granted !== 'boolean') {
        throw new GuideStateError('GUIDE_AUTHORIZATION_INVALID', 'granted must be a boolean')
      }
      if (!AUTHORIZATION_SCOPES.includes(payload.scope)) {
        throw new GuideStateError('GUIDE_AUTHORIZATION_INVALID', `scope must be one of: ${AUTHORIZATION_SCOPES.join(', ')}`)
      }
      if (!DECIDED_BY.includes(payload.grantedBy)) {
        throw new GuideStateError('GUIDE_AUTHORIZATION_INVALID', 'grantedBy must be user, ai or shared')
      }
      item.authorization = {
        granted: payload.granted,
        scope: payload.scope,
        grantedBy: payload.grantedBy,
        at: payload.at ?? now,
        ...payload.note === undefined ? {} : { note: String(payload.note) },
      }
      touch(item, now, writerId)
      break
    }
    case 'record_skill': {
      workItemOf(next, payload.workItemId)
      if (typeof payload.skill !== 'string' || payload.skill.trim() === '') {
        throw new GuideStateError('GUIDE_SKILL_EVENT_INVALID', 'skill is required')
      }
      if (!SKILL_PHASES.includes(payload.phase)) {
        throw new GuideStateError('GUIDE_SKILL_EVENT_INVALID', `phase must be one of: ${SKILL_PHASES.join(', ')}`)
      }
      const events = Array.isArray(next.skillEvents) ? next.skillEvents : []
      events.push({
        id: payload.id ?? nextId(events, 'S'),
        workItemId: payload.workItemId,
        skill: payload.skill,
        phase: payload.phase,
        at: payload.at ?? now,
        by: writerId,
        ...payload.ref === undefined ? {} : { ref: String(payload.ref) },
        ...payload.note === undefined ? {} : { note: String(payload.note) },
      })
      next.skillEvents = events
      break
    }
    case 'add_work_item': {
      if (payload.parentWorkItemId !== undefined) {
        const parent = workItemOf(next, payload.parentWorkItemId)
        if (update.userApproved !== true && payload.scopeExpansion === true) {
          throw new GuideStateError('GUIDE_USER_APPROVAL_REQUIRED', 'expanding the scope requires user approval')
        }
        if (update.userApproved !== true && parent.authorization?.granted !== true) {
          throw new GuideStateError('GUIDE_USER_APPROVAL_REQUIRED', 'adding a work item outside an authorized parent requires user approval')
        }
      } else if (update.userApproved !== true) {
        throw new GuideStateError('GUIDE_USER_APPROVAL_REQUIRED', 'adding a work item requires user approval')
      }
      if (typeof payload.title !== 'string' || typeof payload.why !== 'string') {
        throw new GuideStateError('GUIDE_WORK_ITEM_INVALID', 'title/why are required')
      }
      next.workItems.push({
        id: payload.id ?? nextId(next.workItems, 'W'),
        title: payload.title,
        why: payload.why,
        status: 'todo',
        ...payload.parentWorkItemId === undefined ? {} : { parentWorkItemId: payload.parentWorkItemId },
        ...payload.completionCriteria === undefined ? {} : { completionCriteria: payload.completionCriteria },
        ...payload.acceptanceCriteria === undefined ? {} : { acceptanceCriteria: clone(payload.acceptanceCriteria) },
        ...next.schema !== 2 ? {} : { acceptanceCriteria: clone(payload.acceptanceCriteria ?? []), changeRefs: [], evidenceEpoch: 0, scopeRevision: 0 },
        ...payload.outcome === undefined ? {} : { outcome: payload.outcome },
        ...payload.goalRelevance === undefined ? {} : { goalRelevance: payload.goalRelevance },
        ...payload.preconditions === undefined ? {} : { preconditions: payload.preconditions },
        ...payload.authorization === undefined ? {} : { authorization: { at: now, ...payload.authorization } },
        evidence: [],
        verification: { status: 'none' },
        updatedAt: now,
        updatedBy: writerId,
      })
      break
    }
    default:
      throw new GuideStateError('GUIDE_UPDATE_INVALID', `unknown update action ${update.action}`)
  }
  next.version = state.version + 1
  next.updatedAt = now
  next.updatedBy = writerId
  return assertValidState(next)
}

const equalJson = (left, right) => JSON.stringify(left) === JSON.stringify(right)

function timestampOf(item) {
  if (!item || typeof item !== 'object') return null
  for (const key of ['updatedAt', 'at']) {
    if (typeof item[key] === 'string' && !Number.isNaN(Date.parse(item[key]))) return Date.parse(item[key])
  }
  return null
}

function newer(left, right) {
  const l = timestampOf(left)
  const r = timestampOf(right)
  if (l === null) return r === null ? 0 : -1
  if (r === null) return 1
  return l === r ? 0 : l > r ? 1 : -1
}

function byId(list) {
  return new Map(list.map((item) => [item.id, item]))
}

function mergeRecordList(base, mine, theirs, { now, field, conflicts }) {
  const baseMap = byId(base ?? [])
  const mineMap = byId(mine ?? [])
  const theirsMap = byId(theirs ?? [])
  const ids = [...mineMap.keys()]
  for (const id of theirsMap.keys()) if (!mineMap.has(id)) ids.push(id)
  const out = []
  for (const id of ids) {
    const b = baseMap.get(id)
    const m = mineMap.get(id)
    const t = theirsMap.get(id)
    if (!m) {
      out.push(t)
      continue
    }
    if (!t) {
      out.push(m)
      continue
    }
    if (equalJson(m, t)) {
      out.push(m)
      continue
    }
    if (b && equalJson(m, b)) {
      out.push(t)
      continue
    }
    if (b && equalJson(t, b)) {
      out.push(m)
      continue
    }
    const order = newer(m, t)
    const winner = order >= 0 ? m : t
    out.push(winner)
    conflicts.push({
      at: now,
      field,
      ids: [id],
      status: 'open',
      resolution: order > 0 ? 'mine' : order < 0 ? 'theirs' : 'mine',
      note: 'both sides changed this record since the base state',
    })
  }
  return out
}

function mergeScalar(base, mine, theirs, { now, field, conflicts }) {
  if (equalJson(mine, theirs)) return mine
  if (equalJson(mine, base)) return theirs
  if (equalJson(theirs, base)) return mine
  conflicts.push({ at: now, field, status: 'open', resolution: 'mine', note: 'both sides changed this field since the base state' })
  return mine
}

function mergeBasis(mine, theirs) {
  const mineObserved = mine.observedThrough
  const theirsObserved = theirs.observedThrough
  const mineTime = Date.parse(mineObserved.at)
  const theirsTime = Date.parse(theirsObserved.at)
  const newer = theirsTime > mineTime ? theirsObserved : mineObserved
  const evidenceMine = mine.evidenceCheckedAt === null ? null : Date.parse(mine.evidenceCheckedAt)
  const evidenceTheirs = theirs.evidenceCheckedAt === null ? null : Date.parse(theirs.evidenceCheckedAt)
  const evidenceCheckedAt = evidenceMine === null
    ? theirs.evidenceCheckedAt
    : evidenceTheirs === null
      ? mine.evidenceCheckedAt
      : evidenceTheirs > evidenceMine ? theirs.evidenceCheckedAt : mine.evidenceCheckedAt
  return {
    ...mine,
    observedThrough: {
      ...newer,
      sources: [...new Set([...mineObserved.sources, ...theirsObserved.sources])],
    },
    evidenceCheckedAt,
    stale: mine.stale === true || theirs.stale === true,
    staleReason: mine.staleReason ?? theirs.staleReason ?? null,
  }
}

/**
 * Three-way merge of guide states. `base` is the last state both sides read.
 * @param {object} base
 * @param {object} mine
 * @param {object} theirs
 * @param {{now: string, writerId: string}} options
 * @returns {object}
 */
function appendNote(item, text) {
  if (typeof item.note === 'string' && item.note.includes(text)) return
  item.note = item.note ? `${item.note}；${text}` : text
}

function markNeedsReview(item, reason, now, writerId) {
  if (item.status === 'verified') item.status = 'done'
  item.verification = { ...item.verification, status: 'needs-review' }
  appendNote(item, reason)
  item.updatedAt = now
  item.updatedBy = writerId
}

/**
 * A clean merge does not mean the content is correct. Any work-item conflict,
 * or a completion-standard change on a done/verified item, leaves it as
 * "needs review" instead of silently claiming it is verified.
 */
function flagUncertainty(merged, base, conflicts, now, writerId) {
  const flagged = new Set()
  const reviewed = new Set()
  for (const conflict of conflicts) {
    if (conflict.field !== 'workItems' || !Array.isArray(conflict.ids)) continue
    for (const id of conflict.ids) {
      if (flagged.has(id)) continue
      const item = merged.workItems.find((entry) => entry.id === id)
      if (!item || (item.status !== 'done' && item.status !== 'verified')) continue
      flagUncertaintyItem(item, '合并冲突：待核实', reviewed, now, writerId)
      flagged.add(id)
    }
  }
  for (const item of merged.workItems) {
    if (reviewed.has(item.id)) continue
    const previous = base.workItems.find((entry) => entry.id === item.id)
    if (!previous || previous.completionCriteria === item.completionCriteria) continue
    if (item.status !== 'done' && item.status !== 'verified') continue
    flagUncertaintyItem(item, '完成标准变化：原验证需复核', reviewed, now, writerId)
    conflicts.push({
      at: now,
      field: 'completionCriteria',
      ids: [item.id],
      status: 'open',
      resolution: 'merged',
      note: '完成标准变化，原验证需复核',
    })
  }
}

function flagUncertaintyItem(item, reason, reviewed, now, writerId) {
  markNeedsReview(item, reason, now, writerId)
  reviewed.add(item.id)
}

export function mergeStates(base, mine, theirs, options) {
  const { now, writerId } = requireNow(options)
  const conflicts = [...(mine.conflicts ?? []), ...(theirs.conflicts ?? [])]
  const merged = {
    ...clone(mine),
    project: {
      name: mergeScalar(base.project.name, mine.project.name, theirs.project.name, { now, field: 'project.name', conflicts }),
      goal: mergeScalar(base.project.goal, mine.project.goal, theirs.project.goal, { now, field: 'project.goal', conflicts }),
      nonGoals: mergeScalar(base.project.nonGoals, mine.project.nonGoals, theirs.project.nonGoals, { now, field: 'project.nonGoals', conflicts }),
      constraints: mergeScalar(base.project.constraints, mine.project.constraints, theirs.project.constraints, { now, field: 'project.constraints', conflicts }),
    },
    currentFocus: mergeScalar(base.currentFocus, mine.currentFocus, theirs.currentFocus, { now, field: 'currentFocus', conflicts }),
    workItems: mergeRecordList(base.workItems, mine.workItems, theirs.workItems, { now, field: 'workItems', conflicts }),
    decisions: mergeRecordList(base.decisions, mine.decisions, theirs.decisions, { now, field: 'decisions', conflicts }),
    unknowns: mergeRecordList(base.unknowns, mine.unknowns, theirs.unknowns, { now, field: 'unknowns', conflicts }),
    next: mergeScalar(base.next, mine.next, theirs.next, { now, field: 'next', conflicts }),
    basis: mergeBasis(mine.basis, theirs.basis),
    conflicts,
    version: Math.max(mine.version, theirs.version) + 1,
    updatedAt: now,
    updatedBy: writerId,
  }
  flagUncertainty(merged, base, conflicts, now, writerId)
  for (const item of merged.workItems) {
    const epoch = Math.max(...[base, mine, theirs].map(state => state.workItems.find(entry => entry.id === item.id)?.evidenceEpoch ?? 0))
    if ((item.evidenceEpoch ?? 0) < epoch && item.verification.status === 'passed') markNeedsReview(item, '并发核查失败：成功回执需重新核实', now, writerId)
    if (item.evidenceEpoch !== undefined || epoch > 0) item.evidenceEpoch = epoch
    if (item.scopeRevision !== undefined) item.scopeRevision = Math.max(...[base, mine, theirs].map(state => state.workItems.find(entry => entry.id === item.id)?.scopeRevision ?? 0))
    const before = base.workItems.find(entry => entry.id === item.id)
    if (before && JSON.stringify(before.acceptanceCriteria) !== JSON.stringify(item.acceptanceCriteria) && ['done', 'verified'].includes(item.status)) markNeedsReview(item, '验收条目变化：原验证需复核', now, writerId)
  }
  return assertValidState(merged)
}
