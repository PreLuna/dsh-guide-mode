/**
 * Host contract probe for the settlement shield.
 *
 * The reviewed build used to pin sha256 of the host's JavaScript sources. That
 * made every DSH patch release a manual code change and could not distinguish a
 * compatible refactor from a breaking one. This module probes the public API
 * shape instead and reports `{ supported, missing, reason, baseline }`; a
 * mismatch degrades to `unsupported` with a named reason, never silently.
 *
 * Shapes prove nothing about semantics. Semantic checks live in the tests and
 * the isolated-profile smoke run.
 */

/** Baseline the probe was written against (informational, not a gate). */
export const BASELINE = 'dsh >=0.2.2-rc.5 <0.3.0; cordis >=4.1.0 <5.0.0'

/** Host services the shield reads, as `service.method` pairs. */
export const REQUIRED_SERVICES = Object.freeze({
  agents: ['get'],
  sessions: ['get'],
  sessionQuery: ['observeSession'],
})

function readService(ctx, key) {
  try {
    return ctx?.get?.(key)
  } catch {
    return undefined
  }
}

/**
 * Check the shield's public-API contract.
 *
 * @param options - `{ ctx }` probes the live host services when supplied;
 *   without a context only the package-level contract is checked.
 * @returns `{ supported, reason, missing, baseline, foldDescriptor, identityRead }`.
 */
export async function loadHostContracts({ ctx } = {}) {
  const missing = []
  let foldDescriptor
  try {
    const module = await import('@deepseek-ai/dsh-subagent')
    if (typeof module.foldSubagentDescriptor === 'function') foldDescriptor = module.foldSubagentDescriptor
    else missing.push('@deepseek-ai/dsh-subagent#foldSubagentDescriptor')
  } catch {
    missing.push('@deepseek-ai/dsh-subagent')
  }
  if (ctx !== undefined) {
    for (const [key, methods] of Object.entries(REQUIRED_SERVICES)) {
      for (const method of methods) {
        if (typeof readService(ctx, key)?.[method] !== 'function') missing.push(`${key}.${method}`)
      }
    }
  }
  if (missing.length > 0) {
    return {
      ok: false,
      supported: false,
      reason: `missing-host-contract:${missing.join(',')}`,
      missing,
      baseline: BASELINE,
      foldDescriptor,
      identityRead: 'unavailable',
    }
  }
  return {
    ok: true,
    supported: true,
    reason: null,
    missing,
    baseline: BASELINE,
    foldDescriptor,
    identityRead: 'subagents.namesOf; snapshotEvents fallback',
  }
}
