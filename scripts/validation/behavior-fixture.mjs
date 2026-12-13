/**
 * Minimal behavior fixture for one isolated real Host.
 *
 * It registers a deterministic model, exposes the live Agent through a fenced
 * route, and lets the runner call the panel API and the model tools. No
 * external model request, no desktop-profile access.
 */
export const name = 'guide-behavior-fixture'
export const inject = ['llm', 'agents', 'agentPresets', 'webServer', 'connection', 'tools', 'subagents', 'sessions', 'goals', 'commands', 'typertGateway']

const state = { parentId: null, parent2Id: null, error: null, rounds: new Map(), settlements: [], ordinaryId: null, modelCalls: 0 }

function json(res, value, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

function body(req) {
  return new Promise(resolve => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { resolve({}) }
    })
  })
}

export function apply(ctx) {
  const adapter = {
    providerInfo: id => ({ id, name: 'Isolated deterministic model' }),
    providerRetryPolicy() {},
    listModels: async () => [{ id: 'mock', name: 'mock' }],
    resolveModel: async (provider, id) => ({ provider, id, name: id }),
    async prepareCall(provider, id) { return { model: await this.resolveModel(provider, id), stream: options => this.stream(options) } },
    async *stream(options) {
      state.modelCalls += 1
      const text = options.messages.flatMap(message => message.content)
        .filter(block => block?.type === 'text').map(block => block.text).join('\n')
      // Hold-tagged turns stay running until the runner releases them.
      if (text.includes('PROBE_HOLD')) {
        await new Promise(resolve => setTimeout(resolve, 15000))
      }
      yield { type: 'text-delta', index: 0, text: 'Isolated behavior turn complete.' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.llm.registerAdapter(['li-deterministic'], adapter)

  // Observe what actually enters the parent conversation.
  ctx.on('session/event', (session, event) => {
    const message = event?.data?.message ?? event?.data
    if (event?.type !== 'user/message') return
    if (message?.source?.kind === 'goal') state.rounds.set(session.id, (state.rounds.get(session.id) ?? 0) + 1)
    if (message?.source?.kind === 'subagent-settled') {
      state.settlements.push({ session: session.id, sender: message.source.senderSessionId, at: Date.now() })
    }
  })

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix', path: '/probe-behavior',
    handler(req, res) {
      const rejection = ctx.connection.requestRejection(req)
      if (rejection) { json(res, { ok: false, error: 'forbidden' }, rejection); return }
      const command = new URL(req.url, 'http://probe.test').pathname.split('/').at(-1)
      void (async () => {
        try {
          if (command === 'parent') {
            if (state.parentId === null) {
              const handle = await ctx.agents.create({
                sessionId: `probe-parent-${Date.now()}`,
                meta: { cwd: process.cwd() },
                agentOptions: { provider: 'li-deterministic', model: 'mock' },
                setup: async child => { await ctx.agentPresets.mount(child, ctx.agentPresets.defaultId) },
              })
              state.parentId = handle.agent.id
              state.handle = handle
            }
            json(res, { ok: true, id: state.parentId })
            return
          }
          if (command === 'parent-extra') {
            if (state.parent2Id === null) {
              const handle = await ctx.agents.create({
                sessionId: `probe-parent2-${Date.now()}`,
                meta: { cwd: process.cwd() },
                agentOptions: { provider: 'li-deterministic', model: 'mock' },
                setup: async child => { await ctx.agentPresets.mount(child, ctx.agentPresets.defaultId) },
              })
              state.parent2Id = handle.agent.id
              state.handle2 = handle
            }
            json(res, { ok: true, id: state.parent2Id })
            return
          }
          if (command === 'goal-start') {
            const parent = ctx.agents.get(state.parentId)
            const goal = ctx.goals.create(parent, { objective: 'PROBE goal continuation', maxGoalRounds: 6 })
            json(res, { ok: true, goal: goal?.id ?? null, rounds: state.rounds.get(parent.id) ?? 0 })
            return
          }
          if (command === 'stats') {
            const parent = ctx.agents.get(state.parentId)
            let goal = null
            try {
              const view = ctx.goals.get(parent)
              goal = view === undefined ? null : { id: view.id ?? view.goal?.id ?? null, phase: view.phase ?? view.goal?.phase ?? null }
            } catch {}
            json(res, {
              ok: true,
              rounds: state.rounds.get(parent.id) ?? 0,
              modelCalls: state.modelCalls,
              settlements: state.settlements.filter(item => item.session === parent.id),
              ordinaryId: state.ordinaryId,
              goal,
            })
            return
          }
          if (command === 'wait-idle') {
            const request = await body(req)
            const deadline = Date.now() + (request.timeoutMs ?? 22000)
            let status = null
            while (Date.now() < deadline) {
              const agent = ctx.agents.get(request.childId)
              status = agent?.status ?? 'gone'
              if (status !== 'running') break
              await new Promise(resolve => setTimeout(resolve, 150))
            }
            json(res, { ok: true, status })
            return
          }
          if (command === 'cold-resume') {
            const request = await body(req)
            const parent = ctx.agents.get(state.parentId)
            try {
              const messageId = await ctx.subagents.sendMessage(parent, request.childId,
                [{ type: 'text', text: 'PROBE_FOLLOWUP 再补一句' }], { signal: AbortSignal.timeout(15000) })
              json(res, { ok: true, messageId })
            } catch (error) {
              json(res, { ok: false, error: String(error?.message ?? error) }, 500)
            }
            return
          }
          if (command === 'ordinary-child') {
            const parent = ctx.agents.get(state.parentId)
            const started = await ctx.subagents.startActivation({
              provider: 'spawn',
              delivery: 'parent',
              label: 'ordinary probe work',
              parent,
              prompt: [{ type: 'text', text: 'PROBE_ORDINARY work' }],
              signal: AbortSignal.timeout(20000),
              agentOptions: { provider: 'li-deterministic', model: 'mock' },
            })
            state.ordinaryId = started.childId
            await Promise.race([started.result, new Promise(resolve => setTimeout(resolve, 15000))])
            json(res, { ok: true, childId: started.childId })
            return
          }
          // Same dispatch the browser Client reaches: generated endpoint name,
          // wire arguments, and the owner Peer of authenticated browsers.
          // Exposes the exact agent lookup a real `remote.commands.*` call uses.
          if (command === 'gateway') {
            const request = await body(req)
            try {
              const value = await ctx.typertGateway.invoke({
                namespace: request.namespace,
                method: request.method,
                args: request.args ?? {},
                peer: ctx.connection.browserPeer,
                signal: AbortSignal.timeout(15000),
              })
              json(res, { ok: true, value })
            } catch (error) {
              json(res, {
                ok: false,
                name: error?.name ?? null,
                code: error?.code ?? null,
                message: String(error?.message ?? error),
                details: error?.details ?? null,
              })
            }
            return
          }
          if (command === 'service-command-list') {
            const request = await body(req)
            const agent = ctx.agents.get(request.sessionId ?? state.parentId)
            if (agent === undefined) { json(res, { ok: false, error: 'no-live-agent' }, 400); return }
            json(res, { ok: true, value: ctx.commands.list(agent) })
            return
          }
          if (command === 'subagent-modes') {
            const parent = ctx.agents.get(state.parentId)
            const rows = []
            for (const entry of await ctx.subagents.listDescendants(parent.id, AbortSignal.timeout(5000))) {
              rows.push({ id: entry.id, kind: entry.kind, ...(entry.kind === 'child' ? { mode: entry.mode, label: entry.label } : { reason: entry.reason }) })
            }
            json(res, { ok: true, rows })
            return
          }
          if (command === 'tools') {
            const body = await new Promise(resolve => {
              const chunks = []
              req.on('data', chunk => chunks.push(chunk))
              req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { resolve({}) } })
            })
            const agent = ctx.agents.get(body.agentId ?? state.parentId)
            if (agent === undefined) { json(res, { ok: false, error: 'no-live-parent' }, 400); return }
            const batch = await ctx.tools.execute({
              calls: [{ id: `probe-${body.name}-${Date.now()}`, name: body.name, arguments: JSON.stringify(body.arguments ?? {}) }],
              agent,
              signal: AbortSignal.timeout(20000),
            })
            const outcome = Array.isArray(batch?.results) ? batch.results[0] : undefined
            const outcomeResult = outcome?.result ?? outcome
            const text = Array.isArray(outcomeResult?.content)
              ? outcomeResult.content.filter(block => block?.type === 'text').map(block => block.text).join('\n') : null
            json(res, { ok: true, batchShape: Object.keys(batch ?? {}), isError: outcomeResult?.isError === true, value: outcomeResult?.value ?? null, text })
            return
          }
          if (command === 'start-raw') {
            const body = await new Promise(resolve => {
              const chunks = []
              req.on('data', chunk => chunks.push(chunk))
              req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { resolve({}) } })
            })
            const parent = ctx.agents.get(state.parentId)
            try {
              const started = await ctx.subagents.startActivation({
                provider: 'guide-fork',
                label: '指导: probe',
                parent,
                agentPreset: 'guide',
                prompt: [{ type: 'text', text: 'PROBE_HOLD 我们现在在干什么' }],
                signal: AbortSignal.timeout(20000),
                delivery: 'caller',
              })
              json(res, { ok: true, childId: started?.childId ?? null, keys: started ? Object.keys(started) : [] })
            } catch (error) {
              json(res, { ok: false, message: String(error?.message ?? error), stack: String(error?.stack ?? error) }, 500)
            }
            return
          }
          if (command === 'join') {
            const parent = ctx.agents.get(state.parentId)
            const started = Date.now()
            const outcome = await Promise.race([
              ctx.subagents.waitForTreeWork(parent).then(() => 'returned'),
              new Promise(resolve => setTimeout(() => resolve('timeout'), 2500)),
            ])
            json(res, { ok: true, outcome, elapsedMs: Date.now() - started })
            return
          }
          if (command === 'command') {
            const request = await body(req)
            const agent = ctx.agents.get(request.agentId ?? state.parentId)
            if (agent === undefined) { json(res, { ok: false, error: 'no-live-agent' }, 400); return }
            try {
              const execution = await ctx.commands.execute(agent, request.line, [], AbortSignal.timeout(15000))
              json(res, { ok: true, commandId: execution?.commandId ?? null, kind: execution?.result?.kind ?? null, text: execution?.result?.text ?? null })
            } catch (error) {
              json(res, { ok: false, error: String(error?.message ?? error) }, 500)
            }
            return
          }
          if (command === 'session-events') {
            // Compact, child-owned event projection used by the local takeover
            // probe: command lifecycle, guidance runtime mode and any ordinary
            // user message that would prove the line leaked into the model.
            const request = await body(req)
            const agent = ctx.agents.get(request.sessionId)
            let session = agent?.session ?? ctx.sessions.get(request.sessionId)
            let observation
            if (session === undefined && typeof ctx.get('sessionQuery')?.observeSession === 'function') {
              try {
                observation = await ctx.get('sessionQuery').observeSession(request.sessionId, { signal: AbortSignal.timeout(5000) })
                session = observation
              } catch {
                observation = undefined
              }
            }
            if (session === undefined) { json(res, { ok: false, error: 'no-session' }, 404); return }
            const inherited = Number.isSafeInteger(session.inheritedEventCount) ? session.inheritedEventCount : 0
            const rawEvents = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : session.events
            const events = (Array.isArray(rawEvents) ? rawEvents : [])
              .filter(event => event.seq >= inherited)
              .map(event => {
                const data = event.data ?? {}
                const text = Array.isArray(data.content)
                  ? data.content.filter(block => block?.type === 'text').map(block => block.text).join('\n') : null
                return {
                  seq: event.seq,
                  type: event.type,
                  ...(event.type === 'command/run' ? { name: data.name ?? null } : {}),
                  ...(event.type === 'command/done' ? { kind: data.kind ?? null } : {}),
                  ...(event.type === 'user/message' ? { text } : {}),
                  ...(event.type === 'plugin:guide/runtime' ? { mode: data.state?.mode ?? null } : {}),
                  ...(event.type === 'subagent/descriptor' ? { provider: data.provider ?? null, mode: data.mode ?? null } : {}),
                }
              })
            json(res, {
              ok: true,
              sessionId: session.header?.id ?? request.sessionId,
              live: agent !== undefined,
              inheritedEventCount: inherited,
              events,
            })
            return
          }
          if (command === 'user-prompt') {
            // The same browser-authored prompt path the guide chat composer
            // uses. The preset's pre-step takeover must execute a leading
            // /guide-mode line instead of letting the model answer it.
            const request = await body(req)
            try {
              const receipt = await ctx.subagents.prompt({
                childSessionId: request.childId,
                requestId: request.requestId ?? `probe-${Date.now()}`,
                content: [{ type: 'text', text: request.text }],
                delivery: 'queue',
              }, AbortSignal.timeout(20000))
              json(res, { ok: true, messageId: receipt?.messageId ?? null })
            } catch (error) {
              json(res, { ok: false, error: String(error?.message ?? error), stack: String(error?.stack ?? error) }, 500)
            }
            return
          }
          if (command === 'agent-tools') {
            const request = await body(req)
            const agent = ctx.agents.get(request.agentId ?? state.parentId)
            if (agent === undefined) { json(res, { ok: false, error: 'no-live-agent' }, 400); return }
            let names = []
            try { names = [...ctx.tools.view(agent).visible.keys()].sort() } catch (error) { names = [`threw:${error?.message ?? error}`] }
            json(res, { ok: true, names })
            return
          }
          if (command === 'tool-surface') {
            const parent = ctx.agents.get(state.parentId)
            let global
            let scoped
            try { global = ctx.tools.get('list_agents') === undefined ? 'undefined' : 'present' } catch (error) { global = `threw:${error?.message ?? error}` }
            try { scoped = [...ctx.tools.view(parent).visible.keys()].filter(name => ['list_agents', 'send_message', 'interrupt_agent', 'interrupt'].includes(name)) } catch (error) { scoped = [`threw:${error?.message ?? error}`] }
            json(res, { ok: true, global, scoped, agentMethods: Object.getOwnPropertyNames(Object.getPrototypeOf(ctx.agents)).slice(0, 40) })
            return
          }
          if (command === 'names') {
            const body = await new Promise(resolve => {
              const chunks = []
              req.on('data', chunk => chunks.push(chunk))
              req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { resolve({}) } })
            })
            const parent = ctx.agents.get(state.parentId)
            const names = {}
            for (const entry of await ctx.subagents.listDescendants(parent.id, AbortSignal.timeout(5000))) {
              const agent = ctx.agents.get(entry.id)
              if (agent !== undefined) names[entry.id] = ctx.subagents.namesOf(agent)
            }
            json(res, { ok: true, names })
            return
          }
          json(res, { ok: false, error: `unknown probe ${command}` }, 404)
        } catch (error) {
          state.error = String(error?.stack ?? error)
          json(res, { ok: false, error: String(error?.message ?? error), cause: String(error?.cause?.message ?? ''), causeStack: String(error?.cause?.stack ?? ''), errors: (error?.errors ?? []).map(item => String(item?.message ?? item)), stack: state.error }, 500)
        }
      })()
    },
  }), 'behavior fixture route')
}
