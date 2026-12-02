/**
 * Model-facing O6 projection for the guidance panel.
 *
 * Two public extension points carry the policy:
 *
 * - `ctx.tools.guard()` for control tools: the guard is synchronous, so it can
 *   only refuse targets whose guidance identity is already known (a remembered
 *   session id, a name seen by a previous list, or a live guide resolved through
 *   `subagents.namesOf`). Everything else falls through to the thin execute
 *   wrapper below, which resolves the model-supplied name precisely.
 * - the `list_agents` definition's `execute`: rows that belong to a guidance
 *   session are removed after the original body produced them.
 *
 * A thin execute wrapper around `send_message` / `interrupt_agent` remains
 * because `subagents.resolveName()` is asynchronous: the guard cannot await it.
 * The wrapper resolves the target first and refuses a guidance session before
 * the original body runs, so a denied target never reaches the subagent service.
 *
 * Nothing here trusts a module identity or a source hash: definitions are found
 * through `tools.get(name)` and re-decorated on `tools/change`.
 */

/** The model-facing definitions covered by O6. */
export const TARGET_NAMES = Object.freeze(['list_agents', 'send_message', 'interrupt_agent'])

/** The model-facing refusal for a guidance target. */
export const CONTROL_DENY_REASON = 'Guidance conversations are not task subagents; use the guidance panel to open or stop them.'

/** The runtime's name for a subagent tree root. */
const ROOT_NAME = 'lead'

/** Read a service without making an uninjected context throw. */
function serviceOf(ctx, name) {
  try {
    if (ctx?.[name] !== undefined) return ctx[name]
    return typeof ctx?.get === 'function' ? ctx.get(name) : undefined
  } catch {
    return undefined
  }
}

/** A definition whose `execute` may be replaced in place. */
function isWritableExecute(definition) {
  if (definition === null || typeof definition !== 'object') return false
  if (typeof definition.name !== 'string') return false
  if (typeof definition.execute !== 'function') return false
  if (definition.output === null || typeof definition.output !== 'object') return false
  const descriptor = Object.getOwnPropertyDescriptor(definition, 'execute')
  if (descriptor?.get !== undefined || descriptor?.set !== undefined) return false
  if (descriptor?.writable === false) return false
  return Object.isExtensible(definition) || descriptor?.writable === true
}

/**
 * Decide which rows of one `list_agents` result belong to guidance sessions.
 *
 * Rows carry `name` (the tree path, or the session id when the runtime has no
 * name) but not the id, so the service catalog is read once to map names back to
 * sessions. A guide's descendants are hidden with it. Unknown identity is kept:
 * an unreadable row is never silently removed.
 *
 * @param options - `{ rows, caller, subagents, identity, known }`; `known` is an
 *   optional `{ ids, names }` pair the caller keeps for the synchronous guard.
 * @returns `{ rows, hidden: { ids, names } }`.
 */
export async function filterGuidanceRows({ rows, caller, signal, subagents, identity, known } = {}) {
  if (!Array.isArray(rows) || caller === undefined || subagents === undefined || identity === undefined) {
    return { rows, hidden: { ids: new Set(), names: new Set() } }
  }
  const hidden = { ids: new Set(), names: new Set() }
  let root
  try {
    root = subagents.rootOf(caller)
  } catch {
    return { rows, hidden }
  }
  let entries
  try {
    entries = await subagents.listDescendants(root.id, signal)
  } catch {
    return { rows, hidden }
  }
  if (signal?.aborted || !Array.isArray(entries)) return { rows, hidden }
  const idByName = new Map()
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object' || typeof entry.id !== 'string') continue
    idByName.set(entry.path ?? entry.id, entry.id)
  }
  const names = [ROOT_NAME, ...idByName.keys()]
  const idOf = (name) => name === ROOT_NAME ? root.id : idByName.get(name)
  await Promise.all(names.map(async (name) => {
    const id = idOf(name)
    if (typeof id !== 'string') return
    let verdict
    try {
      verdict = await identity.isGuideId(id, { signal })
    } catch {
      verdict = undefined
    }
    if (verdict === true) {
      hidden.ids.add(id)
      hidden.names.add(name)
      known?.ids?.add(id)
      known?.names?.add(name)
    } else if (verdict === false) {
      known?.ids?.delete(id)
      known?.names?.delete(name)
    }
  }))
  if (hidden.names.size === 0) return { rows, hidden }
  const kept = rows.filter((row) => {
    if (row === null || typeof row !== 'object') return true
    const name = row.name
    if (typeof name !== 'string') return true
    if (hidden.names.has(name)) return false
    for (const guide of hidden.names) if (name.startsWith(`${guide}/`)) return false
    return true
  })
  return { rows: kept, hidden }
}

/**
 * Create the model projection for one panel activation.
 *
 * @param options - `{ identity, hideGuidance, blockControl, logger }`. Services
 *   are resolved from the injected context in `start`.
 * @returns `{ start, getState }`.
 */
export function createModelProjection({ identity, hideGuidance = true, blockControl = true, logger } = {}) {
  const enabled = hideGuidance !== false
  const controlEnabled = blockControl !== false
  const known = { ids: new Set(), names: new Set() }
  let state = {
    mode: enabled || controlEnabled ? 'pending' : 'off',
    reason: enabled || controlEnabled ? 'not-started' : 'disabled',
    hideGuidance: enabled,
    blockControl: controlEnabled,
    tools: {
      list_agents: { enabled, wrapped: false, reason: null },
      send_message: { enabled: controlEnabled, wrapped: false, reason: null },
      interrupt_agent: { enabled: controlEnabled, wrapped: false, reason: null },
    },
  }

  let started = false
  let active = false
  let ctxRef
  let toolsRef
  let agentsRef
  let subagentsRef
  let guardDisposer
  let listeners = []
  let records = new Map()
  let scanQueued = false

  function isCurrent(record) {
    return active && record?.active === true
  }

  function fail(reason) {
    state = { ...state, mode: 'unsupported', reason }
    if (typeof logger?.warn === 'function') logger.warn(`guide-panel: model projection unsupported (${reason})`)
  }

  function definitionOf(name) {
    try {
      return toolsRef.get(name)
    } catch {
      return undefined
    }
  }

  function isKnownGuideTarget(caller, target) {
    let root
    try {
      root = subagentsRef.rootOf(caller)
    } catch {
      return false
    }
    if (target === ROOT_NAME) return known.ids.has(root.id)
    if (known.ids.has(target) || known.names.has(target)) return true
    for (const id of known.ids) {
      let agent
      try {
        agent = agentsRef.get(id)
      } catch {
        continue
      }
      if (agent === undefined) continue
      try {
        if (subagentsRef.namesOf(agent)?.self === target) return true
      } catch {
        // A torn-down member cannot be resolved; the execute wrapper still checks.
      }
    }
    return false
  }

  /** Synchronous fast path: refuse a target already known to be guidance. */
  function controlGuard(exec) {
    if (!active || !controlEnabled) return undefined
    if (!TARGET_NAMES.includes(exec?.name) || exec.name === 'list_agents') return undefined
    const target = exec?.arguments?.agent
    if (typeof target !== 'string' || target === '') return undefined
    if (exec.agent === undefined) return undefined
    return isKnownGuideTarget(exec.agent, target) ? { reason: CONTROL_DENY_REASON } : undefined
  }

  async function resolveTarget(exec, target) {
    if (typeof target !== 'string' || target === '' || exec?.agent === undefined) return undefined
    try {
      const id = await subagentsRef.resolveName(exec.agent, target, exec.signal)
      const verdict = await identity.isGuideId(id, { signal: exec.signal })
      if (verdict === true) {
        known.ids.add(id)
        known.names.add(target)
      }
      return verdict
    } catch {
      return undefined
    }
  }

  function makeListWrapper(record) {
    return async function listProjection(args, exec) {
      const result = await Reflect.apply(record.original, this, [args, exec])
      if (!isCurrent(record) || !Array.isArray(result)) return result
      try {
        const filtered = await filterGuidanceRows({
          rows: result, caller: exec?.agent, signal: exec?.signal, subagents: subagentsRef, identity, known,
        })
        return isCurrent(record) ? filtered.rows : result
      } catch {
        return result
      }
    }
  }

  function makeControlWrapper(record) {
    return async function controlProjection(args, exec) {
      const target = args?.agent
      if (typeof target !== 'string' || target === '') return Reflect.apply(record.original, this, [args, exec])
      if (!isCurrent(record) || exec?.signal?.aborted) return Reflect.apply(record.original, this, [args, exec])
      if (await resolveTarget(exec, target) === true) throw new Error(CONTROL_DENY_REASON)
      return Reflect.apply(record.original, this, [args, exec])
    }
  }

  function restoreRecord(record) {
    record.active = false
    if (record.definition?.execute !== record.wrapper) return
    try {
      record.definition.execute = record.original
    } catch {
      // A frozen third-party wrapper is not ours to force; the inactive wrapper
      // still forwards, so no old policy runs.
    }
  }

  function restoreAll() {
    for (const record of records.values()) restoreRecord(record)
    records = new Map()
  }

  function decorate(name) {
    const definition = definitionOf(name)
    if (definition === undefined) return false
    const existing = records.get(name)
    if (existing?.definition === definition && definition.execute === existing.wrapper) return true
    if (existing !== undefined) {
      restoreRecord(existing)
      records.delete(name)
    }
    if (!isWritableExecute(definition)) return false
    const record = { name, definition, original: definition.execute, wrapper: null, active: true }
    record.wrapper = name === 'list_agents' ? makeListWrapper(record) : makeControlWrapper(record)
    try {
      definition.execute = record.wrapper
    } catch {
      return false
    }
    if (definition.execute !== record.wrapper) return false
    records.set(name, record)
    return true
  }

  function scan() {
    if (!active) return
    const next = {}
    let wrapped = 0
    let present = 0
    let wanted = 0
    for (const name of TARGET_NAMES) {
      const needed = name === 'list_agents' ? enabled : controlEnabled
      if (!needed) {
        next[name] = { enabled: false, wrapped: false, reason: 'disabled' }
        continue
      }
      wanted += 1
      const exposed = definitionOf(name) !== undefined
      if (exposed) present += 1
      const ok = decorate(name)
      if (ok) wrapped += 1
      next[name] = {
        enabled: true,
        wrapped: ok,
        reason: ok ? null : exposed ? 'unsupported-shape' : 'not-exposed',
      }
    }
    state = { ...state, tools: next }
    if (wanted === 0) {
      state = { ...state, mode: 'off', reason: 'disabled' }
    } else if (present === 0) {
      state = { ...state, mode: 'idle', reason: 'no-target-tools' }
    } else if (wrapped < present) {
      state = { ...state, mode: 'partial', reason: 'unsupported-definition' }
    } else {
      state = { ...state, mode: 'active', reason: null }
    }
  }

  function scheduleScan() {
    if (!active || scanQueued) return
    scanQueued = true
    queueMicrotask(() => {
      scanQueued = false
      if (!active) return
      try {
        scan()
      } catch (error) {
        fail('scan-failed')
        if (typeof logger?.warn === 'function') logger.warn(`guide-panel: model projection scan failed: ${String(error?.message ?? error)}`)
      }
    })
  }

  function disposeRuntime(preserveFailure = false) {
    if (!active && !started && listeners.length === 0 && guardDisposer === undefined) return
    active = false
    scanQueued = false
    for (const dispose of listeners) {
      try {
        if (typeof dispose === 'function') dispose()
      } catch {
        // Cleanup is best-effort; the activation must still settle.
      }
    }
    listeners = []
    if (guardDisposer !== undefined) {
      try {
        guardDisposer()
      } catch {
        // Same: a broken disposer must not keep the policy installed.
      }
      guardDisposer = undefined
    }
    restoreAll()
    if ((enabled || controlEnabled) && !preserveFailure) state = { ...state, mode: 'unsupported', reason: 'stopped' }
    started = false
    ctxRef = undefined
    toolsRef = undefined
    agentsRef = undefined
    subagentsRef = undefined
  }

  function start(ctx) {
    if (started) return () => {}
    if (!enabled && !controlEnabled) {
      started = true
      state = { ...state, mode: 'off', reason: 'disabled' }
      return () => {}
    }
    if (typeof identity?.isGuideId !== 'function') {
      fail('identity-contract')
      return () => {}
    }
    const tools = serviceOf(ctx, 'tools')
    const agents = serviceOf(ctx, 'agents')
    const subagents = serviceOf(ctx, 'subagents')
    if (tools === undefined || typeof tools.get !== 'function') {
      fail('tools-unavailable')
      return () => {}
    }
    if (controlEnabled && typeof tools.guard !== 'function') {
      fail('tools-guard-unavailable')
      return () => {}
    }
    if (agents === undefined || typeof agents.get !== 'function') {
      fail('agents-unavailable')
      return () => {}
    }
    if (subagents === undefined || typeof subagents.rootOf !== 'function'
      || typeof subagents.listDescendants !== 'function' || typeof subagents.namesOf !== 'function'
      || typeof subagents.resolveName !== 'function') {
      fail('subagents-unavailable')
      return () => {}
    }
    ctxRef = ctx
    toolsRef = tools
    agentsRef = agents
    subagentsRef = subagents
    active = true
    started = true
    try {
      if (controlEnabled) guardDisposer = tools.guard(controlGuard)
      listeners.push(ctx.on('tools/change', () => scheduleScan()))
      scan()
    } catch (error) {
      fail('startup-failed')
      disposeRuntime(true)
      if (typeof logger?.warn === 'function') logger.warn(`guide-panel: model projection startup failed: ${String(error?.message ?? error)}`)
      return () => {}
    }
    return () => {
      if (!started && !active) return
      disposeRuntime()
    }
  }

  function getState() {
    if (!enabled && !controlEnabled) return { ...state, mode: 'off', reason: 'disabled' }
    return {
      ...state,
      tools: Object.fromEntries(Object.entries(state.tools).map(([name, value]) => [name, { ...value }])),
      diagnostics: { decorated: records.size, knownGuides: known.ids.size },
    }
  }

  return { start, getState }
}
