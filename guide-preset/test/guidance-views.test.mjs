import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { diskHarness } from './runtime-harness.mjs'

function shellFor(outcomes) {
  return { resolve: value => value, async execute() {
    return { result: async () => ({ exitCode: 0, stdout: { text: 'ok 1 - test\n' }, stderr: { text: '' }, ...outcomes.shift() }) }
  } }
}
async function prepared({ requiredSecond = false } = {}) {
  const h = diskHarness({ shell: shellFor([{}, { exitCode: 1 }, {}]) })
  await h.command('setup 证据范围')
  writeFileSync(join(h.cwd, 'a.test.mjs'), 'first check')
  writeFileSync(join(h.cwd, 'b.test.mjs'), 'second check')
  await h.command('plan W1')
  await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', acceptanceCriteria: [
    { id: 'C1', text: 'first', method: 'test', check: { kind: 'node-test', path: 'a.test.mjs' } },
    { id: 'C2', text: 'second', method: 'test', required: requiredSecond, check: { kind: 'node-test', path: 'b.test.mjs' } },
  ] } })
  await h.command('execute W1')
  const check = path => h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path })
  await check('a.test.mjs'); const failed = await check('b.test.mjs'); const passed = await check('a.test.mjs')
  return { h, failed, passed }
}

test('selected C1 can pass while C2 is missing in selection but has a verified current failed receipt', async () => {
  const { h, failed, passed } = await prepared()
  const result = await h.call('guide_verify', { workItemId: 'W1', receiptIds: [passed.receipt.id] })
  assert.equal(result.status, 'passed')
  assert.equal(result.evidenceScope.mode, 'selected')
  assert.equal(result.criteria.find(value => value.id === 'C2').status, 'missing')
  assert.deepEqual(result.criterionEvidence.find(value => value.id === 'C2'), {
    id: 'C2', verificationStatus: 'missing', otherCurrentResult: 'failed', otherReceiptId: failed.receipt.id,
  })
  const text = h.tools.get('guide_verify').output.render({}, result)[0].text
  assert(text.includes('不能据此断言历史未执行'))
  assert(text.includes('其他可核实当前记录 failed'))
  assert.equal(h.state().failures.W1, 1)
})

test('informational evidence outside selection cannot satisfy a missing required criterion', async () => {
  const { h } = await prepared({ requiredSecond: true })
  h.ctx.shell = shellFor([{}, {}])
  await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'b.test.mjs' })
  const latest = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'a.test.mjs' })
  const result = await h.call('guide_verify', { workItemId: 'W1', receiptIds: [latest.receipt.id] })
  assert.equal(result.status, 'needs-evidence')
  assert.equal(result.criteria.find(value => value.id === 'C2').status, 'missing')
  assert.equal(result.criterionEvidence.find(value => value.id === 'C2').otherCurrentResult, 'passed')
  assert.notEqual((await h.project()).workItems[0].status, 'verified')
})

test('stale indexed evidence is not described as confirmed execution; default selection still includes current failures', async () => {
  const { h, passed } = await prepared()
  const all = await h.call('guide_verify', { workItemId: 'W1' })
  assert.equal(all.evidenceScope.mode, 'indexed')
  assert.equal(all.criteria.find(value => value.id === 'C2').status, 'failed')
  writeFileSync(join(h.cwd, 'a.test.mjs'), 'source changed after check')
  h.ctx.shell = shellFor([{}])
  const fresh = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'a.test.mjs' })
  assert.equal(fresh.status, 'checked')
  const selected = await h.call('guide_verify', { workItemId: 'W1', receiptIds: [fresh.receipt.id] })
  assert.equal(selected.status, 'passed')
  assert.equal(selected.criterionEvidence.find(value => value.id === 'C2').otherCurrentResult, null)
  assert.equal((await h.call('guide_verify', { workItemId: 'W1', receiptIds: ['forged-ref'] })).status, 'rejected')
  assert(passed.receipt.id !== fresh.receipt.id)
})

test('overview is a read-only projection and marks uncertain recommendations rather than claiming fresh coverage', async () => {
  const h = diskHarness(); await h.command('setup 概览只读')
  const file = join(h.cwd, '.guide/PROJECT.md'), before = readFileSync(file, 'utf8'), count = h.session.events.length
  const result = await h.call('guide_brief', { action: 'read', view: 'overview' })
  assert.equal(result.overview.goal, '概览只读')
  assert.equal(result.overview.grantsAuthority, false)
  assert.equal(result.persisted, false)
  assert.equal(readFileSync(file, 'utf8'), before)
  assert.equal(h.session.events.length, count + 1, 'the read records only runtime provenance')
  assert.equal(h.state().grant, null)
  assert.equal(h.state().briefVersion, result.version)
  assert.match(h.state().briefDigest, /^sha256:/)
  assert.equal(typeof h.state().briefReadAt, 'string')
  assert.equal((await h.call('pwsh', { command: 'echo denied' })).status, 'guarded')
  const state = await h.project(); state.basis.stale = true; state.basis.staleReason = 'needs evidence'
  const { renderDocument } = await import('../engine/index.js')
  writeFileSync(file, renderDocument(state))
  const stale = await h.call('guide_brief', { action: 'refresh', view: 'overview' })
  assert.equal(stale.overview.next.provisional, true)
  assert(h.tools.get('guide_brief').output.render({}, stale)[0].text.includes('待核对候选'))
})

test('brief provenance is recorded without changing authority and is exposed in the state block', async () => {
  const h = diskHarness(); await h.command('setup 新鲜度')
  const before = (await h.project()).version
  const result = await h.call('guide_brief', { action: 'read' })
  assert.equal(result.brief.version, before)
  assert.equal(result.brief.digest, h.state().briefDigest)
  assert.equal(h.state().briefVersion, before)
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)
  const block = h.contexts[0].text({ agent: h.exec.agent })
  assert(block.includes(`简报新鲜度：最近读取 v${before}`))
  assert(block.includes('文件可能已变化'))
  const next = await h.call('guide_next', {})
  assert.equal(next.brief.version, before)
  assert.equal(h.state().briefVersion, before)
  assert.equal(h.state().grant, null)
})

test('pre-step refresh makes an out-of-band brief change visible without claiming a new read', async () => {
  const h = diskHarness(); await h.command('setup 外部编辑')
  const read = await h.call('guide_brief', { action: 'read' })
  const state = await h.project()
  state.version = read.version + 1
  state.project.goal = '外部修改后的目标'
  const { renderDocument } = await import('../engine/index.js')
  writeFileSync(join(h.cwd, '.guide/PROJECT.md'), renderDocument(state))
  const hook = h.hooks.get('agent/pre-step')
  assert.equal(typeof hook, 'function')
  await hook({ agent: h.exec.agent, messages: [], signal: new AbortController().signal },
    async () => ({ kind: 'enter' }))
  const block = h.contexts[0].text({ agent: h.exec.agent })
  assert(block.includes(`只读到 v${read.version}`), block)
  assert(block.includes(`v${state.version}`), block)
  assert(h.state().briefVersion === read.version, 'the explicit read provenance must not be rewritten')
})

test('a guide session that has not read the brief warns before making state claims', async () => {
  const h = diskHarness(); await h.command('setup 未读新鲜度')
  const block = h.contexts[0].text({ agent: h.exec.agent })
  assert(block.includes('本会话尚未 guide_brief(read)'))
  assert(block.includes('不要声称当前工作项状态'))
})

test('overview reports omitted rows and handoff reuses sources without loading skills, writing files or transferring authority', async () => {
  const h = diskHarness(); await h.command('setup 消息交接')
  for (let i = 0; i < 10; i++) await h.command(`add 工作包 ${i}`)
  h.ctx.skills.list = () => { throw new Error('handoff must not load a workflow skill') }
  const overview = await h.call('guide_brief', { action: 'read', view: 'overview' })
  assert.equal(overview.overview.active.length, 8)
  assert.equal(overview.overview.omittedActive, 3)
  const file = join(h.cwd, '.guide/PROJECT.md'), before = readFileSync(file, 'utf8'), count = h.session.events.length
  const result = await h.call('guide_prepare', { action: 'handoff', workItemId: 'W1', context: 'caller supplied assumption' })
  assert.equal(result.status, 'handoff')
  assert.equal(result.persisted, false)
  assert.equal(result.authorizationTransferred, false)
  assert(result.task.includes('.guide/PROJECT.md'))
  assert(result.task.includes('未独立核实'))
  assert(result.task.includes('不转移授权'))
  assert.equal(readFileSync(file, 'utf8'), before)
  assert.equal(h.session.events.length, count)
  assert.equal(h.state().grant, null)
  assert.equal((await h.call('guide_prepare', { action: 'handoff', workItemId: 'W1', skillName: 'handoff' })).status, 'error')
})
