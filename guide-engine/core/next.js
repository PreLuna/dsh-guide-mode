/** Deterministic, eligibility-first next-step selection. Pure: no model call, no IO. */

import { UNKNOWN_RELEVANCE_LABELS, WORK_ITEM_LABELS } from './constants.js'

const KIND_RANK = { unknown: 0, verify: 1, continue: 2, start: 3 }

function focusFirst(items, currentFocus) {
  if (currentFocus === null || currentFocus === undefined) return items
  return [...items].sort((left, right) => Number(right.id === currentFocus) - Number(left.id === currentFocus))
}

function relevanceOf(item) {
  return item?.goalRelevance ?? 'current'
}

function unknownRelevanceOf(unknown) {
  return unknown?.relevance ?? 'current'
}

function preconditionBlock(item) {
  const list = Array.isArray(item.preconditions) ? item.preconditions : []
  return list.find((entry) => entry.status !== 'met')
}

/**
 * Evaluate what can actually be done now.
 * Priority is only a reference: goal relevance, preconditions, actionability and
 * unknown relevance filter the candidate set first.
 * @param {object} state valid guide state.
 * @returns {{eligible: Array<object>, waiting: Array<object>, skipped: Array<object>}}
 */
export function evaluateCandidates(state) {
  const items = Array.isArray(state.workItems) ? state.workItems : []
  const unknowns = Array.isArray(state.unknowns) ? state.unknowns : []
  const currentFocus = state.currentFocus ?? null
  const firstWorkItemId = items[0]?.id ?? null
  const eligible = []
  const waiting = []
  const skipped = []

  for (const item of items) {
    if (relevanceOf(item) !== 'current') {
      skipped.push({ kind: 'out-of-scope', id: item.id, workItemId: item.id, reason: `目标关联：${relevanceOf(item)}` })
      continue
    }
    if (item.status === 'blocked') {
      waiting.push({ kind: 'blocked', id: item.id, workItemId: item.id, reason: item.note ?? '阻塞，等待外部条件' })
      continue
    }
    if (item.status === 'deferred') {
      waiting.push({ kind: 'deferred', id: item.id, workItemId: item.id, reason: item.note ?? '暂缓' })
      continue
    }
    if (item.status === 'verified') {
      skipped.push({ kind: 'verified', id: item.id, workItemId: item.id, reason: '已验证' })
      continue
    }
    const blockedBy = preconditionBlock(item)
    if (blockedBy) {
      skipped.push({
        kind: 'precondition',
        id: item.id,
        workItemId: item.id,
        reason: `前置未满足：${blockedBy.text}（${blockedBy.status}）`,
      })
      continue
    }
    if (item.status === 'done') {
      eligible.push({ kind: 'verify', id: item.id, workItemId: item.id, title: item.title, item })
      continue
    }
    if (item.status === 'doing') {
      eligible.push({ kind: 'continue', id: item.id, workItemId: item.id, title: item.title, item })
      continue
    }
    if (item.status === 'todo') {
      eligible.push({ kind: 'start', id: item.id, workItemId: item.id, title: item.title, item })
    }
  }

  if (firstWorkItemId !== null) {
    const anchorCandidate = eligible.find((entry) => entry.kind === 'continue' || entry.kind === 'start')
      ?? eligible.find((entry) => entry.kind === 'verify')
    const unknownAnchor = anchorCandidate?.workItemId ?? currentFocus ?? firstWorkItemId
    for (const unknown of unknowns) {
      if (unknown.status !== 'open') {
        skipped.push({ kind: 'resolved-unknown', id: unknown.id, workItemId: unknownAnchor, reason: `未知已${unknown.status}` })
        continue
      }
      if (unknownRelevanceOf(unknown) !== 'current') {
        waiting.push({
          kind: 'future-unknown',
          id: unknown.id,
          workItemId: unknownAnchor,
          reason: `以后才需要考虑：${UNKNOWN_RELEVANCE_LABELS.future}`,
        })
        continue
      }
      eligible.push({
        kind: 'unknown',
        id: unknown.id,
        workItemId: unknownAnchor,
        title: unknown.question,
        unknown,
      })
    }
  }

  const ordered = focusFirst(eligible, currentFocus).sort((left, right) => {
    const rank = (KIND_RANK[left.kind] ?? 9) - (KIND_RANK[right.kind] ?? 9)
    if (rank !== 0) return rank
    return Number(right.workItemId === currentFocus) - Number(left.workItemId === currentFocus)
  })
  return { eligible: ordered, waiting, skipped }
}

/**
 * Rank eligible candidates only. Kept as a convenience for callers that only
 * need the ordering; `selectNext` also returns waiting/skipped.
 * @param {object} state
 * @returns {Array<object>}
 */
export function rankCandidates(state) {
  return evaluateCandidates(state).eligible
}

function actionOf(candidate) {
  switch (candidate.kind) {
    case 'unknown':
      return `查清：${candidate.title}`
    case 'verify':
      return `验证：${candidate.title}`
    case 'continue':
      return `继续：${candidate.title}`
    default:
      return `开始：${candidate.title}`
  }
}

function whyOf(candidate) {
  if (candidate.kind === 'unknown') return `影响当前决定：${candidate.unknown.affects}`
  if (candidate.kind === 'verify') return '已完成但未验证；需要核对证据'
  return candidate.item.outcome ? `做完能解决：${candidate.item.outcome}` : candidate.item.why
}

function criteriaOf(candidate) {
  if (candidate.kind === 'unknown') return '形成结论，并写回 unknown 的 resolved'
  if (candidate.kind === 'verify') return '按证据核对完成标准，结果写回 verification'
  return '满足完成标准，并有可核对的证据'
}

function roadmapOf(candidates, state) {
  return candidates.slice(0, 3).map((candidate) => {
    if (candidate.kind === 'unknown') return `U:${candidate.id} ${candidate.title}`
    const status = state.workItems.find((item) => item.id === candidate.workItemId)?.status
    return `${candidate.kind}:${candidate.id} ${candidate.title}（${WORK_ITEM_LABELS[status] ?? status}）`
  })
}

/**
 * Choose one next step plus waiting/skipped context.
 * @param {object} state valid guide state.
 * @returns {{next: object|null, alternatives: Array<object>, roadmap: string[], waiting: Array<object>, skipped: Array<object>, conclude: boolean, reason: string}}
 */
export function selectNext(state) {
  const { eligible, waiting, skipped } = evaluateCandidates(state)
  const needsSetup = (state.workItems ?? []).length === 0
  if (eligible.length === 0) {
    const blocked = waiting.some((entry) => entry.kind === 'blocked')
    const paused = waiting.some((entry) => entry.kind === 'deferred')
    const needsConditions = skipped.some((entry) => entry.kind === 'precondition')
    const conclude = !needsSetup && !blocked && !paused && !needsConditions
    const reason = needsSetup
      ? '尚未拆出工作项：先澄清目标和范围，再形成工作项'
      : blocked
        ? '有阻塞项或外部依赖，当前没有可立即行动的本地工作'
        : needsConditions
          ? '工作项的前置条件未满足：补条件或等待，不能当作结束'
          : paused
            ? '用户暂缓了当前工作项'
            : '本轮目标已达到或没有当前可推进项'
    return {
      next: null,
      alternatives: [],
      roadmap: [],
      waiting,
      skipped,
      needsSetup,
      needsConditions,
      paused,
      conclude,
      reason,
    }
  }
  const [top, ...rest] = eligible
  return {
    next: {
      kind: top.kind,
      ...top.kind === 'unknown' ? { unknownId: top.id } : {},
      workItemId: top.workItemId,
      action: actionOf(top),
      why: whyOf(top),
      criteria: criteriaOf(top),
      decision: { needed: false },
      skill: { name: null, mode: 'none', state: 'none' },
    },
    alternatives: rest.slice(0, 2).map((candidate) => ({
      kind: candidate.kind,
      id: candidate.id,
      workItemId: candidate.workItemId,
      reason: candidate.kind === 'unknown' ? candidate.unknown.affects : candidate.item?.why,
    })),
    roadmap: roadmapOf(eligible, state),
    waiting,
    skipped,
    needsSetup: false,
    needsConditions: false,
    paused: false,
    conclude: false,
    reason: top.kind === 'unknown' ? top.unknown.affects : top.item?.why ?? '',
  }
}

/**
 * Recompute `next` when it points at a work item that is no longer a valid
 * target (verified, blocked, deferred, or out of scope), or at an unknown that
 * has since been resolved/deferred. Unknown next steps carry `unknownId`; older
 * states without it are matched by their `查清：<question>` action.
 * @param {object} state valid guide state.
 * @returns {object} the same state or a shallow copy with a refreshed next.
 */
export function reconcileNext(state) {
  const items = Array.isArray(state.workItems) ? state.workItems : []
  const unknowns = Array.isArray(state.unknowns) ? state.unknowns : []
  const current = items.find((item) => item.id === state.next?.workItemId)
  const focus = items.find((item) => item.id === state.currentFocus)
  const inactive = (item) => item !== undefined && (
    item.status === 'verified'
    || item.status === 'blocked'
    || item.status === 'deferred'
    || (item.goalRelevance !== undefined && item.goalRelevance !== 'current')
  )
  const nextUnknown = state.next?.kind === 'unknown'
    ? unknowns.find((unknown) => unknown.id === state.next.unknownId)
      ?? unknowns.find((unknown) => state.next.action === `查清：${unknown.question}`)
    : undefined
  if (state.next?.kind === 'unknown' && nextUnknown === undefined) return state
  const unknownInactive = nextUnknown !== undefined && nextUnknown.status !== 'open'
  if (state.next?.kind === 'unknown' && !unknownInactive) {
    if (!inactive(focus)) return state
    const work = evaluateCandidates(state).eligible.find((candidate) => candidate.kind !== 'unknown')
    return work === undefined ? state : { ...state, currentFocus: work.workItemId }
  }
  if (!unknownInactive && (current === undefined || !inactive(current))) return state

  const result = selectNext(state)
  if (result.next === null) return { ...state, next: null }
  const nextState = { ...state, next: result.next }
  if (unknownInactive || focus === undefined || inactive(focus)) {
    nextState.currentFocus = result.next.workItemId
  }
  return nextState
}
