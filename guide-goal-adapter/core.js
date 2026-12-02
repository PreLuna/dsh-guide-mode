export const PROVIDER = 'guide-fork'

/** The establishing child-owned descriptor wins, matching coldResume(). */
export function providerFromObservation(observation, session, foldDescriptor) {
  const header = observation?.header
  const cut = observation?.inheritedEventCount
  if (header?.origin !== 'subagent' || header.id !== session.id || header.parentSession !== session.header?.parentSession
    || !Number.isSafeInteger(cut) || cut < 0 || !Array.isArray(observation.events)) return undefined
  try {
    if (cut > observation.events.length) return undefined
    const descriptor = foldDescriptor(observation.events.slice(cut))
    return descriptor?.mode === 'continuable' ? descriptor.provider : undefined
  } catch { return undefined }
}

function disposeObservation(observation) {
  observation?.[Symbol.dispose]?.()
}

export function createIdentityReader(ctx, signal, foldDescriptor) {
  const cache = new WeakMap()
  // Re-read the complete own prefix: a later descriptor cannot replace the
  // establishing one, including when the establishing descriptor is invalid.
  ctx.on('session/event', (session, event) => {
    if (session.header?.origin === 'subagent' && event.type === 'subagent/descriptor'
      && session.isOwnSeq?.(event.seq) === true) {
      let provider
      try {
        const cut = session.inheritedEventCount
        if (Number.isSafeInteger(cut) && cut >= 0) {
          const descriptor = foldDescriptor(session.snapshotEvents(cut))
          if (descriptor?.mode === 'continuable') provider = descriptor.provider
        }
      } catch { /* Unknown identity retains native waiting. */ }
      cache.set(session, { provider, seq: session.seq })
    }
  })
  const identify = async function (agent) {
    const session = agent?.session
    if (session?.header?.origin !== 'subagent') return undefined
    const previous = cache.get(session)
    if (previous && (previous.provider !== undefined || previous.seq === session.seq)) return previous.provider
    const query = ctx.get('sessionQuery')
    if (typeof query?.observeSession !== 'function') return undefined
    let observation
    const seq = session.seq
    try {
      observation = await query.observeSession(agent.id, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
      })
      // A cold read must still describe the exact live Session lifecycle.
      if (ctx.agents.get(agent.id) !== agent || signal.aborted || session.seq !== seq) return undefined
      const changed = cache.get(session)
      if (changed && changed !== previous) return changed.provider
      const provider = providerFromObservation(observation, session, foldDescriptor)
      cache.set(session, { provider, seq: session.seq })
      return provider
    } catch {
      return undefined
    } finally {
      disposeObservation(observation)
    }
  }
  identify.peek = agent => cache.get(agent?.session)?.provider
  return identify
}

/** Reject a second scheduler rather than accepting conflicting pre-step fences. */
export function assertSingleDriver(ctx) {
  const loader = ctx.get('loader')
  if (loader === undefined) return // Bare Contexts used in keyless integration tests.
  const entries = [...loader.entries()]
  const originals = entries.filter(entry => entry.options?.name === '@deepseek-ai/dsh-goal-round-driver')
  const schedulers = entries.filter(entry => !entry.disabled && (
    entry.options?.name === '@deepseek-ai/dsh-goal-round-driver'
    || entry.options?.name === '@local/dsh-guide-goal-adapter'
  ))
  // The paired profile must keep the original driver present but disabled. A
  // local-only loader is not an acceptable recovery shape: it silently drops
  // the upstream schedule contract and cannot prove the original was replaced.
  if (originals.length !== 1 || originals[0].disabled !== true
    || schedulers.length !== 1 || schedulers[0].options.name !== '@local/dsh-guide-goal-adapter') {
    throw new Error('guide-goal-adapter: expected exactly one enabled adapter and a disabled original goal-round-driver; restore the paired profile configuration')
  }
}

/**
 * Public-API join facade.
 *
 * The old adapter proxied the private subagent manager to hide guide
 * activations from `waitForChildren`. 0.2.2 removed that method; the public
 * `subagents.waitForTreeWork(root)` joins the whole tree instead. A guidance
 * conversation is a long-lived member, so joining it as task work would stall
 * goal rounds. This facade keeps the guide's own identity but lets the goal
 * driver skip a tree whose only running work is guidance: it samples the tree
 * through `listDescendants` + the live Agent status and delegates to the
 * native join only when at least one non-guide member is actually running.
 */
export function createSubagentsFacade(ctx, identify, status, signal, enabled) {
  const methods = new Map()
  // `enabled` is either a boolean (tests, fixed wiring) or a live predicate:
  // the driver does not inject `subagents`, so the service may only appear
  // after this adapter has been applied.
  const ready = typeof enabled === 'function' ? enabled : () => enabled !== false
  function upstream() { return ctx.get('subagents') }
  const waitForTreeWork = async root => {
    const service = upstream()
    if (service === undefined) return false
    if (typeof service.waitForTreeWork !== 'function') {
      status.set('native', 'unsupported-join-contract')
      return false
    }
    if (!ready()) {
      // Explicitly disabled wiring still honours the upstream join.
      status.set('native', 'unsupported-driver')
      return service.waitForTreeWork(root)
    }
    if (typeof service.listDescendants !== 'function') {
      status.set('native', 'unsupported-join-contract')
      return service.waitForTreeWork(root)
    }
    if (typeof ctx.get('agents')?.get !== 'function' || typeof ctx.get('sessionQuery')?.observeSession !== 'function') {
      status.set('native', 'session-query-unavailable')
      return service.waitForTreeWork(root)
    }
    let members
    try {
      members = await service.listDescendants(root?.id, signal)
    } catch {
      status.set('native', 'join-unavailable')
      return service.waitForTreeWork(root)
    }
    if (signal.aborted) return false
    const agents = ctx.get('agents')
    let running = 0
    let unknown = 0
    for (const member of Array.isArray(members) ? members : []) {
      if (member?.mode === 'external') { running += 1; continue }
      const agent = agents?.get?.(member?.id)
      if (agent?.status !== 'running') continue
      const provider = await identify(agent)
      if (signal.aborted) return false
      if (provider === undefined) unknown += 1
      if (provider !== PROVIDER) running += 1
    }
    if (signal.aborted) return false
    // Unknown identity stays included rather than optimistically skipped.
    if (running === 0 && unknown === 0) {
      status.set('filtered', null)
      return false
    }
    status.set('filtered', null)
    return service.waitForTreeWork(root)
  }
  return new Proxy({}, {
    get(_target, property) {
      if (property === 'waitForTreeWork') return waitForTreeWork
      const service = upstream()
      const value = service?.[property]
      if (typeof value !== 'function') return value
      const cached = methods.get(property)
      if (cached?.service === service && cached.value === value) return cached.bound
      const bound = value.bind(service)
      methods.set(property, { service, value, bound })
      return bound
    },
    set() { throw new Error('guide-goal-adapter: service facade is read-only') },
  })
}

export function createAdapter(originalDriver, { foldDescriptor } = {}) {
  if (typeof originalDriver.apply !== 'function' || !Array.isArray(originalDriver.inject)) {
    throw new Error('guide-goal-adapter: original driver exports are unavailable; restore original profile entry')
  }
  if (typeof foldDescriptor !== 'function') {
    throw new Error('guide-goal-adapter: foldSubagentDescriptor is unavailable; the original driver stays in charge')
  }
  return {
    name: 'guide-goal-adapter',
    inject: [...originalDriver.inject],
    async apply(ctx) {
      assertSingleDriver(ctx)
      let current = { mode: 'starting', reason: null, baseline: 'dsh >=0.2.2-rc.5 <0.3.0' }
      const listeners = new Set()
      const status = {
        getState: () => ({ ...current }),
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
        set(mode, reason) {
          if (mode === current.mode && reason === current.reason) return
          current = { ...current, mode, reason }
          ctx.logger[mode === 'native' ? 'warn' : 'info'](`guide-goal-adapter: ${mode}${reason ? ` (${reason})` : ''}`)
          for (const listener of listeners) { try { listener(status.getState()) } catch {} }
        },
      }
      ctx.provide('guideGoalAdapter', status)
      const controller = new AbortController()
      // The goal driver injects only agents/goals/sessions, so `subagents` is
      // not guaranteed to exist when this adapter is applied. Decide the join
      // mode from the live service instead of freezing a `native` verdict that
      // would silently stop filtering guide conversations for the whole run.
      const capable = () => {
        try { return typeof ctx.get('subagents')?.waitForTreeWork === 'function' } catch { return false }
      }
      const settle = () => {
        const ok = capable()
        status.set(ok ? 'ready' : 'starting', ok ? null : 'subagent-service-pending')
      }
      settle()
      if (typeof ctx.inject === 'function') ctx.inject(['subagents'], () => settle())
      ctx.effect(() => () => { controller.abort(); listeners.clear() }, 'guide-goal-adapter: observation cleanup')
      const runtime = ctx.plugin({
        name: 'guide-goal-adapter/runtime',
        inject: [...originalDriver.inject],
        apply(child) {
          const identify = createIdentityReader(child, controller.signal, foldDescriptor)
          const facade = createSubagentsFacade(child, identify, status, controller.signal, capable)
          const scoped = child.isolate('subagents')
          scoped.provide('subagents', facade)
          return originalDriver.apply(scoped)
        },
      })
      await runtime
    },
  }
}
