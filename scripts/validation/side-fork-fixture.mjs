/**
 * Isolated Host fixture for the D02 "companion session" runtime probe.
 *
 * It exists for one reason: let an external runner drive and observe the
 * installed Host through real services instead of guessing.
 *
 *   - registers a deterministic `li-deterministic` / `mock` model adapter so
 *     no external model is ever called (turns containing PROBE_HOLD stay
 *     running for HOLD_MS to make "running" observable);
 *   - exposes fenced routes that call the same services the product and the
 *     Typert Gateway call: `ctx.agents.create`, gateway `session.prompt`,
 *     gateway `session.fork`, `ctx.sessionProjections.snapshot`,
 *     `ctx.subagents.listDescendants`, `ctx.subagents.waitForTreeWork`,
 *     `ctx.sessionQuery.observeSession` and `ctx.sessionPersistence.flushAll`;
 *   - records parent `user/message` sources from `session/event` so the
 *     runner can check whether a child completion produced a
 *     `subagent-settled` notification.
 *
 * Installed version this fixture is written against: DSH 0.2.2-rc.5. In that
 * version `session.fork` has no `origin` request field and the Session header
 * `origin` union is only `'subagent'`; the fixture therefore reports the raw
 * gateway error for an `origin: 'side'` attempt instead of pretending it can
 * create a side conversation. No token, cookie or isolated-home content is
 * ever read back by the runner.
 */
export const name = 'd02-side-fork-fixture'
export const inject = [
  'llm',
  'agents',
  'agentPresets',
  'webServer',
  'connection',
  'sessions',
  'sessionQuery',
  'sessionProjections',
  'sessionPersistence',
  'subagents',
  'typertGateway',
]

/** How long a PROBE_HOLD turn keeps the Agent in `running`. */
const HOLD_MS = 9000

const state = {
  parentId: null,
  bySession: new Map(),
  lastError: null,
}

function json(res, value, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

function readBody(req) {
  return new Promise(resolve => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { resolve({}) }
    })
  })
}

function headerView(header) {
  return {
    origin: header.origin ?? null,
    parentSession: header.parentSession ?? null,
    isSeeded: header.isSeeded === true,
    agentPreset: header.agentPreset ?? null,
    cwdSet: typeof header.cwd === 'string' && header.cwd.length > 0,
    delegationDepth: header.delegationDepth ?? null,
  }
}

function countEvents(events) {
  const counts = {}
  for (const event of events) counts[event.type] = (counts[event.type] ?? 0) + 1
  return counts
}

function settlementRows(events) {
  const rows = []
  for (const event of events) {
    if (event.type !== 'user/message') continue
    const message = event.data?.message ?? event.data
    const source = message?.source
    if (source?.kind !== 'subagent-settled') continue
    rows.push({ seq: event.seq ?? null, sender: source.senderSessionId ?? null })
  }
  return rows
}

function userMessageSources(events) {
  const sources = {}
  for (const event of events) {
    if (event.type !== 'user/message') continue
    const message = event.data?.message ?? event.data
    const kind = typeof message?.source?.kind === 'string' ? message.source.kind : 'none'
    sources[kind] = (sources[kind] ?? 0) + 1
  }
  return sources
}

function viewForEvents(sessionId, header, events, inheritedEventCount, extra) {
  const counts = countEvents(events)
  return {
    sessionId,
    ...extra,
    header: headerView(header),
    inheritedEventCount,
    prefixLength: Math.min(inheritedEventCount, events.length),
    eventCount: events.length,
    lastEventSeq: events.length === 0 ? -1 : events[events.length - 1].seq,
    counts: {
      turnStart: counts['turn/start'] ?? 0,
      turnEnd: counts['turn/end'] ?? 0,
      userMessage: counts['user/message'] ?? 0,
      assistantMessage: counts['assistant/message'] ?? 0,
      agentPresetSelected: counts['agent-preset/selected'] ?? 0,
      subagentCatalog: counts['subagent/catalog'] ?? 0,
      subagentSettled: counts['subagent/settled'] ?? 0,
    },
    userMessageSources: userMessageSources(events),
    settlementEvents: settlementRows(events),
  }
}

function liveView(ctx, sessionId) {
  const agent = ctx.agents.get(sessionId)
  if (agent === undefined) return { live: false, sessionId }
  const session = agent.session
  const view = viewForEvents(
    sessionId,
    session.header,
    session.snapshotEvents(),
    session.inheritedEventCount,
    {
      live: true,
      status: agent.status,
      preset: ctx.agentPresets === undefined ? null : ctx.agentPresets.presetForSession(session),
      seq: session.seq,
    },
  )
  return view
}

async function coldView(ctx, sessionId) {
  try {
    using observation = await ctx.sessionQuery.observeSession(sessionId)
    const events = observation.events
    const view = viewForEvents(
      sessionId,
      observation.header,
      events,
      observation.inheritedEventCount,
      {
        live: false,
        status: 'not-live',
        preset: observation.projections?.values?.agentPreset ?? null,
        source: observation.source,
        seq: observation.cursor,
      },
    )
    return view
  } catch (error) {
    return {
      live: false,
      sessionId,
      error: {
        name: error?.name ?? null,
        code: error?.code ?? null,
        message: String(error?.message ?? error),
      },
    }
  }
}

/**
 * One Typert Gateway call with the browser owner Peer, exactly the dispatch a
 * real Client uses. Returns the raw failure identity, never a rewritten one.
 */
async function gateway(ctx, { namespace, method, args, timeoutMs = 30000 }) {
  try {
    const value = await ctx.typertGateway.invoke({
      namespace,
      method,
      args,
      peer: ctx.connection.browserPeer,
      signal: AbortSignal.timeout(timeoutMs),
    })
    return { ok: true, value }
  } catch (error) {
    return {
      ok: false,
      error: {
        name: error?.name ?? null,
        code: error?.code ?? null,
        message: String(error?.message ?? error),
        details: error?.details ?? null,
        stack: typeof error?.stack === 'string' ? error.stack : null,
      },
    }
  }
}

export function apply(ctx) {
  const adapter = {
    providerInfo: id => ({ id, name: 'Isolated deterministic model (D02 probe)' }),
    providerRetryPolicy() {},
    listModels: async () => [{ id: 'mock', name: 'mock' }],
    resolveModel: async (provider, id) => ({ provider, id, name: id }),
    async prepareCall(provider, id) {
      return { model: await this.resolveModel(provider, id), stream: options => this.stream(options) }
    },
    async *stream(options) {
      const text = options.messages
        .flatMap(message => message.content)
        .filter(block => block?.type === 'text')
        .map(block => block.text)
        .join('\n')
      // Hold-tagged turns keep the Agent running long enough to observe it.
      if (text.includes('PROBE_HOLD')) {
        await new Promise(resolve => setTimeout(resolve, HOLD_MS))
      }
      yield { type: 'text-delta', index: 0, text: 'D02 isolated probe turn complete.' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['li-deterministic'], adapter)

  // Durable-observer side: what actually entered which conversation.
  ctx.on('session/event', (session, event) => {
    try {
      const id = session?.id
      if (typeof id !== 'string') return
      let entry = state.bySession.get(id)
      if (entry === undefined) {
        entry = { counts: {}, settlements: [], sources: {}, presetSelections: [] }
        state.bySession.set(id, entry)
      }
      const type = String(event?.type ?? '')
      entry.counts[type] = (entry.counts[type] ?? 0) + 1
      if (type === 'user/message') {
        const message = event?.data?.message ?? event?.data
        const source = message?.source
        const kind = typeof source?.kind === 'string' ? source.kind : 'none'
        entry.sources[kind] = (entry.sources[kind] ?? 0) + 1
        if (kind === 'subagent-settled') {
          entry.settlements.push({ seq: event.seq ?? null, sender: source?.senderSessionId ?? null })
        }
      }
      if (type === 'agent-preset/selected') {
        entry.presetSelections.push(event?.data?.agentPreset ?? null)
      }
    } catch (error) {
      state.lastError = String(error?.stack ?? error)
    }
  })

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/probe-side',
    handler(req, res) {
      const rejection = ctx.connection.requestRejection(req)
      if (rejection !== undefined) { json(res, { ok: false, error: 'forbidden' }, rejection); return }
      const command = new URL(req.url, 'http://probe.test').pathname.split('/').at(-1)
      void (async () => {
        try {
          if (command === 'ping') {
            json(res, {
              ok: true,
              name,
              defaultId: ctx.agentPresets?.defaultId ?? null,
              runtime: {
                platform: process.platform,
                electron: process.versions.electron ?? null,
                node: process.versions.node,
              },
            })
            return
          }

          if (command === 'create-parent') {
            const request = await readBody(req)
            if (state.parentId !== null && ctx.agents.get(state.parentId) !== undefined) {
              json(res, { ok: true, id: state.parentId, reused: true, inspect: liveView(ctx, state.parentId) })
              return
            }
            const preset = ctx.agentPresets?.defaultId
            const handle = await ctx.agents.create({
              sessionId: `probe-parent-${Date.now()}`,
              meta: {
                cwd: request.workspace,
                ...(preset === undefined ? {} : { agentPreset: preset }),
              },
              agentOptions: { provider: 'li-deterministic', model: 'mock' },
              setup: async child => { await ctx.agentPresets.mount(child, ctx.agentPresets.defaultId) },
            })
            state.parentId = handle.agent.id
            json(res, {
              ok: true,
              id: handle.agent.id,
              defaultId: ctx.agentPresets?.defaultId ?? null,
              inspect: liveView(ctx, handle.agent.id),
            })
            return
          }

          if (command === 'prompt') {
            const request = await readBody(req)
            const result = await gateway(ctx, {
              namespace: 'session',
              method: 'prompt',
              args: {
                request: {
                  requestId: request.requestId,
                  sessionId: request.sessionId,
                  mode: 'queue',
                  content: [{ type: 'text', text: request.text }],
                },
              },
              timeoutMs: 40000,
            })
            json(res, result)
            return
          }

          if (command === 'fork') {
            const request = await readBody(req)
            const forkArgs = { sessionId: request.sessionId }
            if (request.origin !== undefined) forkArgs.origin = request.origin
            if (request.atSeq !== undefined) forkArgs.atSeq = request.atSeq
            const result = await gateway(ctx, {
              namespace: 'session',
              method: 'fork',
              args: { request: forkArgs },
              timeoutMs: 40000,
            })
            if (result.ok === true && typeof result.value?.sessionId === 'string') {
              result.childId = result.value.sessionId
              result.inspect = liveView(ctx, result.childId)
            }
            json(res, result)
            return
          }

          if (command === 'inspect') {
            const request = await readBody(req)
            if (typeof request.sessionId !== 'string' || request.sessionId.length === 0) {
              json(res, { ok: false, error: 'sessionId required' }, 400)
              return
            }
            const live = ctx.agents.get(request.sessionId)
            if (live !== undefined) {
              json(res, { ok: true, ...liveView(ctx, request.sessionId) })
              return
            }
            json(res, { ok: true, ...await coldView(ctx, request.sessionId) })
            return
          }

          if (command === 'catalog') {
            const request = await readBody(req)
            const parent = ctx.agents.get(request.parentId)
            if (parent === undefined) { json(res, { ok: false, error: 'no-live-parent' }, 400); return }
            const snapshot = ctx.sessionProjections.snapshot(parent.session, ['subagentCatalog'])
            const catalog = snapshot.values.subagentCatalog ?? null
            const descendants = await ctx.subagents.listDescendants(request.parentId, AbortSignal.timeout(5000))
            json(res, {
              ok: true,
              asOfSeq: snapshot.asOfSeq ?? null,
              projectionKeys: Object.keys(snapshot.values),
              catalog: catalog === null ? null : catalog.map(row => ({
                id: row.id,
                mode: row.mode ?? null,
                label: row.label ?? null,
                name: row.name ?? null,
              })),
              catalogCount: catalog === null ? null : catalog.length,
              descendants: descendants.map(row => ({
                id: row.id,
                kind: row.kind ?? null,
                mode: row.mode ?? null,
                depth: row.depth ?? null,
                activity: row.activity ?? null,
              })),
              descendantsCount: descendants.length,
            })
            return
          }

          if (command === 'wait-tree') {
            const request = await readBody(req)
            const parent = ctx.agents.get(request.parentId)
            if (parent === undefined) { json(res, { ok: false, error: 'no-live-parent' }, 400); return }
            const started = Date.now()
            const raced = await Promise.race([
              ctx.subagents.waitForTreeWork(parent).then(value => ({ outcome: 'returned', returned: value === true })),
              new Promise(resolve => setTimeout(() => resolve({ outcome: 'timeout', returned: null }), 2500)),
            ])
            const child = ctx.agents.get(request.childId)
            json(res, {
              ok: true,
              outcome: raced.outcome,
              returned: raced.returned,
              elapsedMs: Date.now() - started,
              parentStatus: parent.status,
              childStatus: child?.status ?? 'not-live',
            })
            return
          }

          if (command === 'parent-stats') {
            const request = await readBody(req)
            const parent = ctx.agents.get(request.parentId)
            if (parent === undefined) { json(res, { ok: false, error: 'no-live-parent' }, 400); return }
            const session = parent.session
            const events = session.snapshotEvents()
            const recorded = state.bySession.get(request.parentId) ?? null
            json(res, {
              ok: true,
              parentStatus: parent.status,
              logScan: {
                counts: {
                  'subagent/catalog': events.filter(event => event.type === 'subagent/catalog').length,
                  'subagent/settled': events.filter(event => event.type === 'subagent/settled').length,
                },
                userMessageSources: userMessageSources(events),
                settlementEvents: settlementRows(events),
              },
              observed: recorded === null ? null : {
                counts: recorded.counts,
                settlements: recorded.settlements,
                userMessageSources: recorded.sources,
                presetSelections: recorded.presetSelections,
              },
            })
            return
          }

          if (command === 'flush') {
            const persistence = ctx.sessionPersistence
            if (persistence === undefined) {
              json(res, { ok: false, error: 'sessionPersistence unavailable' }, 500)
              return
            }
            // 0.2.2-rc.5 exposes the service-wide barrier as flush(); the
            // jsonl backend keeps flushAll() as a backend convenience.
            if (typeof persistence.flush === 'function') {
              await persistence.flush()
              json(res, { ok: true, via: 'flush' })
              return
            }
            if (typeof persistence.flushAll === 'function') {
              await persistence.flushAll()
              json(res, { ok: true, via: 'flushAll' })
              return
            }
            json(res, { ok: false, error: 'no flush barrier on sessionPersistence' }, 500)
            return
          }

          json(res, { ok: false, error: `unknown probe command ${command}` }, 404)
        } catch (error) {
          state.lastError = String(error?.stack ?? error)
          json(res, {
            ok: false,
            name: error?.name ?? null,
            code: error?.code ?? null,
            message: String(error?.message ?? error),
            details: error?.details ?? null,
            stack: typeof error?.stack === 'string' ? error.stack : null,
            stateError: state.lastError,
          }, 500)
        }
      })()
    },
  }), 'D02 side-fork probe fixture route')
}
