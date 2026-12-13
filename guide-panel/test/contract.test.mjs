/**
 * Composition contract: the real identity reader and the B' projection must
 * agree on the async classifier name. Fake-only projection tests previously
 * exposed `isGuide`, while `createIdentity()` returns `isGuideId`; this test
 * exercises the actual pair through a wrapped `list_agents` definition.
 *
 *   node guide-panel/test/contract.test.mjs
 */
import assert from 'node:assert'
import { createIdentity, GUIDE_PROVIDER } from '../identity.js'
import { createModelProjection } from '../model-projection.js'

const descriptor = (provider = GUIDE_PROVIDER, mode = 'continuable') => ({
  type: 'subagent/descriptor',
  data: { mode, provider },
})

const foldDescriptor = (events) => events.find(event => event.type === 'subagent/descriptor')?.data

function session(id, events) {
  return {
    id,
    header: { id, origin: 'subagent', parentSession: 'parent-1' },
    inheritedEventCount: 0,
    get seq() { return events.length },
    snapshotEvents(fromSeq = 0) { return events.slice(fromSeq) },
  }
}

const guide = session('guide-1', [descriptor()])
const worker = session('worker-1', [descriptor('spawn')])
const sessions = new Map([[guide.id, guide], [worker.id, worker]])
const identity = createIdentity({
  sessions: { get: id => sessions.get(id) },
  agents: { get: () => undefined },
  foldDescriptor,
})

assert.equal(typeof identity.isGuideId, 'function')
assert.equal(await identity.isGuideId('guide-1'), true)
assert.equal(await identity.isGuideId('worker-1'), false)

const definition = {
  name: 'list_agents',
  execute: async () => [
    { name: 'lead', status: 'running' },
    { name: 'guide-1', status: 'running', description: '指导: contract' },
    { name: 'worker-1', status: 'running', description: 'work' },
  ],
  output: { schema: { type: 'array' }, render: () => [] },
}
const tools = {
  items: new Map([['list_agents', definition]]),
  get(name) { return this.items.get(name) },
  guard() { return () => {} },
}
const agents = {
  get(id) {
    const live = sessions.get(id)
    return live === undefined ? undefined : { id, session: live }
  },
}
const subagents = {
  rootOf: () => ({ id: 'root-1' }),
  listDescendants: async () => [{ id: 'guide-1', path: 'guide-1' }, { id: 'worker-1', path: 'worker-1' }],
  namesOf: (agent) => ({ self: agent.id, parent: 'parent-1' }),
  resolveName: async (_caller, name) => name,
}
const ctx = {
  get: (key) => ({ tools, agents, subagents })[key],
  on: () => () => {},
}

const projection = createModelProjection({ identity })
const dispose = projection.start(ctx)
assert.equal(projection.getState().mode, 'active')
const output = await definition.execute({}, { agent: { id: 'parent-1' }, signal: new AbortController().signal })
assert.deepEqual(output.map((entry) => entry.name), ['lead', 'worker-1'],
  'the real identity reader must drive the list wrapper')
dispose()

console.log('guide-panel identity/projection contract: all checks passed')
