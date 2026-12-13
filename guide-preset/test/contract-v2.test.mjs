import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { diskHarness } from './runtime-harness.mjs'
import { baseState } from '../../guide-engine/test-fixtures/state.mjs'
import { renderDocument, parseDocument, migrateProject, mergeStates } from '../../guide-engine/core/index.js'

const shell = { resolve: value => value, async execute(spec) {
  return { result: () => new Promise((resolve, reject) => {
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT
    const child = spawn('pwsh', ['-NoProfile', '-Command', spec.command], { cwd: spec.workdir, env, windowsHide: true })
    let stdout = '', stderr = ''; child.stdout.on('data', chunk => stdout += chunk); child.stderr.on('data', chunk => stderr += chunk)
    child.on('error', reject); child.on('exit', exitCode => resolve({ exitCode, stdout: { text: stdout }, stderr: { text: stderr } }))
  }) }
} }
const file = h => join(h.cwd, '.guide/PROJECT.md')
const testCriterion = (id, path, required = true) => ({ id, text: `实际通过 ${path}`, method: 'test', required, check: { kind: 'node-test', path } })
async function prepare(h, criteria) {
  await h.command('setup 契约验收')
  await h.command('plan W1')
  const updated = await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', acceptanceCriteria: criteria } })
  assert.equal(updated.ok, true, JSON.stringify(updated))
  await h.command('execute W1')
}

test('public contract removes dead authority/proof fields and readonly tools never write', async () => {
  const h = diskHarness(); await h.command('setup 查询契约'); await h.command('plan W1')
  assert.equal(h.tools.size, 13)
  const update = h.tools.get('guide_update').parameters
  for (const action of ['verify', 'set_authorization', 'add_evidence', 'record_skill']) assert(!update.properties.action.enum.includes(action))
  assert(!Object.hasOwn(update.properties, 'userApproved'))
  assert(!Object.hasOwn(h.tools.get('guide_prepare').parameters.properties, 'skillConsent'))
  assert(!Object.hasOwn(h.tools.get('guide_prepare').parameters.properties, 'userStarted'))
  assert(!Object.hasOwn(h.tools.get('guide_verify').parameters.properties, 'result'))
  assert.deepEqual(h.tools.get('guide_brief').parameters.properties.action.enum, ['read', 'refresh'])
  const before = readFileSync(file(h), 'utf8')
  await h.call('guide_brief', { action: 'refresh' }); const next = await h.call('guide_next')
  assert.equal(next.persisted, false); assert.equal(readFileSync(file(h), 'utf8'), before)
  assert.equal((await h.project()).next, null)
  assert.equal((await h.call('guide_update', { action: 'record_observation', payload: { sources: ['read actual file'], evidenceChecked: true } })).ok, false)
})

test('migration preserves original bytes and historical conclusions, never revives authority', async () => {
  const h = diskHarness(), state = baseState()
  state.workItems[0].authorization = { granted: true, scope: 'execute', grantedBy: 'user', at: state.updatedAt }
  state.workItems[0].status = 'verified'; state.workItems[0].verification = { status: 'passed', method: 'legacy test' }
  const original = renderDocument(state)
  mkdirSync(join(h.cwd, '.guide')); writeFileSync(file(h), original)
  await h.call('guide_brief', { action: 'read' }); assert.equal(readFileSync(file(h), 'utf8'), original)
  assert.equal((await h.command('migrate')).kind, 'success')
  const migrated = await h.project()
  assert.equal(migrated.schema, 2); assert.equal(migrated.workItems[0].authorization, undefined)
  assert.equal(migrated.workItems[0].status, 'verified'); assert.equal(migrated.workItems[0].verification.legacy, true)
  assert.equal(migrated.next, null); assert.equal(h.state().grant, null)
  const backups = readdirSync(join(h.cwd, '.guide/migrations'))
  assert.equal(backups.length, 1); assert.equal(readFileSync(join(h.cwd, '.guide/migrations', backups[0]), 'utf8'), original)
  const after = readFileSync(file(h), 'utf8'); await h.command('migrate'); assert.equal(readFileSync(file(h), 'utf8'), after)
})

test('failed migration backup leaves project and runtime permission untouched', async () => {
  const h = diskHarness(), original = renderDocument(baseState())
  mkdirSync(join(h.cwd, '.guide')); writeFileSync(file(h), original)
  const write = h.ctx.fs.writeText.bind(h.ctx.fs)
  h.ctx.fs.writeText = (target, ...args) => { if (target.targetKey.includes('migrations')) throw new Error('FS_SANDBOX_DENIED'); return write(target, ...args) }
  assert.equal((await h.command('plan W1')).kind, 'error')
  assert.equal(readFileSync(file(h), 'utf8'), original); assert.equal(h.state().grant, null)
})

test('tests and human criteria are both required; confirmation cannot cover an automatic test', async () => {
  const h = diskHarness({ shell })
  await prepare(h, [testCriterion('C1', 'pass.test.mjs'), { id: 'C2', text: '用户确认体验', method: 'user' }])
  writeFileSync(join(h.cwd, 'pass.test.mjs'), "import assert from 'node:assert/strict';assert.equal(2+3,5)\n")
  assert.equal((await h.command('accept W1 C1')).kind, 'error')
  assert.equal((await h.call('guide_check', { kind: 'node-test', path: 'other.test.mjs', workItemId: 'W1' })).status, 'rejected')
  const checked = await h.call('guide_check', { kind: 'node-test', path: 'pass.test.mjs', workItemId: 'W1' })
  assert.equal(checked.ok, true, JSON.stringify(checked)); assert.deepEqual(checked.receipt.criterionIds, ['C1'])
  const partial = await h.call('guide_verify', { workItemId: 'W1' })
  assert.equal(partial.status, 'needs-evidence'); assert.equal(partial.criteria.find(c => c.id === 'C2').status, 'missing')
  assert.equal((await h.command('accept W1 C2')).kind, 'success')
  const done = await h.call('guide_verify', { workItemId: 'W1' })
  assert.equal(done.status, 'passed', JSON.stringify(done)); assert.equal(done.criteria.length, 2)
  assert.equal((await h.call('guide_verify', { workItemId: 'W1', result: 'passed' })).status, 'rejected')
})

test('original receipts survive another session; later failure invalidates them across sessions', async () => {
  const a = diskHarness({ shell, sessionId: 'source-session' })
  await prepare(a, [testCriterion('C1', 'pass.test.mjs'), testCriterion('C2', 'fail.test.mjs', false)])
  writeFileSync(join(a.cwd, 'pass.test.mjs'), "import assert from 'node:assert/strict';assert.equal(1,1)\n")
  writeFileSync(join(a.cwd, 'fail.test.mjs'), "throw new Error('intentional')\n")
  assert.equal((await a.call('guide_check', { kind: 'node-test', path: 'pass.test.mjs', workItemId: 'W1' })).ok, true)
  await a.deps.runtime.record(a.exec, state => ({ ...state, receipts: [] })) // simulate eviction from the hot projection.
  let reads = 0
  const readSession = async id => { reads++; assert.equal(id, a.session.header.id); return { session: a.session.header, events: a.session.events, inheritedEventCount: 0 } }
  const b = diskHarness({ shell, cwd: a.cwd, sessionId: 'new-session', readSession })
  assert.equal(b.state().grant, null); await b.command('plan W1')
  const verified = await b.call('guide_verify', { workItemId: 'W1' })
  assert.equal(verified.status, 'passed', JSON.stringify(verified)); assert.equal(reads, 1)
  assert.equal((await a.call('guide_check', { kind: 'node-test', path: 'fail.test.mjs', workItemId: 'W1' })).status, 'failed')
  const stale = await b.call('guide_verify', { workItemId: 'W1' })
  assert.equal(stale.ok, false); assert.equal(stale.status, 'needs-evidence')
  assert.equal((await b.project()).workItems[0].evidenceEpoch, 1)
})

test('missing or foreign original logs fail closed without manufacturing receipts', async () => {
  const a = diskHarness({ sessionId: 'source-a' }); await a.command('setup 人工验收'); await a.command('plan W1'); await a.command('accept W1')
  const b = diskHarness({ cwd: a.cwd, sessionId: 'reader-b', readSession: async () => ({ session: { id: 'source-a', cwd: 'C:/foreign-workspace' }, events: a.session.events }) })
  await b.command('plan W1')
  const invalid = await b.call('guide_verify', { workItemId: 'W1', receiptIds: [(await a.project()).workItems[0].evidence[0].ref] })
  assert.equal(invalid.ok, false); assert.match(invalid.message, /WORKSPACE/)
  const c = diskHarness({ cwd: a.cwd, sessionId: 'no-reader' }); await c.command('plan W1')
  assert.equal((await c.call('guide_verify', { workItemId: 'W1' })).ok, false)
})

test('criteria validation and concurrent failure generations prevent false verification', () => {
  const base = migrateProject(baseState()), mine = structuredClone(base), theirs = structuredClone(base)
  mine.workItems[0].evidenceEpoch = 1; mine.workItems[0].verification = { status: 'failed' }
  theirs.workItems[0].status = 'verified'; theirs.workItems[0].verification = { status: 'passed' }
  theirs.workItems[0].updatedAt = '2026-11-28T12:00:00+08:00'
  const merged = mergeStates(base, mine, theirs, { now: '2026-11-28T12:01:00+08:00', writerId: 'guide:test' })
  assert.equal(merged.workItems[0].evidenceEpoch, 1); assert.notEqual(merged.workItems[0].verification.status, 'passed')
  base.workItems[0].acceptanceCriteria = [testCriterion('C1', 'pass.test.mjs'), testCriterion('C1', 'pass.test.mjs')]
  assert.throws(() => parseDocument(renderDocument(base)), /unique/)
})

test('deferred work needs a human resume; blocked work can plan but cannot execute', async () => {
  const h = diskHarness(); await h.command('setup 恢复流程'); await h.command('plan W1')
  await h.call('guide_update', { action: 'set_status', payload: { id: 'W1', status: 'deferred', note: '用户暂缓' } })
  assert.equal((await h.command('execute W1')).kind, 'error')
  assert.equal((await h.command('resume W1')).kind, 'success'); assert.equal(h.state().grant, null)
  await h.command('plan W1')
  await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', preconditions: [{ text: '核实条件', status: 'unmet' }] } })
  assert.equal((await h.command('execute W1')).kind, 'error')
  assert.equal((await h.command('plan W1')).kind, 'success')
  assert.equal((await h.call('write', { file_path: 'app.js' })).status, 'guarded')
  assert.equal((await h.call('guide_verify', { workItemId: 'W1' })).ok, false)
  assert.equal((await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', preconditions: [{ text: '核实条件', status: 'met' }] } })).ok, true)
  assert.equal((await h.command('execute W1')).kind, 'success')
})

test('restoring old scope text in another session never revives the old grant', async () => {
  const a = diskHarness({ sessionId: 'old-scope' }); await a.command('setup 不复活旧授权'); await a.command('plan W1')
  const original = (await a.project()).workItems[0].completionCriteria
  const b = diskHarness({ cwd: a.cwd, sessionId: 'scope-editor' }); await b.command('plan W1')
  await b.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', completionCriteria: '新的标准' } })
  await b.command('plan W1')
  await b.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', completionCriteria: original } })
  assert.equal((await a.call('write', { file_path: 'openspec/proposal.md' })).status, 'guarded')
})
