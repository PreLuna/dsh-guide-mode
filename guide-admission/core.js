/**
 * Guide admission policy on top of the public subagent service.
 *
 * A guidance conversation is a `guide-fork` activation under a live parent.
 * The policy is unchanged from the reviewed build:
 *
 * - at most 4 guidance conversations per profile (`maxGuides`);
 * - at most `capacity - reserve` activations in the parent's pool, so ordinary
 *   work keeps two slots (`reserve`);
 * - a refusal is a `SubagentError` with `ACTIVATION_LIMIT_REACHED`.
 *
 * The old implementation wrapped the private manager (`materialize`,
 * `resident`, `rootPools`, `materializations`) and verified a source hash of
 * that function. 0.2.2 has no such method, so this build wraps the public
 * `subagents.startActivation` and counts through `listDescendants` plus the live
 * `agents` registry. Unknown capacity degrades to "guide cap only", never to a
 * silent pass.
 */
// Resolve the published peer when installed as an npm package. The sibling
// fallback is only for this repository's dependency-free development tests.
const { classifySession } = await import('@local/dsh-guide-shield/identity').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND' || !error.message.includes("'@local/dsh-guide-shield'")) throw error
  return import('../guide-shield/identity.js')
})

export const name = 'guide-admission'
export const inject = ['subagents', 'agents']
export const GUIDE_PROVIDER = 'guide-fork'

const read = (ctx, key) => { try { return ctx.get(key) } catch { return undefined } }
const integer = value => Number.isSafeInteger(value) && value >= 0

/** Public API probe shared by `bind` and diagnostics: `{ ok, missing, reason }`. */
export function probeService(service) {
  const missing = ['startActivation', 'registerProvider', 'listDescendants']
    .filter(key => typeof service?.[key] !== 'function')
  return { ok: missing.length === 0, missing, reason: missing.length === 0 ? null : 'unsupported-subagent-contract' }
}

/** One process/profile owner. Core updates require a stopped Host, not HMR. */
export function createAdmission({ agents, foldDescriptor, SubagentError, sourceError, resolve, reserve = 2, maxGuides = 4, now = Date.now } = {}) {
  const policyError = !integer(reserve) || !integer(maxGuides) ? 'invalid-policy' : undefined
  const bindings = new Set()
  let current, active = true, revision = 0, bindError, inflight = 0
  const policy = Object.freeze({ reserve, maxGuides })

  function error(reason) {
    const messages = {
      reserve: '子代理名额紧张：当前池须给普通工作保留名额，请稍后重试',
      'global-guides': '指导对话并发已达 profile 上限，请等一个指导结束',
    }
    const failure = new SubagentError(messages[reason] ?? `无法核实名额，暂时无法启动指导（${reason}）`,
      reason === 'reserve' || reason === 'global-guides' ? 'ACTIVATION_LIMIT_REACHED' : 'CONTINUATION_UNAVAILABLE')
    failure.admissionReason = reason
    return failure
  }

  function shape(service) {
    return probeService(service).ok
  }

  function capacityOf(service) {
    try {
      const value = service?.config?.maxActiveSubagents?.get?.()
      return Number.isSafeInteger(value) && value > 0 ? value : null
    } catch {
      return null
    }
  }

  /**
   * Stable identity of the service behind a Cordis accessor proxy.
   *
   * `ctx.get('subagents')` returns a fresh proxy per access, so comparing the
   * proxy always differs and used to re-wrap the same method on every snapshot.
   * Nested wrappers then each counted themselves as in-flight guidance and
   * pushed the real child count past `maxGuides`. The Typert binding object is
   * frozen and shared by every proxy over one service, so it is the key.
   */
  function serviceKey(service) {
    try {
      return service?.typertRemote ?? service
    } catch {
      return service
    }
  }

  /** Re-bind when the Host replaces the subagent service (lazy, no event needed). */
  function ensureBound() {
    if (typeof resolve !== 'function') return
    let service
    try {
      service = resolve()
    } catch {
      return
    }
    if (service === undefined || service === null) return
    if (current !== undefined && current.service === service) return
    if (current !== undefined && current.key !== undefined && current.key === serviceKey(service)) return
    bind(service)
  }

  async function count(parent, signal) {
    const service = current.service
    if (typeof service.rootOf !== 'function') return { root: undefined, members: [], guides: 0, used: 0, unknown: 0 }
    const root = service.rootOf(parent)
    let members
    try {
      members = await service.listDescendants(root.id, signal)
    } catch (failure) {
      return { root, error: String(failure?.message ?? failure), members: [], guides: 0, used: 0, unknown: 0 }
    }
    if (signal?.aborted) return { root, members: [], guides: 0, used: 0, unknown: 0, aborted: true }
    let guides = 0
    let used = 0
    let unknown = 0
    for (const member of Array.isArray(members) ? members : []) {
      if (member === null || typeof member !== 'object' || typeof member.id !== 'string') continue
      const agent = agents?.get?.(member.id)
      if (agent === undefined) continue
      used += 1
      if (member.mode === 'external') continue
      const verdict = classifySession(agent.session, foldDescriptor)
      if (verdict === true) guides += 1
      else if (verdict === undefined) unknown += 1
    }
    return { root, members, guides, used, unknown }
  }

  async function snapshot(parent, { signal } = {}) {
    const base = { ...policy, sampledAt: now(), revision: ++revision, capacitySource: 'subagents.config.maxActiveSubagents',
      globalScope: 'profile', coreUpdate: 'cold-restart', mode: 'blocked', reason: null,
      capacity: null, used: null, guides: null, budget: null, available: 0, allowed: false }
    if (!active) return { ...base, mode: 'off', reason: 'service-disposed' }
    ensureBound()
    if (sourceError || bindError || current === undefined) return { ...base, mode: 'unsupported', reason: sourceError ?? bindError ?? 'subagent-service-unavailable', enforcement: 'unavailable' }
    // `public-start-activation` owns the wrapper; `advisory-panel-assert` means
    // the Host proxy refused the write, so only the panel's assertAvailable
    // gate enforces the same policy (counts below are still exact).
    const enforcement = current.advisory === true ? 'advisory-panel-assert' : 'public-start-activation'
    try {
      if (parent === undefined || parent === null) {
        const capacity = capacityOf(current.service)
        const budget = capacity === null ? null : Math.max(0, capacity - reserve)
        const reason = policyError ?? (maxGuides === 0 ? 'global-guides' : budget === 0 ? 'reserve' : null)
        return { ...base, capacity, budget, reason, mode: reason ? 'blocked' : 'active', allowed: reason === null, enforcement,
          available: reason ? 0 : budget ?? maxGuides }
      }
      if (agents?.get?.(parent.id) !== parent) return { ...base, reason: 'parent-unavailable', enforcement }
      const counted = await count(parent, signal)
      if (counted.aborted) return { ...base, reason: 'cancelled', enforcement }
      const capacity = capacityOf(current.service)
      const guides = counted.guides + inflight
      const used = counted.used + inflight
      const budget = capacity === null ? null : Math.max(0, capacity - reserve)
      const reason = policyError ?? (counted.error ? 'identity-unknown'
        : maxGuides === 0 ? 'global-guides'
          : guides + 1 > maxGuides ? 'global-guides'
            : budget === null ? null : used + 1 > budget ? 'reserve' : null)
      return { ...base, capacity, used, guides, budget, enforcement,
        reason, mode: reason ? 'blocked' : 'active', allowed: reason === null,
        available: reason ? 0 : Math.max(0, Math.min(maxGuides - guides, budget === null ? Number.MAX_SAFE_INTEGER : budget - used)) }
    } catch {
      return { ...base, mode: 'blocked', reason: 'snapshot-failed', allowed: false, available: 0, enforcement }
    }
  }

  function bind(service) {
    current = undefined
    bindError = undefined
    if (service === undefined || service === null) return
    const key = serviceKey(service)
    const existing = [...bindings].find((binding) => binding.key === key)
    if (existing !== undefined) { current = existing; return }
    if (sourceError) { bindError = sourceError; return }
    if (!shape(service)) { bindError = 'unsupported-subagent-contract'; return }
    const original = service.startActivation
    const binding = { service, original, wrapper: null, advisory: false, key }
    binding.wrapper = async function startActivationWithAdmission(spec) {
      // Ordinary work is untouched: no policy read, await or replacement.
      if (!active || spec?.provider !== GUIDE_PROVIDER || spec?.parent === undefined) return Reflect.apply(original, this, arguments)
      const state = await snapshot(spec.parent, { signal: spec.signal })
      if (!state.allowed) throw error(state.reason)
      inflight += 1
      try {
        return await Reflect.apply(original, this, arguments)
      } finally {
        inflight -= 1
      }
    }
    // 0.2.2 exposes `subagents` through a Cordis accessor proxy that wraps
    // functions on read, so identity comparison is not a valid proof. Compare
    // the readable name instead; a proxy that swallows the write keeps the
    // original name and the binding stays advisory.
    let wrapped = false
    try {
      service.startActivation = binding.wrapper
      const readBack = service.startActivation
      wrapped = readBack === binding.wrapper || readBack?.name === 'startActivationWithAdmission'
    } catch {
      wrapped = false
    }
    if (!wrapped) {
      binding.wrapper = null
      binding.advisory = true
    }
    bindings.add(binding)
    current = binding
  }

  return { bind, policy,
    async snapshot(parent, options) { return snapshot(parent, options) },
    async state({ sessionId, sessionIds = [] } = {}) {
      const parents = [...new Set([sessionId, ...sessionIds].filter(id => typeof id === 'string' && id.length <= 256))].slice(0, 128)
      const pools = {}
      for (const id of parents) pools[id] = await snapshot(agents?.get?.(id))
      const value = parents.length > 0 ? pools[parents[0]] : await snapshot(undefined)
      if (parents.length === 0 && value.reason === 'parent-unavailable') {
        value.mode = value.mode === 'unsupported' ? 'unsupported' : 'active'
      }
      return { ...value, poolsBySession: pools }
    },
    async assertAvailable(parent) { const value = await snapshot(parent); if (!value.allowed) throw error(value.reason); return value },
    dispose() {
      active = false
      current = undefined
      for (const binding of bindings) {
        if (binding.service.startActivation === binding.wrapper) {
          try { binding.service.startActivation = binding.original } catch {}
        }
      }
      bindings.clear()
    },
  }
}

/** Watch the public service assignment and keep the wrapper in place. */
export function apply(ctx, config = {}, dependencies) {
  const service = createAdmission({
    agents: { get: id => read(ctx, 'agents')?.get(id) },
    resolve: () => read(ctx, 'subagents'),
    ...dependencies,
    reserve: config.reserve ?? 2, maxGuides: config.maxGuides ?? 4,
  })
  ctx.provide('guideAdmission', service)
  ctx.effect(() => {
    if (dependencies.sourceError) return () => service.dispose()
    service.bind(read(ctx, 'subagents'))
    return () => service.dispose()
  }, 'guide-admission: public startActivation ownership')
  return service
}
