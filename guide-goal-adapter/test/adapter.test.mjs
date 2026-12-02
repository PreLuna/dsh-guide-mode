import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertSingleDriver, createAdapter, createIdentityReader, createSubagentsFacade, providerFromObservation } from '../core.js'

const fold = events => events.find(event => event.type === 'subagent/descriptor')?.data
const descriptor = provider => ({ type: 'subagent/descriptor', data: { mode: 'continuable', provider } })
const session = (id, provider, { cut = 0, seed = [] } = {}) => {
  const events = [...seed, descriptor(provider)]
  const value = {
    id, header: { id, origin: 'subagent', parentSession: 'parent' }, inheritedEventCount: cut,
    get seq() { return events.length }, isOwnSeq: seq => seq >= cut && seq < events.length,
    snapshotEvents: from => events.slice(from),
  }
  return { session: value, events }
}

function identityContext() {
  const listeners = new Map()
  const actors = new Map()
  return {
    actors,
    ctx: {
      agents: { get: id => actors.get(id) },
      get: key => key === 'agents' ? { get: id => actors.get(id) } : key === 'sessionQuery' ? {
        observeSession: async (id) => {
          const actor = actors.get(id)
          if (actor === undefined) return undefined
          return {
            header: actor.session.header,
            inheritedEventCount: actor.session.inheritedEventCount,
            events: actor.session.snapshotEvents(0),
            [Symbol.dispose]() {},
          }
        },
      } : undefined,
      on(name, listener) { listeners.set(name, listener); return () => listeners.delete(name) },
    },
    emit: (name, ...args) => listeners.get(name)?.(...args),
  }
}

test('the adapter requires a usable original driver and descriptor fold', () => {
  assert.throws(() => createAdapter({}, { foldDescriptor: fold }), /unavailable/)
  assert.throws(() => createAdapter({ apply() {}, inject: [] }, {}), /foldSubagentDescriptor/)
  const adapter = createAdapter({ apply() {}, inject: ['subagents'] }, { foldDescriptor: fold })
  assert.equal(adapter.name, 'guide-goal-adapter')
  assert.deepEqual(adapter.inject, ['subagents'])
})

test('single-driver guard keeps the paired profile shape', () => {
  const local = { disabled: false, options: { name: '@local/dsh-guide-goal-adapter' } }
  const originalOff = { disabled: true, options: { name: '@deepseek-ai/dsh-goal-round-driver' } }
  assertSingleDriver({ get: () => ({ entries: () => [local, originalOff] }) })
  assert.throws(() => assertSingleDriver({ get: () => ({ entries: () => [local] }) }))
  assert.throws(() => assertSingleDriver({ get: () => ({ entries: () => [local, { ...originalOff, disabled: false }] }) }))
})

test('the establishing own descriptor wins over inherited and later events', async () => {
  const { ctx, actors, emit } = identityContext()
  const inherited = { seq: 0, ...descriptor('guide-fork') }
  const worker = session('worker', 'spawn', { cut: 1, seed: [inherited] })
  const parent = { id: 'parent', session: {} }
  actors.set('parent', parent)
  actors.set('worker', { id: 'worker', session: worker.session })
  assert.equal(providerFromObservation({ header: worker.session.header, inheritedEventCount: 1, events: worker.events }, worker.session, fold), 'spawn')
  const identify = createIdentityReader(ctx, new AbortController().signal, fold)
  assert.equal(await identify(actors.get('worker')), 'spawn')
  worker.events.push(descriptor('guide-fork'))
  assert.equal(await identify(actors.get('worker')), 'spawn', 'a later descriptor cannot replace the establishing one')
  emit('session/event', worker.session, worker.events.at(-1))
  assert.equal(await identify(actors.get('worker')), 'spawn')
})

test('the facade skips a tree whose only running work is guidance', async () => {
  const native = []
  const agents = new Map([
    ['root', { id: 'root', status: 'idle' }],
    ['guide', { id: 'guide', status: 'running' }],
    ['worker', { id: 'worker', status: 'idle' }],
  ])
  const members = [
    { id: 'guide', path: 'guide', mode: 'continuable' },
    { id: 'worker', path: 'worker', mode: 'continuable' },
  ]
  const service = {
    waitForTreeWork: async () => { native.push('joined'); return true },
    listDescendants: async () => members,
  }
  const modes = []
  const ctx = { get: key => key === 'subagents' ? service : key === 'agents' ? { get: id => agents.get(id) } : key === 'sessionQuery' ? { observeSession: async () => undefined } : undefined }
  const identify = async agent => agent.id === 'guide' ? 'guide-fork' : 'spawn'
  const facade = createSubagentsFacade(ctx, identify, { set: (...value) => modes.push(value) }, new AbortController().signal, true)
  assert.equal(await facade.waitForTreeWork({ id: 'root' }), false, 'a running guide alone must not block goal rounds')
  assert.equal(native.length, 0)
  agents.get('worker').status = 'running'
  assert.equal(await facade.waitForTreeWork({ id: 'root' }), true, 'ordinary running work still joins')
  assert.deepEqual(native, ['joined'])
})

test('unknown identity stays included rather than optimistically skipped', async () => {
  const agents = new Map([['root', { id: 'root' }], ['child', { id: 'child', status: 'running' }]])
  const service = { waitForTreeWork: async () => true, listDescendants: async () => [{ id: 'child', mode: 'continuable' }] }
  const ctx = { get: key => key === 'subagents' ? service : key === 'agents' ? { get: id => agents.get(id) } : { observeSession: async () => undefined } }
  const facade = createSubagentsFacade(ctx, async () => undefined, { set() {} }, new AbortController().signal, true)
  assert.equal(await facade.waitForTreeWork({ id: 'root' }), true)
})

test('a disabled adapter keeps the native join', async () => {
  const modes = []
  const service = { waitForTreeWork: async () => true }
  const facade = createSubagentsFacade({ get: () => service }, async () => undefined, { set: (...value) => modes.push(value) },
    new AbortController().signal, false)
  assert.equal(await facade.waitForTreeWork({ id: 'root' }), true)
  assert.deepEqual(modes, [['native', 'unsupported-driver']])
})

test('the facade forwards other service members with their receiver intact', () => {
  const service = { waitForTreeWork: async () => false, value: 42, readValue() { return this.value } }
  const facade = createSubagentsFacade({ get: () => service }, async () => undefined, { set() {} }, new AbortController().signal, true)
  assert.equal(facade.readValue(), 42)
})
