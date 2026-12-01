/** Evidence and coverage freshness. Pure: hashes and timestamps are supplied by the caller. */

import { COVERAGE } from './constants.js'
import { isIsoTimestamp } from './state.js'

/**
 * Compare the project file with the current thread and re-check recorded file hashes.
 * `threadCreatedAt` must be the current session's real creation time; it is
 * deliberately not defaulted to the timestamp stored in the brief. Missing
 * session metadata is reported as unknown coverage instead of pretending that
 * the previous writer's observation describes this thread.
 * @param {object} state valid guide state.
 * @param {{threadCreatedAt?: string, sessionId?: string|null, evidenceHashes?: Record<string, string>}} [options]
 * @returns {{stale: boolean, staleReason: string|null, reasons: string[], coverage: string, warnings: string[]}}
 */
export function computeFreshness(state, options = {}) {
  const reasons = []
  if (state.basis.stale === true) reasons.push(state.basis.staleReason ?? 'state marked stale')
  const hashes = options.evidenceHashes ?? {}
  for (const item of state.workItems) {
    for (const evidence of item.evidence) {
      if (evidence.kind !== 'file' || typeof evidence.hash !== 'string') continue
      const actual = hashes[evidence.ref]
      if (typeof actual === 'string' && actual !== evidence.hash) {
        reasons.push(`evidence changed: ${evidence.ref}`)
      }
    }
  }

  const threadCreatedAt = options.threadCreatedAt
  const observedAt = state.basis.observedThrough.at
  const observedSessionId = state.basis.observedThrough.sessionId
  const sameSession = typeof options.sessionId === 'string'
    && typeof observedSessionId === 'string'
    && options.sessionId === observedSessionId
  let coverage = 'unknown'
  if (isIsoTimestamp(threadCreatedAt) && isIsoTimestamp(observedAt)) {
    const threadTime = Date.parse(threadCreatedAt)
    const observedTime = Date.parse(observedAt)
    if (sameSession && observedTime >= threadTime) coverage = 'current'
    else if (threadTime > observedTime) coverage = 'state-behind-thread'
    else if (observedTime > threadTime) coverage = 'thread-behind-state'
    else coverage = 'current'
  }
  if (!COVERAGE.includes(coverage)) coverage = 'unknown'

  const warnings = []
  if (!isIsoTimestamp(threadCreatedAt)) {
    warnings.push('缺少当前会话创建时间：无法可靠判断简报是否落后，未知覆盖不能当作已核对')
  } else if (coverage === 'state-behind-thread') {
    warnings.push('线程比观察记录新：先核对影响当前判断的来源，说明覆盖限制；可以只读解释与提出暂定建议，写回观察需要既有写权限')
  } else if (coverage === 'thread-behind-state') {
    warnings.push('项目文件比线程新：文件里有本线程没看到的细节，推荐时要说明')
  }
  return {
    stale: reasons.length > 0,
    staleReason: reasons[0] ?? null,
    reasons,
    coverage,
    warnings,
  }
}

/**
 * Mark a state as stale; the caller writes it back with its normal update path.
 * @param {object} state
 * @param {string} reason
 * @returns {object} copy with basis.stale set.
 */
export function markStale(state, reason) {
  if (typeof reason !== 'string' || reason.trim() === '') throw new TypeError('reason is required')
  return {
    ...state,
    basis: { ...state.basis, stale: true, staleReason: reason },
  }
}
