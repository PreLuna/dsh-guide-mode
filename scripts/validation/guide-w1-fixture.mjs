/**
 * Host-side fixture for the isolated W1 GUI acceptance run.
 *
 * It is mounted into a throw-away profile by `scripts/guide-w1-acceptance.py`
 * through an absolute-path `insert` row in that profile's `cordis.patch.yml`.
 * Its only jobs:
 *
 * 1. register the deterministic `li-deterministic` / `mock` model so the GUI
 *    creates a real (but offline) parent turn and the guidance preset runs
 *    without any credential;
 * 2. expose read-only probe routes so the runner can observe the parent agent
 *    and the guide child session's durable events — in particular the
 *    `plugin:guide/runtime` record (`mode`, `grant.workItemId`, `paused`) and
 *    the `command/run` / `command/done` lifecycle — after the child can be
 *    cold (no live Agent), where `ctx.agents.get` alone is not enough.
 *
 * No external request, no live profile access, no writes below `.scratch`.
 */

export const name = 'guide-w1-fixture'

/** Services provided by the isolated base + web-app composition. */
export const inject = ['llm', 'agents', 'subagents', 'sessions', 'webServer', 'connection']

/** Hard cap so one huge inherited history cannot bloat the probe response. */
const MAX_EVENTS = 4000

/** Deterministic model bookkeeping; the runner asserts the parent turn used it. */
const state = { modelCalls: 0, lastTexts: [] }

function json(res, value, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 1024 * 1024) { resolve({}); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { resolve({}) }
    })
    req.on('error', () => resolve({}))
  })
}

function message(error) {
  return error instanceof Error ? error.message : String(error)
}

export function apply(ctx) {
  /** The deterministic provider. Mirrors `scripts/validation/behavior-fixture.mjs`. */
  const adapter = {
    providerInfo: id => ({ id, name: 'Isolated deterministic model' }),
    providerRetryPolicy() {},
    // The GUI model catalog validates `provider` on every advertised row;
    // omitting it makes listModels throw INVALID_CATALOG and leaves the
    // composer's model seat empty even though routing still works.
    listModels: async (provider) => [{ provider, id: 'mock', name: 'mock' }],
    resolveModel: async (provider, id) => ({ provider, id, name: id }),
    async prepareCall(provider, id) {
      return { model: await this.resolveModel(provider, id), stream: options => this.stream(options) }
    },
    async *stream(options) {
      state.modelCalls += 1
      const texts = options.messages
        .flatMap(entry => entry.content)
        .filter(block => block?.type === 'text')
        .map(block => block.text)
      state.lastTexts.push(texts.join('\n').slice(0, 400))
      yield { type: 'text-delta', index: 0, text: 'Isolated W1 turn complete.' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['li-deterministic'], adapter)

  function sessionQueryOf() {
    try { return ctx.get('sessionQuery') } catch { return undefined }
  }

  /**
   * Resolve one session without requiring a live Agent. Returns the readable
   * event source and which layer answered, so a failed probe is diagnosable.
   */
  async function resolveSession(sessionId) {
    const diagnostics = { agent: false, sessions: false, sessionQuery: false, errors: [] }
    if (typeof sessionId !== 'string' || sessionId === '') return { diagnostics }
    let agent
    try { agent = ctx.agents.get(sessionId) } catch (error) { diagnostics.errors.push(`agents.get: ${message(error)}`) }
    if (agent !== undefined && agent !== null && agent.session !== undefined) {
      diagnostics.agent = true
      return { session: agent.session, live: true, diagnostics }
    }
    let stored
    try { stored = ctx.sessions.get(sessionId) } catch (error) { diagnostics.errors.push(`sessions.get: ${message(error)}`) }
    if (stored !== undefined && stored !== null) {
      diagnostics.sessions = true
      return { session: stored, live: false, diagnostics }
    }
    const query = sessionQueryOf()
    if (typeof query?.observeSession === 'function') {
      try {
        const observation = await query.observeSession(sessionId, { signal: AbortSignal.timeout(5000) })
        if (observation !== undefined && observation !== null) {
          diagnostics.sessionQuery = true
          return {
            session: observation,
            live: false,
            diagnostics,
            dispose: () => { try { observation?.[Symbol.dispose]?.() } catch {} },
          }
        }
      } catch (error) {
        diagnostics.errors.push(`sessionQuery.observeSession: ${message(error)}`)
      }
    }
    return { diagnostics }
  }

  function eventsOf(session) {
    const inherited = Number.isSafeInteger(session.inheritedEventCount) ? session.inheritedEventCount : 0
    let raw
    try {
      raw = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : session.events
    } catch (error) {
      return { inherited, events: [], readError: message(error) }
    }
    return {
      inherited,
      events: (Array.isArray(raw) ? raw : []).filter(event => event.seq >= inherited).slice(-MAX_EVENTS),
    }
  }

  /** Compact projection of the event types this acceptance actually asserts. */
  function summarize(event) {
    const data = event?.data ?? {}
    switch (event?.type) {
      case 'command/run':
        return { commandId: data.commandId ?? null, name: data.name ?? null, args: typeof data.args === 'string' ? data.args : null, source: data.source ?? null }
      case 'command/done':
        return { commandId: data.commandId ?? null, kind: data.kind ?? null, text: typeof data.text === 'string' ? data.text.slice(0, 4000) : null }
      case 'plugin:guide/runtime':
        return { state: data.state ?? null }
      case 'user/message': {
        const content = Array.isArray(data.content) ? data.content : []
        return {
          text: content.filter(block => block?.type === 'text').map(block => block.text).join('\n').slice(0, 8000),
          sourceKind: data.source?.kind ?? null,
        }
      }
      case 'assistant/message': {
        const content = Array.isArray(data.message?.content) ? data.message.content : []
        return { text: content.filter(block => block?.type === 'text').map(block => block.text).join('\n').slice(0, 8000) }
      }
      case 'turn/end':
        return { reason: data.reason ?? null }
      case 'turn/start':
        return { turn: data.turn ?? null }
      case 'subagent/descriptor':
        return { provider: data.provider ?? null, mode: data.mode ?? null, label: typeof data.label === 'string' ? data.label.slice(0, 200) : null }
      default:
        return { keys: Object.keys(data).slice(0, 30) }
    }
  }

  function runtimeProjection(events) {
    const records = events.filter(event => event.type === 'plugin:guide/runtime')
    const runtime = records.length > 0 ? (records[records.length - 1].data?.state ?? null) : null
    return {
      runtime,
      runtimeRecords: records.length,
      commandRuns: events.filter(event => event.type === 'command/run')
        .map(event => ({ seq: event.seq, ...summarize(event) })),
      commandDones: events.filter(event => event.type === 'command/done')
        .map(event => ({ seq: event.seq, ...summarize(event) })),
      userMessages: events.filter(event => event.type === 'user/message')
        .map(event => ({ seq: event.seq, ...summarize(event) })),
      assistantMessages: events.filter(event => event.type === 'assistant/message')
        .map(event => ({ seq: event.seq, ...summarize(event) })),
      turnEnds: events.filter(event => event.type === 'turn/end')
        .map(event => ({ seq: event.seq, ...summarize(event) })),
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/probe-w1',
    handler(req, res) {
      const rejection = ctx.connection.requestRejection(req)
      if (rejection) { json(res, { ok: false, error: 'forbidden' }, rejection); return }
      const command = new URL(req.url, 'http://probe.test').pathname.split('/').at(-1)
      void (async () => {
        try {
          if (command === 'ping') {
            json(res, { ok: true, fixture: 'guide-w1-fixture', modelCalls: state.modelCalls })
            return
          }
          if (command === 'model-calls') {
            json(res, { ok: true, modelCalls: state.modelCalls, lastTexts: state.lastTexts.slice(-5) })
            return
          }
          if (command === 'llm') {
            // Decisive evidence for "no real model configured": what the Host
            // actually resolved as the fresh-agent default and what providers
            // it advertises. A wrong default here explains a failed first turn.
            const errors = []
            let selection = null
            try { selection = ctx.get('agentDefaultModel')?.currentSelection?.() ?? null } catch (error) { errors.push(`agentDefaultModel: ${message(error)}`) }
            let providers = []
            try { providers = ctx.llm.listProviders().map(provider => ({ id: provider.id, name: provider.name })) } catch (error) { errors.push(`listProviders: ${message(error)}`) }
            let models = null
            try { models = await ctx.llm.listModels('li-deterministic') } catch (error) { errors.push(`listModels: ${message(error)}`) }
            json(res, { ok: true, selection, providers, models, errors, modelCalls: state.modelCalls })
            return
          }
          if (command === 'parent') {
            const request = await readBody(req)
            const sessionId = typeof request.sessionId === 'string' ? request.sessionId : ''
            if (sessionId === '') { json(res, { ok: false, error: 'missing sessionId' }, 400); return }
            let agent
            const errors = []
            try { agent = ctx.agents.get(sessionId) } catch (error) { errors.push(message(error)) }
            if (agent === undefined || agent === null) {
              const resolved = await resolveSession(sessionId)
              resolved.dispose?.()
              json(res, { ok: false, error: 'no-live-agent', sessionId, diagnostics: resolved.diagnostics, errors }, 404)
              return
            }
            const session = agent.session
            const header = session?.header ?? {}
            json(res, {
              ok: true,
              sessionId,
              agentId: agent.id ?? sessionId,
              status: agent.status ?? 'unknown',
              cwd: header.cwd ?? null,
              origin: header.origin ?? null,
              createdAt: header.createdAt ?? null,
              eventCount: Array.isArray(session?.snapshotEvents?.()) ? session.snapshotEvents().length : null,
              modelCalls: state.modelCalls,
            })
            return
          }
          if (command === 'wait-idle') {
            const request = await readBody(req)
            const sessionId = typeof request.sessionId === 'string' ? request.sessionId : ''
            const deadline = Date.now() + (Number.isFinite(request.timeoutMs) ? request.timeoutMs : 30000)
            const started = Date.now()
            let seen = false
            let status = null
            while (Date.now() < deadline) {
              let agent
              try { agent = ctx.agents.get(sessionId) } catch { agent = undefined }
              if (agent !== undefined && agent !== null) {
                seen = true
                status = agent.status ?? 'unknown'
                if (status !== 'running') break
              }
              await new Promise(resolve => setTimeout(resolve, 150))
            }
            json(res, { ok: true, seen, status, waitedMs: Date.now() - started, modelCalls: state.modelCalls })
            return
          }
          if (command === 'session-events' || command === 'runtime') {
            const request = await readBody(req)
            const sessionId = typeof request.sessionId === 'string' ? request.sessionId : ''
            if (sessionId === '') { json(res, { ok: false, error: 'missing sessionId' }, 400); return }
            const resolved = await resolveSession(sessionId)
            try {
              if (resolved.session === undefined) {
                json(res, { ok: false, error: 'no-session', sessionId, diagnostics: resolved.diagnostics }, 404)
                return
              }
              const { inherited, events, readError } = eventsOf(resolved.session)
              const projection = runtimeProjection(events)
              if (command === 'runtime') {
                json(res, {
                  ok: true,
                  sessionId,
                  live: resolved.live,
                  resolvedBy: resolved.diagnostics,
                  inheritedEventCount: inherited,
                  eventCount: events.length,
                  readError: readError ?? null,
                  ...projection,
                })
                return
              }
              json(res, {
                ok: true,
                sessionId,
                live: resolved.live,
                resolvedBy: resolved.diagnostics,
                inheritedEventCount: inherited,
                readError: readError ?? null,
                events: events.map(event => ({ seq: event.seq, type: event.type, data: summarize(event) })),
              })
            } finally {
              resolved.dispose?.()
            }
            return
          }
          json(res, { ok: false, error: `unknown probe ${String(command)}` }, 404)
        } catch (error) {
          json(res, { ok: false, error: message(error), stack: String(error?.stack ?? '') }, 500)
        }
      })()
    },
  }), 'guide-w1 acceptance fixture route')
}
