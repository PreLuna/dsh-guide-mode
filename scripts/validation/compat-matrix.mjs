/**
 * G0 partial compatibility matrix.
 *
 * This is intentionally a focused fake-host matrix, not a full DSH Host. It
 * covers the public-API contract paths the repository can assert without a live
 * profile: unsupported/source degradation, the tools.guard refusal, list_agents
 * filtering, admission ownership and settlement wrapping.
 *
 * Usage: node scripts/validation/compat-matrix.mjs [output.json]
 */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { panelCompatibility } from '../../guide-panel/compatibility.js'
import { createModelProjection, filterGuidanceRows, CONTROL_DENY_REASON } from '../../guide-panel/model-projection.js'
import { createShield } from '../../guide-panel/shield.js'
import { apply as applyShield } from '../../guide-shield/core.js'
import { assertSingleDriver, createAdapter, createSubagentsFacade } from '../../guide-goal-adapter/core.js'
import { createAdmission, probeService } from '../../guide-admission/core.js'
import { apply as applySidebar } from '../../guide-sidebar-adapter/index.js'

const outputPath = process.argv[2] ?? 'evidence/O11-validation-2026-11-03/p0-compat-baseline/matrix-result.json'
const checks = []
const items = {}

async function record(item, label, fn) {
  try {
    await fn()
    checks.push({ item, label, ok: true })
    return true
  } catch (error) {
    checks.push({ item, label, ok: false, error: String(error?.message ?? error) })
    return false
  }
}

function mark(item, status) {
  const failed = checks.some(check => check.item === item && !check.ok)
  items[item] = {
    status: failed ? 'failed' : status,
    assertions: checks.filter(check => check.item === item).length,
  }
}

class SubagentError extends Error {
  constructor(message, code) { super(message); this.code = code }
}

const panelServices = {
  webServer: { register() {} }, connection: { requestRejection() {} }, agents: { get() {} },
  sessions: { get() {} }, sessionQuery: { observeSession() {} },
  subagents: { startActivation() {}, registerProvider() {} },
  guideAdmission: { state() {}, assertAvailable() {} },
  workspaceRegistry: { archiveSession() {} }, sessionTitle: { rename() {} },
}
const panelCtx = { get: key => panelServices[key] }

// C-2 panel: unsupported source is read-only and names the reason.
await record('C-2', 'panel source unsupported -> unsupported/read-only', () => {
  const state = panelCompatibility(panelCtx, { supported: false, reason: 'unknown-version' })
  assert.equal(state.mode, 'unsupported')
  assert.equal(state.ok, false)
  assert.equal(state.writable, false)
  assert.equal(state.reason, 'unknown-version')
})

// C-1 panel: every required host method is probed individually.
await record('C-1', 'panel required host methods are probed individually', () => {
  for (const [key, methods] of Object.entries({
    webServer: ['register'], connection: ['requestRejection'], agents: ['get'], sessions: ['get'],
    sessionQuery: ['observeSession'], subagents: ['startActivation', 'registerProvider'],
    guideAdmission: ['state', 'assertAvailable'], workspaceRegistry: ['archiveSession'], sessionTitle: ['rename'],
  })) {
    for (const method of methods) {
      const original = panelServices[key][method]
      delete panelServices[key][method]
      const state = panelCompatibility(panelCtx, { supported: true })
      assert.equal(state.mode, 'unsupported', `${key}.${method} must not be silently accepted`)
      assert.equal(state.missing.includes(`${key}.${method}`), true)
      panelServices[key][method] = original
    }
  }
})

// C-2 shield: an unsupported contract reports unsupported and inject=false.
await record('C-2', 'shield unsupported source -> unsupported/off', () => {
  let state
  applyShield({ get: () => undefined, provide: (_name, value) => { state = value } }, {}, undefined,
    { supported: false, reason: 'missing-host-contract' })
  assert.equal(state.getState().mode, 'unsupported')
  assert.equal(state.getState().inject, false)
  assert.match(state.getState().reason, /missing-host-contract/)
})

// C-2 admission: a missing public API degrades with a named reason.
await record('C-2', 'admission missing contract -> unsupported', async () => {
  assert.equal(probeService({ startActivation() {} }).ok, false)
  const admission = createAdmission({ sourceError: 'unsupported-source' })
  const state = await admission.state()
  assert.equal(state.mode, 'unsupported')
  assert.equal(state.reason, 'unsupported-source')
  admission.dispose()
})

// C-2 goal: a missing waitForTreeWork keeps the native join.
await record('C-2', 'goal without waitForTreeWork -> native', async () => {
  const status = { mode: null, reason: null, set(mode, reason) { this.mode = mode; this.reason = reason } }
  const ctx = { get: key => key === 'subagents' ? { waitForTreeWork: async () => true } : undefined }
  const facade = createSubagentsFacade(ctx, async () => undefined, status, new AbortController().signal, false)
  assert.equal(await facade.waitForTreeWork({ id: 'root' }), true)
  assert.equal(status.mode, 'native')
  assert.equal(status.reason, 'unsupported-driver')
})

// C-2 sidebar: a missing public seam is reported, never thrown.
await record('C-2', 'sidebar without sidebarRightTabs -> unsupported', () => {
  let state
  applySidebar({ get: () => undefined, provide: (_name, value) => { state = value }, inject: () => {} })
  assert.equal(state.getState().supported, false)
  assert.equal(state.getState().reason, 'optional-section-injection-unavailable')
})

// C-1 goal driver pin: the original driver must exist as a disabled entry.
await record('C-1', 'goal driver pin requires the disabled original entry', () => {
  const local = { disabled: false, options: { name: '@local/dsh-guide-goal-adapter' } }
  assert.throws(() => assertSingleDriver({ get: () => ({ entries: () => [local] }) }),
    'local-only loader must not be accepted')
  assert.throws(() => createAdapter({}, { foldDescriptor: () => undefined }), /unavailable/)
  assert.throws(() => createAdapter({ apply() {}, inject: [] }, {}), /foldSubagentDescriptor/)
})

// C-8 duplicate/enabled original driver is rejected by the single-driver guard.
await record('C-8', 'duplicate or enabled original goal driver is rejected', () => {
  const local = { disabled: false, options: { name: '@local/dsh-guide-goal-adapter' } }
  const originalOff = { disabled: true, options: { name: '@deepseek-ai/dsh-goal-round-driver' } }
  assertSingleDriver({ get: () => ({ entries: () => [local, originalOff] }) })
  assert.throws(() => assertSingleDriver({ get: () => ({ entries: () => [local, { ...originalOff, disabled: false }] }) }))
  assert.throws(() => assertSingleDriver({ get: () => ({ entries: () => [local, { ...local }] }) }))
})

// C-6 shield: frozen parent -> partial; outer wrapper survives restore.
await record('C-6', 'shield frozen parent -> partial, outer wrapper survives', () => {
  const frozen = Object.freeze({ id: 'frozen', followup() {}, steer() {}, inject() {} })
  const warnings = []
  const shield = createShield({ isSettlement: () => false, logger: { warn: message => warnings.push(message) } })
  shield.shieldParent(frozen)
  assert.equal(shield.getState().mode, 'partial')
  assert.equal(warnings.length, 3)
  shield.restoreAll()

  const calls = []
  const agent = {
    id: 'outer', followup(input) { calls.push(input); return 'ok' }, steer() {}, inject() {},
  }
  const shield2 = createShield({ isSettlement: () => false })
  shield2.shieldParent(agent)
  const old = agent.followup
  const outer = function (...args) { return Reflect.apply(old, this, args) }
  agent.followup = outer
  shield2.restoreAll()
  assert.equal(agent.followup, outer)
  agent.followup({ ordinary: true })
  assert.equal(calls.length, 1)
})

// C-3/C-4: guard refusal and list filtering over public subagents data.
function modelEnvironment() {
  const identity = { isGuideId: async id => id === 'guide-1' }
  const defs = new Map()
  const guards = []
  const listeners = new Map()
  const members = [
    { id: 'guide-1', path: 'guide-1', mode: 'continuable' },
    { id: 'worker-1', path: 'worker-1', mode: 'continuable' },
  ]
  const agents = { get: id => ['parent-1', 'guide-1', 'worker-1'].includes(id) ? { id } : undefined }
  const subagents = {
    rootOf: () => ({ id: 'root-1' }),
    listDescendants: async () => members,
    namesOf: agent => ({ self: agent.id, parent: 'parent-1' }),
    resolveName: async (_caller, name) => name === 'guide' ? 'guide-1' : name,
  }
  const tools = {
    get: name => defs.get(name),
    guard(guard) { guards.push(guard); return () => { const i = guards.indexOf(guard); if (i >= 0) guards.splice(i, 1) } },
  }
  const ctx = {
    get: key => ({ tools, agents, subagents })[key],
    on() { return () => {} },
  }
  const definition = (name, execute) => ({ name, execute, output: { schema: { type: 'array' }, render: () => [] } })
  return { identity, defs, guards, agents, subagents, tools, ctx, definition, listeners }
}

await record('C-3', 'control guard and wrapper refuse a guidance target', async () => {
  const env = modelEnvironment()
  let sends = 0
  const send = env.definition('send_message', async () => { sends += 1; return { messageId: 'm1' } })
  env.defs.set('send_message', send)
  const projection = createModelProjection({ identity: env.identity })
  const dispose = projection.start(env.ctx)
  assert.equal(projection.getState().mode, 'active')
  await assert.rejects(send.execute({ agent: 'guide', message: 'x' },
    { agent: { id: 'parent-1' }, signal: new AbortController().signal }), new RegExp(CONTROL_DENY_REASON))
  assert.equal(sends, 0)
  assert.equal(env.guards.length, 1)
  assert.equal(env.guards[0]({ name: 'send_message', arguments: { agent: 'guide' }, agent: { id: 'parent-1' } }).reason, CONTROL_DENY_REASON)
  dispose()
  assert.equal(env.guards.length, 0)
})

await record('C-4', 'list rows of guidance sessions are filtered', async () => {
  const env = modelEnvironment()
  const filtered = await filterGuidanceRows({
    rows: [{ name: 'lead' }, { name: 'guide-1' }, { name: 'worker-1' }],
    caller: { id: 'parent-1' }, subagents: env.subagents, identity: env.identity,
  })
  assert.deepEqual(filtered.rows.map(row => row.name), ['lead', 'worker-1'])
})

// C-5: admission ownership changes are reported, never silently accepted.
await record('C-5', 'admission probes public methods instead of manager internals', async () => {
  const probe = probeService({ startActivation() {}, registerProvider() {}, listDescendants() {} })
  assert.equal(probe.ok, true)
  const admission = createAdmission({ agents: { get: () => undefined }, foldDescriptor: () => undefined,
    SubagentError, reserve: 2, maxGuides: 4 })
  admission.bind({ startActivation() {} })
  const state = await admission.state()
  assert.equal(state.mode, 'unsupported')
  assert.equal(state.reason, 'unsupported-subagent-contract')
  admission.dispose()
})

// C-7: the deprecated client takeover no longer exists; state stays read-only.
await record('C-7', 'second sidebar takeover is gone; state is read-only', () => {
  let state
  applySidebar({ get: key => key === 'sidebarRightTabs' ? { register() {} } : undefined,
    provide: (_name, value) => { state = value }, inject: () => {} })
  assert.equal(state.getState().supported, true)
  assert.equal(state.getState().probe, 'sidebarRightTabs.register')
})

for (const item of ['C-1', 'C-2', 'C-3', 'C-4', 'C-5', 'C-6', 'C-7', 'C-8']) mark(item, 'passed')
for (const item of ['C-9', 'C-10']) {
  items[item] = { status: 'blocked', reason: 'cold-update/upgrade-drill fixture not implemented in this matrix' }
}

const result = {
  status: 'blocked',
  scenario: 'compat-matrix-partial',
  sourceVersions: { dsh: 'support baseline >=0.2.2-rc.5 <0.3.0', sidebarRightTabs: 'public register' },
  items,
  checks,
  errors: checks.filter(check => !check.ok),
  blocked: Object.entries(items).filter(([, value]) => value.status === 'blocked').map(([key]) => key),
  limitations: [
    'C-1 is a partial probe matrix; no host source bytes are hashed any more',
    'C-3 covers the guard fast path and the resolveName wrapper, not a live provider',
    'C-9/C-10 still need cold-update and upgrade-drill fixtures',
    'no version upgrade or cold Host restart was performed',
  ],
}
mkdirSync(dirname(outputPath), { recursive: true })
writeFileSync(outputPath, JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify({ status: result.status, items: Object.fromEntries(Object.entries(items).map(([key, value]) => [key, value.status])), checks: checks.length }))
