/** Parse, validate, and render `.guide/PROJECT.md`. Pure: no IO, no time, no random. */

import {
  AUTHORIZATION_SCOPES,
  CONFLICT_STATUSES,
  COVERAGE,
  COVERAGE_LABELS,
  DECIDED_BY,
  DECISION_LABELS,
  EVIDENCE_KINDS,
  GOAL_RELEVANCE,
  GOAL_RELEVANCE_LABELS,
  PRECONDITION_STATUSES,
  SKILL_MODES,
  SKILL_PHASES,
  SKILL_STATES,
  STATE_SCHEMA,
  UNKNOWN_RELEVANCE,
  UNKNOWN_RELEVANCE_LABELS,
  UNKNOWN_STATUSES,
  VERIFICATION_LABELS,
  VERIFICATION_STATUSES,
  WORK_ITEM_LABELS,
  WORK_ITEM_STATUSES,
  WRITER_KINDS,
} from './constants.js'
import { GuideStateError } from './errors.js'
import { validateContractItem } from './contract.js'

const BLOCK_START = '<!-- guide-state'
const BLOCK_END = '-->'
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/

/** Whether a value is an ISO-8601 timestamp with a zone. */
export function isIsoTimestamp(value) {
  return typeof value === 'string' && ISO_RE.test(value) && !Number.isNaN(Date.parse(value))
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function error(errors, path, message, code = 'GUIDE_STATE_INVALID') {
  errors.push({ path, message, code })
}

function requiredString(errors, value, path, code) {
  if (typeof value !== 'string' || value.trim() === '') error(errors, path, 'must be a non-empty string', code)
}

function stringArray(errors, value, path) {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    error(errors, path, 'must be an array of strings')
  }
}

function enumValue(errors, value, allowed, path) {
  if (!allowed.includes(value)) error(errors, path, `must be one of: ${allowed.join(', ')}`)
}

function validateEvidence(errors, evidence, path) {
  if (!isObject(evidence)) {
    error(errors, path, 'must be an object')
    return
  }
  enumValue(errors, evidence.kind, EVIDENCE_KINDS, `${path}.kind`)
  requiredString(errors, evidence.ref, `${path}.ref`, 'GUIDE_EVIDENCE_INVALID')
  if (!isIsoTimestamp(evidence.at)) error(errors, `${path}.at`, 'must be an ISO-8601 timestamp', 'GUIDE_EVIDENCE_INVALID')
  if (evidence.hash !== undefined && (typeof evidence.hash !== 'string' || !evidence.hash.startsWith('sha256:'))) {
    error(errors, `${path}.hash`, 'must be a sha256: string', 'GUIDE_EVIDENCE_INVALID')
  }
  if (evidence.note !== undefined && typeof evidence.note !== 'string') {
    error(errors, `${path}.note`, 'must be a string', 'GUIDE_EVIDENCE_INVALID')
  }
  if (evidence.kind === 'confirmation' && (typeof evidence.ref !== 'string' || evidence.ref.trim() === '')) {
    error(errors, `${path}.ref`, 'confirmation evidence needs a non-empty ref', 'GUIDE_EVIDENCE_INVALID')
  }
}

function validateVerification(errors, verification, path) {
  if (!isObject(verification)) {
    error(errors, path, 'must be an object')
    return
  }
  enumValue(errors, verification.status, VERIFICATION_STATUSES, `${path}.status`)
  if (verification.checkedAt !== undefined && !isIsoTimestamp(verification.checkedAt)) {
    error(errors, `${path}.checkedAt`, 'must be an ISO-8601 timestamp')
  }
  if (verification.method !== undefined && typeof verification.method !== 'string') {
    error(errors, `${path}.method`, 'must be a string')
  }
}

function validateWorkItem(errors, item, path, ids) {
  if (!isObject(item)) {
    error(errors, path, 'must be an object')
    return
  }
  requiredString(errors, item.id, `${path}.id`, 'GUIDE_WORK_ITEM_INVALID')
  if (typeof item.id === 'string') {
    if (ids.has(item.id)) error(errors, `${path}.id`, `duplicate work item id ${item.id}`, 'GUIDE_WORK_ITEM_INVALID')
    ids.add(item.id)
  }
  requiredString(errors, item.title, `${path}.title`, 'GUIDE_WORK_ITEM_INVALID')
  requiredString(errors, item.why, `${path}.why`, 'GUIDE_WORK_ITEM_INVALID')
  validateContractItem(item, path, errors)
  enumValue(errors, item.status, WORK_ITEM_STATUSES, `${path}.status`)
  if (!Array.isArray(item.evidence)) {
    error(errors, `${path}.evidence`, 'must be an array')
  } else {
    item.evidence.forEach((entry, index) => validateEvidence(errors, entry, `${path}.evidence[${index}]`))
  }
  validateVerification(errors, item.verification, `${path}.verification`)
  if (!isIsoTimestamp(item.updatedAt)) error(errors, `${path}.updatedAt`, 'must be an ISO-8601 timestamp')
  requiredString(errors, item.updatedBy, `${path}.updatedBy`)
  if (item.note !== undefined && typeof item.note !== 'string') error(errors, `${path}.note`, 'must be a string')
  if (item.completionCriteria !== undefined && typeof item.completionCriteria !== 'string') {
    error(errors, `${path}.completionCriteria`, 'must be a string')
  }
  if (item.outcome !== undefined && typeof item.outcome !== 'string') error(errors, `${path}.outcome`, 'must be a string')
  if (item.parentWorkItemId !== undefined && typeof item.parentWorkItemId !== 'string') {
    error(errors, `${path}.parentWorkItemId`, 'must be a string')
  }
  if (item.goalRelevance !== undefined) enumValue(errors, item.goalRelevance, GOAL_RELEVANCE, `${path}.goalRelevance`)
  if (item.preconditions !== undefined) {
    if (!Array.isArray(item.preconditions)) {
      error(errors, `${path}.preconditions`, 'must be an array')
    } else {
      item.preconditions.forEach((precondition, index) => {
        if (!isObject(precondition)) {
          error(errors, `${path}.preconditions[${index}]`, 'must be an object')
          return
        }
        requiredString(errors, precondition.text, `${path}.preconditions[${index}].text`)
        enumValue(errors, precondition.status, PRECONDITION_STATUSES, `${path}.preconditions[${index}].status`)
      })
    }
  }
  if (item.authorization !== undefined) {
    if (!isObject(item.authorization)) {
      error(errors, `${path}.authorization`, 'must be an object')
    } else {
      if (typeof item.authorization.granted !== 'boolean') error(errors, `${path}.authorization.granted`, 'must be a boolean')
      enumValue(errors, item.authorization.scope, AUTHORIZATION_SCOPES, `${path}.authorization.scope`)
      enumValue(errors, item.authorization.grantedBy, DECIDED_BY, `${path}.authorization.grantedBy`)
      if (!isIsoTimestamp(item.authorization.at)) error(errors, `${path}.authorization.at`, 'must be an ISO-8601 timestamp')
      if (item.authorization.note !== undefined && typeof item.authorization.note !== 'string') {
        error(errors, `${path}.authorization.note`, 'must be a string')
      }
    }
  }
  const evidence = Array.isArray(item.evidence) ? item.evidence : []
  if (item.status === 'done' && evidence.length === 0) {
    error(errors, `${path}.status`, 'done requires at least one evidence entry', 'GUIDE_INVALID_TRANSITION')
  }
  if (item.status === 'verified') {
    if (item.verification?.status !== 'passed') {
      error(errors, `${path}.verification.status`, 'verified requires verification.status = passed', 'GUIDE_INVALID_TRANSITION')
    }
    if (item.verification?.method === 'user confirmation'
      && !evidence.some((entry) => entry?.kind === 'confirmation')) {
      error(errors, `${path}.verification.method`, 'user confirmation requires a confirmation evidence entry', 'GUIDE_VERIFICATION_INVALID')
    }
  }
  if ((item.status === 'blocked' || item.status === 'deferred')
    && (typeof item.note !== 'string' || item.note.trim() === '')) {
    error(errors, `${path}.note`, `${item.status} requires a note`, 'GUIDE_INVALID_TRANSITION')
  }
}

function validateDecision(errors, decision, path, ids) {
  if (!isObject(decision)) {
    error(errors, path, 'must be an object')
    return
  }
  requiredString(errors, decision.id, `${path}.id`)
  if (typeof decision.id === 'string') {
    if (ids.has(decision.id)) error(errors, `${path}.id`, `duplicate decision id ${decision.id}`)
    ids.add(decision.id)
  }
  requiredString(errors, decision.question, `${path}.question`)
  requiredString(errors, decision.choice, `${path}.choice`)
  enumValue(errors, decision.decidedBy, DECIDED_BY, `${path}.decidedBy`)
  requiredString(errors, decision.rationale, `${path}.rationale`)
  if (!isIsoTimestamp(decision.at)) error(errors, `${path}.at`, 'must be an ISO-8601 timestamp')
}

function validateUnknown(errors, unknown, path, ids) {
  if (!isObject(unknown)) {
    error(errors, path, 'must be an object')
    return
  }
  requiredString(errors, unknown.id, `${path}.id`)
  if (typeof unknown.id === 'string') {
    if (ids.has(unknown.id)) error(errors, `${path}.id`, `duplicate unknown id ${unknown.id}`)
    ids.add(unknown.id)
  }
  requiredString(errors, unknown.question, `${path}.question`)
  requiredString(errors, unknown.affects, `${path}.affects`)
  enumValue(errors, unknown.status, UNKNOWN_STATUSES, `${path}.status`)
  if (!isIsoTimestamp(unknown.at)) error(errors, `${path}.at`, 'must be an ISO-8601 timestamp')
  if (unknown.relevance !== undefined) enumValue(errors, unknown.relevance, UNKNOWN_RELEVANCE, `${path}.relevance`)
  if (unknown.resolution !== undefined && typeof unknown.resolution !== 'string') {
    error(errors, `${path}.resolution`, 'must be a string')
  }
  if (unknown.resolvedAt !== undefined && !isIsoTimestamp(unknown.resolvedAt)) {
    error(errors, `${path}.resolvedAt`, 'must be an ISO-8601 timestamp')
  }
}

function validateSkillEvents(errors, events, workItemIds) {
  if (events === undefined) return
  if (!Array.isArray(events)) {
    error(errors, 'skillEvents', 'must be an array')
    return
  }
  const ids = new Set()
  events.forEach((event, index) => {
    const path = `skillEvents[${index}]`
    if (!isObject(event)) {
      error(errors, path, 'must be an object')
      return
    }
    requiredString(errors, event.id, `${path}.id`)
    if (typeof event.id === 'string') {
      if (ids.has(event.id)) error(errors, `${path}.id`, `duplicate skill event id ${event.id}`)
      ids.add(event.id)
    }
    requiredString(errors, event.workItemId, `${path}.workItemId`, 'GUIDE_WORK_ITEM_NOT_FOUND')
    if (typeof event.workItemId === 'string' && !workItemIds.has(event.workItemId)) {
      error(errors, `${path}.workItemId`, `unknown work item ${event.workItemId}`, 'GUIDE_WORK_ITEM_NOT_FOUND')
    }
    requiredString(errors, event.skill, `${path}.skill`)
    enumValue(errors, event.phase, SKILL_PHASES, `${path}.phase`)
    if (!isIsoTimestamp(event.at)) error(errors, `${path}.at`, 'must be an ISO-8601 timestamp')
    requiredString(errors, event.by, `${path}.by`)
    if (event.ref !== undefined && typeof event.ref !== 'string') error(errors, `${path}.ref`, 'must be a string')
    if (event.note !== undefined && typeof event.note !== 'string') error(errors, `${path}.note`, 'must be a string')
  })
}

function validateNext(errors, next, workItemIds) {
  if (next === null) return
  if (!isObject(next)) {
    error(errors, 'next', 'must be an object or null')
    return
  }
  requiredString(errors, next.workItemId, 'next.workItemId', 'GUIDE_WORK_ITEM_NOT_FOUND')
  if (typeof next.workItemId === 'string' && !workItemIds.has(next.workItemId)) {
    error(errors, 'next.workItemId', `unknown work item ${next.workItemId}`, 'GUIDE_WORK_ITEM_NOT_FOUND')
  }
  requiredString(errors, next.action, 'next.action')
  requiredString(errors, next.why, 'next.why')
  requiredString(errors, next.criteria, 'next.criteria')
  if (!isObject(next.decision)) {
    error(errors, 'next.decision', 'must be an object')
  } else if (next.decision.needed === true) {
    requiredString(errors, next.decision.question, 'next.decision.question')
    if (!Array.isArray(next.decision.options) || next.decision.options.length === 0) {
      error(errors, 'next.decision.options', 'needs at least one option')
    } else {
      next.decision.options.forEach((option, index) => {
        if (!isObject(option)) {
          error(errors, `next.decision.options[${index}]`, 'must be an object')
          return
        }
        requiredString(errors, option.label, `next.decision.options[${index}].label`)
        requiredString(errors, option.consequence, `next.decision.options[${index}].consequence`)
      })
    }
    requiredString(errors, next.decision.recommended, 'next.decision.recommended')
  } else if (next.decision.needed !== false) {
    error(errors, 'next.decision.needed', 'must be a boolean')
  }
  if (!isObject(next.skill)) {
    error(errors, 'next.skill', 'must be an object')
  } else {
    if (next.skill.name !== null && typeof next.skill.name !== 'string') {
      error(errors, 'next.skill.name', 'must be a string or null')
    }
    enumValue(errors, next.skill.mode, SKILL_MODES, 'next.skill.mode')
    enumValue(errors, next.skill.state, SKILL_STATES, 'next.skill.state')
  }
}

function validateBasis(errors, basis) {
  if (!isObject(basis)) {
    error(errors, 'basis', 'must be an object')
    return
  }
  requiredString(errors, basis.threadId, 'basis.threadId')
  enumValue(errors, basis.writerKind, WRITER_KINDS, 'basis.writerKind')
  if (!isIsoTimestamp(basis.threadCreatedAt)) error(errors, 'basis.threadCreatedAt', 'must be an ISO-8601 timestamp')
  if (!Number.isInteger(basis.inheritedEventCount) || basis.inheritedEventCount < 0) {
    error(errors, 'basis.inheritedEventCount', 'must be a non-negative integer')
  }
  if (!isObject(basis.observedThrough)) {
    error(errors, 'basis.observedThrough', 'must be an object')
  } else {
    if (!isIsoTimestamp(basis.observedThrough.at)) error(errors, 'basis.observedThrough.at', 'must be an ISO-8601 timestamp')
    if (basis.observedThrough.sessionId !== null && typeof basis.observedThrough.sessionId !== 'string') {
      error(errors, 'basis.observedThrough.sessionId', 'must be a string or null')
    }
    if (basis.observedThrough.turnEndSeq !== null
      && (!Number.isInteger(basis.observedThrough.turnEndSeq) || basis.observedThrough.turnEndSeq < 0)) {
      error(errors, 'basis.observedThrough.turnEndSeq', 'must be a non-negative integer or null')
    }
    stringArray(errors, basis.observedThrough.sources, 'basis.observedThrough.sources')
  }
  if (basis.evidenceCheckedAt !== null && !isIsoTimestamp(basis.evidenceCheckedAt)) {
    error(errors, 'basis.evidenceCheckedAt', 'must be an ISO-8601 timestamp or null')
  }
  if (typeof basis.stale !== 'boolean') error(errors, 'basis.stale', 'must be a boolean')
  if (basis.staleReason !== null && typeof basis.staleReason !== 'string') {
    error(errors, 'basis.staleReason', 'must be a string or null')
  }
  if (basis.stale === true && (typeof basis.staleReason !== 'string' || basis.staleReason.trim() === '')) {
    error(errors, 'basis.staleReason', 'stale = true requires a reason')
  }
  enumValue(errors, basis.coverage, COVERAGE, 'basis.coverage')
}

/**
 * Validate a parsed guide state.
 * @param {unknown} state candidate state.
 * @returns {{ok: boolean, errors: Array<{path: string, message: string, code: string}>, warnings: string[]}}
 */
export function validateState(state) {
  const errors = []
  const warnings = []
  if (!isObject(state)) {
    return { ok: false, errors: [{ path: '', message: 'state must be an object', code: 'GUIDE_STATE_INVALID' }], warnings }
  }
  if (![1, STATE_SCHEMA].includes(state.schema)) error(errors, 'schema', 'must be 1 (legacy) or 2')
  if (!Number.isInteger(state.version) || state.version < 1) error(errors, 'version', 'must be a positive integer')
  if (!isIsoTimestamp(state.updatedAt)) error(errors, 'updatedAt', 'must be an ISO-8601 timestamp')
  requiredString(errors, state.updatedBy, 'updatedBy')

  if (!isObject(state.project)) {
    error(errors, 'project', 'must be an object')
  } else {
    requiredString(errors, state.project.name, 'project.name')
    requiredString(errors, state.project.goal, 'project.goal')
    stringArray(errors, state.project.nonGoals, 'project.nonGoals')
    stringArray(errors, state.project.constraints, 'project.constraints')
  }

  const workItemIds = new Set()
  if (!Array.isArray(state.workItems)) {
    error(errors, 'workItems', 'must be an array')
  } else {
    state.workItems.forEach((item, index) => {
      validateWorkItem(errors, item, `workItems[${index}]`, workItemIds)
      if (state.schema === 2 && item?.authorization !== undefined) error(errors, `workItems[${index}].authorization`, 'v2 authority belongs to the host session')
    })
    for (const item of state.workItems) {
      if (typeof item?.parentWorkItemId === 'string' && !workItemIds.has(item.parentWorkItemId)) {
        error(errors, `workItems.parentWorkItemId`, `unknown parent work item ${item.parentWorkItemId}`, 'GUIDE_WORK_ITEM_NOT_FOUND')
      }
      if ((item?.status === 'done' || item?.status === 'verified')
        && (typeof item.completionCriteria !== 'string' || item.completionCriteria.trim() === '')) {
        warnings.push(`work item ${item.id} is ${item.status} without completionCriteria`)
      }
    }
  }
  if (state.currentFocus !== null && typeof state.currentFocus !== 'string') {
    error(errors, 'currentFocus', 'must be a string or null')
  } else if (typeof state.currentFocus === 'string' && !workItemIds.has(state.currentFocus)) {
    error(errors, 'currentFocus', `unknown work item ${state.currentFocus}`, 'GUIDE_WORK_ITEM_NOT_FOUND')
  }

  const decisionIds = new Set()
  if (!Array.isArray(state.decisions)) error(errors, 'decisions', 'must be an array')
  else state.decisions.forEach((item, index) => validateDecision(errors, item, `decisions[${index}]`, decisionIds))

  const unknownIds = new Set()
  if (!Array.isArray(state.unknowns)) error(errors, 'unknowns', 'must be an array')
  else state.unknowns.forEach((item, index) => validateUnknown(errors, item, `unknowns[${index}]`, unknownIds))

  validateNext(errors, state.next, workItemIds)
  validateBasis(errors, state.basis)
  validateSkillEvents(errors, state.skillEvents, workItemIds)

  if (state.conflicts !== undefined) {
    if (!Array.isArray(state.conflicts)) {
      error(errors, 'conflicts', 'must be an array')
    } else {
      state.conflicts.forEach((conflict, index) => {
        if (!isObject(conflict)) {
          error(errors, `conflicts[${index}]`, 'must be an object')
          return
        }
        if (conflict.status !== undefined) enumValue(errors, conflict.status, CONFLICT_STATUSES, `conflicts[${index}].status`)
      })
    }
  }
  const known = new Set(['schema', 'version', 'updatedAt', 'updatedBy', 'project', 'currentFocus', 'workItems',
    'decisions', 'unknowns', 'next', 'basis', 'conflicts', 'skillEvents'])
  for (const key of Object.keys(state)) if (!known.has(key)) warnings.push(`unknown top-level field: ${key}`)
  return { ok: errors.length === 0, errors, warnings }
}

/**
 * Throw the first validation problem.
 * @param {unknown} state
 * @returns {object} the same state.
 */
export function assertValidState(state) {
  const result = validateState(state)
  if (!result.ok) {
    const first = result.errors[0]
    throw new GuideStateError('GUIDE_STATE_INVALID', `${first.path || 'state'}: ${first.message}`, first.path, result)
  }
  return state
}

/**
 * Split a `.guide/PROJECT.md` document into its JSON state and human part.
 * @param {string} text
 * @returns {{state: object, human: string, block: {start: number, end: number, json: string}}}
 */
export function parseDocument(text) {
  if (typeof text !== 'string') throw new GuideStateError('GUIDE_STATE_INVALID', 'document must be a string')
  const start = text.indexOf(BLOCK_START)
  if (start < 0) throw new GuideStateError('GUIDE_STATE_MISSING_BLOCK', 'no guide-state block found', 'guide-state')
  const end = text.indexOf(BLOCK_END, start + BLOCK_START.length)
  if (end < 0) throw new GuideStateError('GUIDE_STATE_UNTERMINATED_BLOCK', 'guide-state block is not closed', 'guide-state')
  const json = text.slice(start + BLOCK_START.length, end).trim()
  let state
  try {
    state = JSON.parse(json)
  } catch (cause) {
    throw new GuideStateError('GUIDE_STATE_INVALID_JSON', `guide-state is not valid JSON: ${cause.message}`, 'guide-state')
  }
  // One-time migration from the early `knownThrough`/`sources` basis shape.
  if (state?.basis && !state.basis.observedThrough && typeof state.basis.knownThrough === 'string') {
    const { knownThrough, sources, ...rest } = state.basis
    state.basis = {
      ...rest,
      observedThrough: {
        at: knownThrough,
        sessionId: null,
        turnEndSeq: null,
        sources: Array.isArray(sources) ? sources : [],
      },
      evidenceCheckedAt: null,
    }
  }
  return {
    state,
    human: `${text.slice(0, start)}${text.slice(end + BLOCK_END.length)}`.trimEnd(),
    block: { start, end: end + BLOCK_END.length, json },
  }
}

function formatEvidence(evidence) {
  const label = evidence.kind === 'confirmation' ? '用户确认' : evidence.kind
  const note = evidence.note ? `（${evidence.note}）` : ''
  return `${label} ${evidence.ref}${note}`
}

function formatWorkItem(item) {
  const checked = item.status === 'done' || item.status === 'verified' ? 'x' : ' '
  const lines = [`- [${checked}] **${item.id}** ${item.title} — ${WORK_ITEM_LABELS[item.status]}`]
  lines.push(`  - 为什么：${item.why}`)
  if (item.outcome) lines.push(`  - 做完能解决：${item.outcome}`)
  if (item.completionCriteria) lines.push(`  - 完成标准：${item.completionCriteria}`)
  if (item.acceptanceCriteria?.length) for (const criterion of item.acceptanceCriteria) lines.push(`  - ${criterion.id}：${criterion.text}（${criterion.method}${criterion.required === false ? '，可选' : '，必需'}）`)
  if (item.changeRefs?.length) lines.push(`  - 变更：${item.changeRefs.join('、')}`)
  if (item.verification?.legacy) lines.push('  - 此项验收沿用历史记录；未被转换为新版证据或授权。')
  if (item.parentWorkItemId) lines.push(`  - 父工作项：${item.parentWorkItemId}`)
  if (item.goalRelevance && item.goalRelevance !== 'current') {
    lines.push(`  - 目标关联：${GOAL_RELEVANCE_LABELS[item.goalRelevance]}`)
  }
  if (Array.isArray(item.preconditions) && item.preconditions.length > 0) {
    lines.push(`  - 前置：${item.preconditions.map((entry) => `${entry.text}（${entry.status}）`).join('；')}`)
  }
  if (item.authorization) {
    const granted = item.authorization.granted ? '已授权' : '未授权'
    lines.push(`  - 授权：${granted} / ${item.authorization.scope} / ${item.authorization.grantedBy}`)
  }
  if (item.evidence.length > 0) lines.push(`  - 证据：${item.evidence.map(formatEvidence).join('；')}`)
  if (item.verification.status !== 'none') {
    const method = item.verification.method ? ` / ${item.verification.method}` : ''
    lines.push(`  - 验证：${VERIFICATION_LABELS[item.verification.status]}${method}`)
  }
  if (item.note) lines.push(`  - 备注：${item.note}`)
  return lines
}

function formatNext(next, schema) {
  if (next === null && schema === 2) return '- 下一步由 guide_next 根据当前记录计算，本文件不保存推荐。这里为空不代表项目完成；仍需核对进行中、阻塞和暂缓事项。'
  if (next === null) return '- **N1** 暂无下一步：没有登记为当前行动的工作；按 guide_next 的完成/等待/暂缓分类说明，不要把旧动作当作仍有效。'
  const decision = next.decision.needed
    ? `需要你决定：${next.decision.question}`
    : '不需要你决定'
  return `- **N1** ${next.action}（工作项 ${next.workItemId}；${decision}）`
}

function formatBasis(basis, updatedAt) {
  const lines = [
    `- 本文件创建时间：${basis.threadCreatedAt}`,
    `- 文档保存时间：${updatedAt}`,
    `- 事实覆盖到：${basis.observedThrough.at}${basis.observedThrough.sessionId ? `（会话 ${basis.observedThrough.sessionId}${basis.observedThrough.turnEndSeq === null ? '' : ` 第 ${basis.observedThrough.turnEndSeq} 轮`}）` : ''}`,
    `- 证据检查：${basis.evidenceCheckedAt ?? '未检查'}`,
    `- 写入者类型：${basis.writerKind}`,
    `- 覆盖关系：${COVERAGE_LABELS[basis.coverage]}`,
  ]
  if (basis.stale) lines.push(`- 证据可能过期：${basis.staleReason ?? '未说明'}`)
  if (basis.observedThrough.sources.length > 0) lines.push(`- 实际读取：${basis.observedThrough.sources.join('、')}`)
  return lines
}

/**
 * Render human summary plus the machine block.
 * @param {object} state a valid guide state.
 * @returns {string}
 */
export function renderDocument(state) {
  assertValidState(state)
  const current = state.workItems.find((item) => item.id === state.currentFocus)
  const lines = [
    '# 项目简报',
    '',
    `> 更新：${state.updatedAt} · 版本 ${state.version} · 更新者：${state.updatedBy}`,
    `> 写入者类型：${state.basis.writerKind}；覆盖关系：${COVERAGE_LABELS[state.basis.coverage]}`,
    '',
    '## 目标',
    '',
    state.project.goal,
    '',
    '## 现在',
    '',
    current ? `${current.id} ${current.title} — ${WORK_ITEM_LABELS[current.status]}` : '暂无当前工作项',
    '',
    '## 工作项',
    '',
  ]
  for (const item of state.workItems) lines.push(...formatWorkItem(item))
  lines.push('', '## 决策', '')
  for (const decision of state.decisions) {
    lines.push(`- **${decision.id}** ${decision.question} — 决定：${decision.choice}；由：${DECISION_LABELS[decision.decidedBy]}；理由：${decision.rationale}；时间：${decision.at}`)
  }
  lines.push('', '## 未决', '')
  for (const unknown of state.unknowns) {
    const relevance = unknown.relevance && unknown.relevance !== 'current'
      ? `；${UNKNOWN_RELEVANCE_LABELS[unknown.relevance]}` : ''
    lines.push(`- **${unknown.id}** ${unknown.question} — 影响：${unknown.affects}；状态：${unknown.status}${relevance}`)
  }
  if (Array.isArray(state.skillEvents) && state.skillEvents.length > 0) {
    lines.push('', '## 技能记录', '')
    for (const event of state.skillEvents) {
      lines.push(`- **${event.id}** ${event.workItemId} / ${event.skill} / ${event.phase} — ${event.at}（${event.by}）${event.ref ? `；${event.ref}` : ''}`)
    }
  }
  const openConflicts = (state.conflicts ?? []).filter((conflict) => conflict?.status !== 'resolved')
  if (openConflicts.length > 0) {
    lines.push('', '## 冲突与待核实', '')
    for (const conflict of openConflicts) {
      const targets = Array.isArray(conflict.ids) && conflict.ids.length > 0 ? ` ${conflict.ids.join('/')}` : ''
      lines.push(`- [${conflict.status ?? 'open'}] ${conflict.field}${targets}：${conflict.note ?? '需要核对'}`)
    }
  }
  lines.push('', '## 下一步', '', formatNext(state.next, state.schema), '', '## 依据', '')
  lines.push(...formatBasis(state.basis, state.updatedAt))
  lines.push('', BLOCK_START, JSON.stringify(state, null, 2), BLOCK_END, '')
  return lines.join('\n')
}
