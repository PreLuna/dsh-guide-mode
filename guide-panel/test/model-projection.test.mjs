/**
 * O6 projection tests for the public-API implementation.
 *
 * The reviewed build decorated definitions at `tools.register` time and keyed
 * them to first-party module identities. This build finds definitions through
 * `tools.get(name)`, filters `list_agents` rows through `subagents` data, and
 * refuses control targets through `tools.guard` plus a thin async wrapper.
 *
 *   node guide-panel/test/model-projection.test.mjs
 */
import assert from 'node:assert'
import { createModelProjection, filterGuidanceRows, CONTROL_DENY_REASON } from '../model-projection.js'

const identity = { isGuideId: async (id, { signal } = {}) => signal?.aborted ? undefined : id === 'guide-1' }

const GUIDE = { id: 'guide-1', path: 'guide-1', mode: 'continuable' }
const GUIDE_CHILD = { id: 'guide-child-1', path: 'guide-1/helper', mode: 'continuable' }
const WORKER = { id: 'worker-1', path: 'worker-1', mode: 'continuable' }

function definition(name, execute) {
  return { name, execute, output: { schema: { type: 'array' }, render: () => [] } }
}

function environment({ defs = {}, members = [GUIDE, WORKER], identityValue = identity, withGuard = true } = {}) {
  const items = new Map(Object.entries(defs))
  const guards = []
  const listeners = new Map()
  const agents = {
    get(id) {
      if (id === 'parent-1' || id === 'guide-1' || id === 'worker-1' || id === 'guide-child-1') return { id }
      return undefined
    },
  }
  const subagents = {
    rootOf: () => ({ id: 'root-1' }),
    listDescendants: async () => members,
    namesOf: (agent) => ({ self: agent.id === 'guide-1' ? 'guide-1' : agent.id, parent: 'parent-1' }),
    resolveName: async (_caller, name) => name === 'guide-1' || name === 'guide' ? 'guide-1' : name,
  }
  const tools = {
    get: (name) => items.get(name),
  }
  if (withGuard) {
    tools.guard = (guard) => {
      guards.push(guard)
      return () => {
        const index = guards.indexOf(guard)
        if (index >= 0) guards.splice(index, 1)
      }
    }
  }
  const ctx = {
    get: (key) => ({ tools, agents, subagents })[key],
    on(name, listener) {
      listeners.set(name, listener)
      return () => listeners.delete(name)
    },
  }
  return {
    tools, agents, subagents, ctx, items, guards,
    fireChange: () => listeners.get('tools/change')?.(),
    create: (options = {}) => createModelProjection({ identity: identityValue, ...options }),
  }
}

const execFor = (id = 'parent-1') => ({ agent: { id }, signal: new AbortController().signal })

// ── pure row filter ────────────────────────────────────────────────────────
{
  const rows = [{ name: 'lead' }, { name: 'guide-1' }, { name: 'worker-1' }, { name: 'guide-1/helper' }, { name: 'x' }]
  const filtered = await filterGuidanceRows({
    rows, caller: { id: 'parent-1' }, subagents: environment().subagents, identity,
  })
  assert.deepEqual(filtered.rows.map((row) => row.name), ['lead', 'worker-1', 'x'])
  assert.equal(rows.length, 5, 'the input array is not mutated')
  assert.deepEqual([...filtered.hidden.ids], ['guide-1'])
}
{
  const unknown = { isGuideId: async () => undefined }
  const env = environment({ members: [GUIDE, WORKER], identityValue: unknown })
  const rows = [{ name: 'guide-1' }, { name: 'worker-1' }]
  const filtered = await filterGuidanceRows({ rows, caller: { id: 'parent-1' }, subagents: env.subagents, identity: unknown })
  assert.equal(filtered.rows.length, 2, 'unknown identity is kept')
}
{
  const throwing = { isGuideId: async () => { throw new Error('boom') } }
  const env = environment()
  const rows = [{ name: 'guide-1' }]
  const filtered = await filterGuidanceRows({ rows, caller: { id: 'parent-1' }, subagents: env.subagents, identity: throwing })
  assert.equal(filtered.rows.length, 1)
}
{
  const env = environment()
  const filtered = await filterGuidanceRows({ rows: [{ name: 'lead' }], caller: { id: 'parent-1' }, subagents: { ...env.subagents, listDescendants: async () => { throw new Error('no catalog') } }, identity })
  assert.equal(filtered.rows.length, 1, 'a failed catalog read keeps the original rows')
}

// ── active: list filtered, controls refused ───────────────────────────────
{
  let sends = 0
  let stops = 0
  const env = environment({
    defs: {
      list_agents: definition('list_agents', async () => [{ name: 'lead' }, { name: 'guide-1' }, { name: 'worker-1' }]),
      send_message: definition('send_message', async () => { sends += 1; return { messageId: 'm1' } }),
      interrupt_agent: definition('interrupt_agent', async () => { stops += 1; return { accepted: true } }),
    },
  })
  const listDef = env.items.get('list_agents')
  const sendDef = env.items.get('send_message')
  const interruptDef = env.items.get('interrupt_agent')
  const originals = { list: listDef.execute, send: sendDef.execute, interrupt: interruptDef.execute }
  const projection = env.create()
  assert.equal(projection.getState().mode, 'pending')
  const dispose = projection.start(env.ctx)
  assert.equal(projection.getState().mode, 'active')
  assert.equal(env.guards.length, 1)
  assert.notEqual(listDef.execute, originals.list)

  const exec = execFor()
  assert.deepEqual((await listDef.execute({}, exec)).map((row) => row.name), ['lead', 'worker-1'])

  await assert.rejects(sendDef.execute({ agent: 'guide-1', message: 'x' }, exec), new RegExp(CONTROL_DENY_REASON))
  assert.equal(sends, 0, 'the refused send never reached the original body')
  assert.deepEqual(await sendDef.execute({ agent: 'worker-1', message: 'x' }, exec), { messageId: 'm1' })
  assert.equal(sends, 1)
  await assert.rejects(interruptDef.execute({ agent: 'guide-1' }, exec), new RegExp(CONTROL_DENY_REASON))
  assert.equal(stops, 0)
  assert.deepEqual(await interruptDef.execute({ agent: 'worker-1' }, exec), { accepted: true })
  assert.equal(stops, 1)

  // The synchronous guard knows the guide after the list call classified it.
  const denial = env.guards[0]({ name: 'send_message', arguments: { agent: 'guide-1' }, agent: { id: 'parent-1' } })
  assert.equal(denial.reason, CONTROL_DENY_REASON)
  assert.equal(env.guards[0]({ name: 'send_message', arguments: { agent: 'worker-1' }, agent: { id: 'parent-1' } }), undefined)
  assert.equal(env.guards[0]({ name: 'wait_agent', arguments: { agent: 'guide-1' }, agent: { id: 'parent-1' } }), undefined)

  dispose()
  assert.equal(projection.getState().mode, 'unsupported')
  assert.equal(projection.getState().reason, 'stopped')
  assert.equal(env.guards.length, 0, 'the guard disposer ran')
  assert.equal(listDef.execute, originals.list)
  assert.equal(sendDef.execute, originals.send)
  assert.equal(interruptDef.execute, originals.interrupt)
}

// ── idle: no target tools ─────────────────────────────────────────────────
{
  const env = environment()
  const projection = env.create()
  const dispose = projection.start(env.ctx)
  assert.equal(projection.getState().mode, 'idle')
  assert.equal(projection.getState().reason, 'no-target-tools')
  assert.equal(projection.getState().tools.list_agents.reason, 'not-exposed')
  dispose()
}

// ── off: nothing installs ─────────────────────────────────────────────────
{
  const env = environment({ defs: { list_agents: definition('list_agents', async () => []) } })
  const listDef = env.items.get('list_agents')
  const original = listDef.execute
  const projection = env.create({ hideGuidance: false, blockControl: false })
  const dispose = projection.start(env.ctx)
  assert.equal(projection.getState().mode, 'off')
  assert.equal(listDef.execute, original)
  assert.equal(env.guards.length, 0)
  dispose()
}

// ── blockControl=false: list only ─────────────────────────────────────────
{
  let sends = 0
  const env = environment({
    defs: {
      list_agents: definition('list_agents', async () => [{ name: 'guide-1' }, { name: 'worker-1' }]),
      send_message: definition('send_message', async () => { sends += 1; return { messageId: 'm1' } }),
    },
  })
  const sendDef = env.items.get('send_message')
  const projection = env.create({ blockControl: false })
  const dispose = projection.start(env.ctx)
  assert.equal(env.guards.length, 0)
  assert.equal(projection.getState().tools.send_message.enabled, false)
  assert.deepEqual(await sendDef.execute({ agent: 'guide-1' }, execFor()), { messageId: 'm1' })
  assert.equal(sends, 1)
  dispose()
}

// ── unsupported: no public guard seam ─────────────────────────────────────
{
  const env = environment({ defs: { list_agents: definition('list_agents', async () => []) }, withGuard: false })
  const listDef = env.items.get('list_agents')
  const original = listDef.execute
  const projection = env.create()
  const dispose = projection.start(env.ctx)
  assert.equal(projection.getState().mode, 'unsupported')
  assert.equal(projection.getState().reason, 'tools-guard-unavailable')
  assert.equal(listDef.execute, original)
  dispose()
}

// ── unsupported: missing identity contract ────────────────────────────────
{
  const env = environment()
  const projection = createModelProjection({ identity: {} })
  const dispose = projection.start(env.ctx)
  assert.equal(projection.getState().mode, 'unsupported')
  assert.equal(projection.getState().reason, 'identity-contract')
  dispose()
}

// ── tools/change re-decorates a replacement definition ────────────────────
{
  const env = environment()
  const projection = env.create()
  const dispose = projection.start(env.ctx)
  assert.equal(projection.getState().mode, 'idle')
  const fresh = definition('list_agents', async () => [{ name: 'guide-1' }, { name: 'worker-1' }])
  env.items.set('list_agents', fresh)
  env.fireChange()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(projection.getState().mode, 'active')
  assert.deepEqual((await fresh.execute({}, execFor())).map((row) => row.name), ['worker-1'])
  dispose()
}

// ── frozen definition stays unsupported, not silently trusted ─────────────
{
  const frozen = Object.freeze(definition('list_agents', async () => []))
  const env = environment({ defs: { list_agents: frozen } })
  const projection = env.create()
  const dispose = projection.start(env.ctx)
  assert.equal(projection.getState().mode, 'partial')
  assert.equal(projection.getState().tools.list_agents.reason, 'unsupported-shape')
  dispose()
}

console.log('guide-panel model projection: all checks passed')
