/** Evidence and coverage freshness. Pure: hashes and timestamps are supplied by the caller. */

import { COVERAGE } from './constants.js'
import { isIsoTimestamp } from './state.js'

/**
 * Compare the project file with the current thread and re-check recorded file hashes.
 * @param {object} state valid guide state.
 * @param {{threadCreatedAt?: string, evidenceHashes?: Record<string, string>}} [options]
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

  const threadCreatedAt = options.threadCreatedAt ?? state.basis.threadCreatedAt
  const observedAt = state.basis.observedThrough.at
  let coverage = 'unknown'
  if (isIsoTimestamp(threadCreatedAt) && isIsoTimestamp(observedAt)) {
    const threadTime = Date.parse(threadCreatedAt)
    const observedTime = Date.parse(observedAt)
    if (threadTime > observedTime) coverage = 'state-behind-thread'
    else if (observedTime > threadTime) coverage = 'thread-behind-state'
    else coverage = 'current'
  }
  if (!COVERAGE.includes(coverage)) coverage = 'unknown'

  const warnings = []
  if (coverage === 'state-behind-thread') {
    warnings.push('线程比项目文件新：先根据继承历史更新项目简报，再推荐下一步')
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
