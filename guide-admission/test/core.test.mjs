import assert from 'node:assert/strict'
import { createAdmission } from '../core.js'

/**
 * Admission is now an async policy over the public subagent service: the
 * synchronous snapshots of the reviewed build are gone, together with the
 * private manager surface (`materialize`, `resident`, `rootPools`).
 */

class NativeError extends Error { constructor(message, code) { super(message); this.code = code } }
const foldDescriptor = events => events.find(event => event.type === 'subagent/descriptor')?.data
const session = (provider) => ({ header: { origin: 'subagent' }, inheritedEventCount: 0,
  snapshotEvents: () => [{ type: 'subagent/descriptor', data: { mode: 'continuable', provider } }] })

let count = 0
const check = (fn) => { fn(); count += 1 }

function setup({ reserve = 2, maxGuides = 4, capacity = 8, sourceError, shape = true } = {}) {
  const agents = new Map([['a', { id: 'a' }], ['b', { id: 'b' }]])
  const members = new Map()
  let starts = 0
  const service = shape ? {
    config: { maxActiveSubagents: { get: () => capacity } },
    registerProvider() {},
    rootOf: () => ({ id: 'root' }),
    listDescendants: async () => [...members.values()].map((member) => member.entry),
    namesOf: (agent) => ({ self: agent.id, parent: 'root' }),
    resolveName: async (_caller, name) => name,
    startActivation: async (spec) => { starts += 1; return { childId: spec.childId ?? `child-${starts}`, spec } },
  } : { startActivation() {} }
  const admission = createAdmission({ agents: { get: id => agents.get(id) }, foldDescriptor,
    SubagentError: NativeError, sourceError, reserve, maxGuides, resolve: () => service })
  admission.bind(service)
  const add = (id, provider) => {
    const agent = { id, session: session(provider) }
    agents.set(id, agent)
    members.set(id, { entry: { id, path: id, mode: provider === 'external' ? 'external' : 'continuable' }, agent })
  }
  const signal = new AbortController().signal
  const guide = (parentId = 'a') => service.startActivation({ provider: 'guide-fork', parent: agents.get(parentId), signal })
  return { agents, members, service, admission, add, guide, signal, starts: () => starts }
}

// ── global policy without a target ────────────────────────────────────────
{
  const t = setup()
  const state = await t.admission.state()
  check(() => assert.equal(state.capacity, 8))
  check(() => assert.equal(state.budget, 6))
  check(() => assert.equal(state.allowed, true))
  check(() => assert.equal(state.enforcement, 'public-start-activation'))
  t.admission.dispose()
}
for (const [capacity, reserve, maxGuides] of [[2, 2, 4], [1, 2, 4], [8, 8, 4], [8, 9, 4]]) {
  const t = setup({ reserve, maxGuides, capacity })
  const state = await t.admission.state()
  check(() => assert.equal(state.budget, Math.max(0, capacity - reserve)))
  check(() => assert.equal(state.allowed, false))
  check(() => assert.match(state.reason, /reserve|global-guides/))
  await assert.rejects(t.guide(), (error) => error.code === 'ACTIVATION_LIMIT_REACHED' && /名额/.test(error.message))
  t.admission.dispose()
}

// ── the fifth guidance conversation is refused ────────────────────────────
{
  const t = setup({ maxGuides: 4 })
  for (let i = 0; i < 4; i += 1) t.add(`g-${i}`, 'guide-fork')
  const refused = await t.guide().then(() => null, (error) => error)
  check(() => assert.equal(refused?.code, 'ACTIVATION_LIMIT_REACHED'))
  check(() => assert.match(refused.message, /并发已达/))
  check(() => assert.equal(t.starts(), 0, 'the refused activation never reached the service'))
  t.members.delete('g-0')
  const accepted = await t.guide()
  check(() => assert.equal(accepted.childId, 'child-1'))
  check(() => assert.equal(t.starts(), 1))
  t.admission.dispose()
}

// ── ordinary work is not touched ──────────────────────────────────────────
{
  const t = setup({ capacity: 8, reserve: 2 })
  for (let i = 0; i < 6; i += 1) t.add(`w-${i}`, 'spawn')
  const ordinary = await t.service.startActivation({ provider: 'spawn', parent: t.agents.get('a'), signal: t.signal })
  check(() => assert.equal(ordinary.childId, 'child-1'))
  await assert.rejects(t.guide(), /名额紧张/)
  t.members.delete('w-0')
  const allowed = await t.guide()
  check(() => assert.equal(allowed.childId, 'child-2'))
  t.admission.dispose()
}

// ── unknown identity counts as busy, never as a guide ─────────────────────
{
  const t = setup({ maxGuides: 1 })
  t.members.set('u-1', { entry: { id: 'u-1', path: 'u-1', mode: 'continuable' },
    agent: { id: 'u-1', session: { header: { origin: 'subagent' }, inheritedEventCount: 0, snapshotEvents: () => [] } } })
  const state = await t.admission.snapshot(t.agents.get('a'))
  check(() => assert.equal(state.allowed, true))
  check(() => assert.equal(state.guides, 0))
  t.admission.dispose()
}

// ── source/shape failures degrade with a reason ───────────────────────────
{
  const t = setup({ sourceError: 'missing-host-contract:@deepseek-ai/dsh-subagent' })
  const state = await t.admission.state()
  check(() => assert.equal(state.mode, 'unsupported'))
  check(() => assert.match(state.reason, /missing-host-contract/))
  check(() => assert.equal(t.service.startActivation.name, 'startActivation'))
  t.admission.dispose()
}
{
  const t = setup({ shape: false })
  const state = await t.admission.state()
  check(() => assert.equal(state.mode, 'unsupported'))
  check(() => assert.equal(state.reason, 'unsupported-subagent-contract'))
  t.admission.dispose()
}
{
  const t = setup()
  const signal = new AbortController()
  signal.abort(new NativeError('cancel', 'ABORTED'))
  await assert.rejects(t.service.startActivation({ provider: 'guide-fork', parent: t.agents.get('a'), signal: signal.signal }))
  t.admission.dispose()
}

// ── dispose restores the original method ──────────────────────────────────
{
  const t = setup()
  const wrapper = t.service.startActivation
  check(() => assert.equal(wrapper.name, 'startActivationWithAdmission'))
  t.admission.dispose()
  check(() => assert.equal(t.service.startActivation.name, 'startActivation'))
}

// ── a replaced service is re-bound lazily ─────────────────────────────────
{
  const makeService = () => ({
    config: { maxActiveSubagents: { get: () => 8 } },
    registerProvider() {},
    rootOf: () => ({ id: 'root' }),
    listDescendants: async () => [],
    namesOf: (agent) => ({ self: agent.id }),
    resolveName: async (_caller, name) => name,
    startActivation: async () => ({ childId: 'child' }),
  })
  let current = makeService()
  const admission = createAdmission({ agents: { get: () => undefined }, foldDescriptor,
    SubagentError: NativeError, resolve: () => current })
  admission.bind(current)
  check(() => assert.equal(current.startActivation.name, 'startActivationWithAdmission'))
  const replacement = makeService()
  current = replacement
  await admission.snapshot(undefined)
  check(() => assert.equal(replacement.startActivation.name, 'startActivationWithAdmission'))
  admission.dispose()
  check(() => assert.equal(replacement.startActivation.name, 'startActivation'))
}

// ── a read-only Host proxy falls back to the advisory panel gate ───────────
{
  const agents = new Map([['a', { id: 'a' }]])
  const members = new Map()
  let starts = 0
  const target = {
    config: { maxActiveSubagents: { get: () => 8 } },
    registerProvider() {},
    rootOf: () => ({ id: 'root' }),
    listDescendants: async () => [...members.values()],
    namesOf: (agent) => ({ self: agent.id }),
    resolveName: async (_caller, name) => name,
    startActivation: async () => { starts += 1; return { childId: `child-${starts}` } },
  }
  // 0.2.2 wraps services in a Cordis proxy whose set trap swallows the write.
  const service = new Proxy(target, { set: () => true, defineProperty: () => true })
  const admission = createAdmission({ agents: { get: id => agents.get(id) }, foldDescriptor,
    SubagentError: NativeError, resolve: () => service })
  admission.bind(service)
  const state = await admission.state()
  check(() => assert.equal(state.mode, 'active'))
  check(() => assert.equal(state.enforcement, 'advisory-panel-assert'))
  check(() => assert.equal(state.capacity, 8))
  check(() => assert.equal(state.allowed, true))
  for (let i = 0; i < 4; i += 1) {
    agents.set(`g-${i}`, { id: `g-${i}`, session: session('guide-fork') })
    members.set(`g-${i}`, { id: `g-${i}`, path: `g-${i}`, mode: 'continuable' })
  }
  const refused = await admission.assertAvailable(agents.get('a')).then(() => null, (error) => error)
  check(() => assert.equal(refused?.code, 'ACTIVATION_LIMIT_REACHED'))
  check(() => assert.equal(starts, 0))
  admission.dispose()
}

// ── repeated proxy reads do not stack admission wrappers ─────────────────
{
  const agents = new Map([['a', { id: 'a' }], ['g-0', { id: 'g-0', session: session('guide-fork') }]])
  const target = {
    typertRemote: Object.freeze({ service: 'subagents' }),
    config: { maxActiveSubagents: { get: () => 8 } },
    registerProvider() {},
    rootOf: () => ({ id: 'root' }),
    listDescendants: async () => [{ id: 'g-0', path: 'g-0', mode: 'continuable' }],
    namesOf: (agent) => ({ self: agent.id }),
    resolveName: async (_caller, name) => name,
    startActivation: async () => ({ childId: 'child' }),
  }
  // Cordis hands out a fresh proxy per access over the same frozen binding.
  const access = () => new Proxy(target, { get: (object, property) => Reflect.get(object, property, object) })
  const admission = createAdmission({ agents: { get: id => agents.get(id) }, foldDescriptor,
    SubagentError: NativeError, resolve: access })
  for (let i = 0; i < 5; i += 1) await admission.state({ sessionId: 'a' })
  const before = (await admission.state()).revision
  // One guide activation must snapshot exactly once, not once per proxy read.
  await target.startActivation({ provider: 'guide-fork', parent: agents.get('a'), signal: new AbortController().signal })
  const after = (await admission.state()).revision
  check(() => assert.equal(after - before, 2, 'one wrapper snapshot plus the state read'))
  admission.dispose()
  check(() => assert.equal(target.startActivation.name, 'startActivation'))
}

console.log(`guide-admission core: ${count} checks passed`)
