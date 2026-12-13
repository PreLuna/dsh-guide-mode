/**
 * In-run question bridge for guidance children (W5-ASK).
 *
 * The host's own `ask_user_question` is refused for delegated sessions
 * (`DELEGATED_CALLER`), so the panel provides the same interaction locally:
 * a tool call parks on a promise, the client shows one card, and the answer
 * resolves that promise in the same turn.
 *
 * This module is transport only. It never reads project state and never grants
 * anything: an answer is data returned to the model, and the caller decides
 * what that data means. Only one question may be pending per guide child; a
 * second ask supersedes the first rather than producing two cards.
 */

import { randomUUID } from 'node:crypto'

/** Default wait; a user may simply not be looking at the panel. */
export const DEFAULT_ASK_TIMEOUT_MS = 600_000
export const MIN_ASK_TIMEOUT_MS = 10_000
export const MAX_ASK_TIMEOUT_MS = 1_800_000
export const MAX_OPTIONS = 5
export const MAX_QUESTION_CHARS = 2_000

/**
 * Normalize the timeout a tool passes in.
 * @param {unknown} value
 * @param {number} [minimum]
 * @returns {number}
 */
export function askTimeoutMs(value, minimum = MIN_ASK_TIMEOUT_MS) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return DEFAULT_ASK_TIMEOUT_MS
  return Math.min(MAX_ASK_TIMEOUT_MS, Math.max(minimum, Math.floor(number)))
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * Validate the question payload. Throws a plain Error with a stable code-like
 * prefix; the tool converts it into a failed result instead of parking on an
 * impossible card.
 * @param {{ question: string, options?: Array<object>, allowCustom?: boolean, customLabel?: string }} input
 */
export function normalizeQuestion(input) {
  const question = typeof input?.question === 'string' ? input.question.trim() : ''
  if (question === '') throw new Error('GUIDE_ASK_INVALID: question 必须是非空字符串')
  if (question.length > MAX_QUESTION_CHARS) throw new Error('GUIDE_ASK_INVALID: question 过长')
  const raw = Array.isArray(input?.options) ? input.options : []
  if (raw.length < 2 || raw.length > MAX_OPTIONS) throw new Error('GUIDE_ASK_INVALID: options 需要 2–5 项')
  const seen = new Set()
  const options = raw.map((option, index) => {
    const id = typeof option?.id === 'string' ? option.id.trim() : ''
    const label = typeof option?.label === 'string' ? option.label.trim() : ''
    if (id === '' || label === '') throw new Error(`GUIDE_ASK_INVALID: options[${index}] 需要 id 和 label`)
    if (seen.has(id)) throw new Error(`GUIDE_ASK_INVALID: options 的 id 重复：${id}`)
    seen.add(id)
    return {
      id,
      label,
      description: typeof option?.description === 'string' ? option.description.trim() : '',
    }
  })
  const allowCustom = input?.allowCustom !== false
  const customLabel = nonEmptyString(input?.customLabel) ? input.customLabel.trim() : ''
  return { question, options, allowCustom, customLabel }
}

/**
 * One transport-only question service. The panel host provides the result
 * through an HTTP route; the client never mutates any authorization state.
 *
 * @param {{ now?: () => number }} [options]
 */
export function createQuestionService({ now = Date.now, minimumTimeoutMs = MIN_ASK_TIMEOUT_MS } = {}) {
  /** @type {Map<string, object>} childId -> pending record */
  const pending = new Map()

  function settled(record, result) {
    if (record.finished) return
    record.finished = true
    clearTimeout(record.timer)
    if (pending.get(record.childId) === record) pending.delete(record.childId)
    record.resolve({ questionId: record.questionId, at: now(), ...result })
  }

  /**
   * Park one question until answered, superseded, cancelled or timed out.
   * @param {object} input `{ childId, parentSessionId?, question, options, allowCustom, customLabel, timeoutMs }`
   * @returns {Promise<{status: string, questionId: string, at: number, choiceId?: string, customText?: string}>}
   */
  function ask(input) {
    const childId = typeof input?.childId === 'string' ? input.childId.trim() : ''
    if (childId === '') return Promise.reject(new Error('GUIDE_ASK_INVALID: childId 不能为空'))
    const parentSessionId = typeof input?.parentSessionId === 'string' && input.parentSessionId.trim() !== ''
      ? input.parentSessionId.trim() : null
    const kind = input?.kind === 'checkpoint' ? 'checkpoint' : 'decision'
    const normalized = normalizeQuestion(input)
    const previous = pending.get(childId)
    if (previous !== undefined) settled(previous, { status: 'superseded' })

    const questionId = randomUUID()
    const timeoutMs = askTimeoutMs(input?.timeoutMs, minimumTimeoutMs)
    let resolve
    const promise = new Promise((done) => { resolve = done })
    const record = {
      questionId,
      childId,
      parentSessionId,
      kind,
      ...normalized,
      askedAt: now(),
      expiresAt: now() + timeoutMs,
      finished: false,
      resolve,
      timer: null,
    }
    record.timer = setTimeout(() => settled(record, { status: 'timeout' }), timeoutMs)
    pending.set(childId, record)
    return promise
  }

  function cardOf(record) {
    return {
      questionId: record.questionId,
      childId: record.childId,
      kind: record.kind,
      question: record.question,
      options: record.options.map(option => ({ ...option })),
      allowCustom: record.allowCustom,
      customLabel: record.customLabel,
      askedAt: record.askedAt,
      expiresAt: record.expiresAt,
    }
  }

  /** The sanitized card payload for one child, or null. */
  function peek(childId) {
    const record = typeof childId === 'string' ? pending.get(childId) : undefined
    return record === undefined ? null : cardOf(record)
  }

  /**
   * The newest pending question for one parent session, even when the child is
   * not in the client's visible-thread list. The caller must still verify the
   * child's guide identity before showing it.
   */
  function peekParent(parentSessionId) {
    if (typeof parentSessionId !== 'string' || parentSessionId === '') return null
    let newest = null
    for (const record of pending.values()) {
      if (record.parentSessionId !== parentSessionId) continue
      if (newest === null || record.askedAt > newest.askedAt) newest = record
    }
    return newest === null ? null : cardOf(newest)
  }

  /**
   * Resolve one pending question. A stale id (the card was superseded) is
   * rejected instead of answering a question the user did not see.
   * @param {string} childId
   * @param {{ questionId: string, choiceId?: string|null, customText?: string|null }} answer
   */
  function answer(childId, answer) {
    const record = typeof childId === 'string' ? pending.get(childId) : undefined
    if (record === undefined) return { ok: false, code: 'GUIDE_ASK_UNKNOWN' }
    if (typeof answer?.questionId !== 'string' || answer.questionId !== record.questionId) {
      return { ok: false, code: 'GUIDE_ASK_STALE' }
    }
    const choiceId = typeof answer.choiceId === 'string' && answer.choiceId !== '' ? answer.choiceId : null
    const customText = typeof answer.customText === 'string' ? answer.customText.trim() : ''
    if (choiceId === null && customText === '') return { ok: false, code: 'GUIDE_ASK_EMPTY' }
    if (choiceId !== null && customText !== '') return { ok: false, code: 'GUIDE_ASK_AMBIGUOUS' }
    if (choiceId !== null && !record.options.some(option => option.id === choiceId)) {
      return { ok: false, code: 'GUIDE_ASK_UNKNOWN_CHOICE' }
    }
    if (customText !== '' && !record.allowCustom) return { ok: false, code: 'GUIDE_ASK_CUSTOM_DISABLED' }
    if (customText.length > MAX_QUESTION_CHARS) return { ok: false, code: 'GUIDE_ASK_INVALID' }
    settled(record, { status: 'answered', choiceId, customText: customText === '' ? null : customText })
    return { ok: true, code: null }
  }

  /** Resolve as aborted (turn cancelled). */
  function cancel(childId, reason = 'aborted') {
    const record = typeof childId === 'string' ? pending.get(childId) : undefined
    if (record === undefined) return false
    settled(record, { status: reason === 'superseded' ? 'superseded' : 'aborted' })
    return true
  }

  function currentFor(childId, questionId) {
    const record = typeof childId === 'string' ? pending.get(childId) : undefined
    if (record === undefined) return { error: 'GUIDE_ASK_UNKNOWN' }
    if (typeof questionId !== 'string' || questionId !== record.questionId) return { error: 'GUIDE_ASK_STALE' }
    return { record }
  }

  /**
   * Normal question only: a completed skip (empty answer, never permission).
   * Checkpoints cannot be skipped; they must use pause so authority is revoked.
   */
  function skip(childId, questionId) {
    const found = currentFor(childId, questionId)
    if (found.error !== undefined) return { ok: false, code: found.error }
    if (found.record.kind === 'checkpoint') return { ok: false, code: 'GUIDE_ASK_SKIP_CHECKPOINT' }
    settled(found.record, { status: 'skipped' })
    return { ok: true, code: null }
  }

  /**
   * Checkpoint only: stop now and let the guide explain. The tool revokes the
   * execute authority after it receives this status.
   */
  function pause(childId, questionId) {
    const found = currentFor(childId, questionId)
    if (found.error !== undefined) return { ok: false, code: found.error }
    if (found.record.kind !== 'checkpoint') return { ok: false, code: 'GUIDE_ASK_PAUSE_NOT_CHECKPOINT' }
    settled(found.record, { status: 'paused' })
    return { ok: true, code: null }
  }

  /** Drop every pending question (host shutdown). */
  function clear() {
    for (const record of [...pending.values()]) settled(record, { status: 'aborted' })
    pending.clear()
  }

  return { ask, peek, peekParent, answer, skip, pause, cancel, clear, size: () => pending.size }
}
