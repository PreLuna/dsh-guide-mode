import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { diskHarness } from './runtime-harness.mjs'

const success = { exitCode: 0, stdout: { text: 'ok 1 - actual test\n' }, stderr: { text: '' } }
function shellFor(outcomes) {
  const calls = []
  return { calls, resolve: request => request, async execute(spec) {
    calls.push(spec)
    return { result: async () => ({ ...success, ...outcomes.shift() }) }
  } }
}
async function prepared(outcomes = [{}]) {
  const shell = shellFor(outcomes), h = diskHarness({ shell })
  await h.command('setup 状态反馈测试')
  await h.command('plan W1')
  writeFileSync(join(h.cwd, 'check.test.mjs'), "import assert from 'node:assert/strict'; assert.equal(2+3,5)\n")
  await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', acceptanceCriteria: [
    { id: 'C1', text: '真实检查通过', method: 'test', check: { kind: 'node-test', path: 'check.test.mjs' } },
  ] } })
  await h.command('execute W1')
  return { h, shell }
}
const check = h => h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'check.test.mjs' })
const rendered = (h, name, result) => h.tools.get(name).output.render({}, result).map(block => block.text ?? '').join('\n')
const projectFile = h => join(h.cwd, '.guide/PROJECT.md')

test('check result exposes its real project write and post-check version without an extra model read', async () => {
  const { h } = await prepared()
  const before = await h.project(), result = await check(h), after = await h.project()
  assert.equal(result.status, 'checked')
  assert.equal(after.version, before.version + 1)
  assert.equal(result.effects.projectWrite, 'recorded')
  assert.equal(result.effects.projectVersion, after.version)
  assert.equal(result.currentState.project.version, after.version)
  assert.equal(result.currentState.project.workItem.status, after.workItems[0].status)
  assert.equal(result.currentState.project.workItem.verification, after.workItems[0].verification.status)
  assert.notEqual(result.currentState.project.workItem.verification, 'passed')
  assert.equal(result.currentState.lastCheck.outcome, 'passed')
  const text = rendered(h, 'guide_check', result)
  assert(text.includes(`项目记录 已写入 v${after.version}`))
  assert(text.includes(`项目 v${after.version}`))
  assert(text.includes(`验收 ${after.workItems[0].verification.status}`))
  assert(h.contexts[0].text({ agent: h.exec.agent }).includes(`项目记录：v${after.version}`))
})

test('failed check, timeout and regrant report the actual counter origin and keep old receipts invalidated', async () => {
  const { h, shell } = await prepared([{}, { exitCode: 1 }, { exitCode: 1, timedOut: true, stdout: { text: 'progress before timeout' } }, {}])
  const first = await check(h), failed = await check(h), timeout = await check(h)
  assert.deepEqual([first, failed, timeout].map(value => value.currentState.failureBudget.used), [0, 1, 1])
  assert.equal(timeout.currentState.execution.mode, 'discuss')
  assert.equal(timeout.currentState.execution.paused, true)
  assert.equal(timeout.currentState.execution.grantSource, null)
  assert.equal(timeout.currentState.recovery, 'resolve-block-and-human-authorize')
  assert.equal(timeout.currentState.project.workItem.verification, 'needs-review')
  const old = timeout.currentState.recentReceipts.find(value => value.id === first.receipt.id)
  const own = timeout.currentState.recentReceipts.find(value => value.id === timeout.receipt.id)
  assert.equal(old.invalidatedBy, timeout.receipt.id)
  assert.equal(own.invalidatedBy, null)
  assert.equal(own.ok, false)
  assert.equal(own.outcome, 'timed-out')
  const blocked = await check(h)
  assert.equal(blocked.status, 'rejected')
  assert.equal(blocked.effects.projectWrite, 'not-attempted')
  assert.equal(blocked.currentState.failureBudget.used, 1)
  assert.equal(shell.calls.length, 3)
  const grant = await h.command('execute W1')
  assert(grant.text.includes('功能失败次数从 0 开始'))
  const status = await h.call('guide_control', { action: 'status' })
  assert.equal(status.currentState.failureBudget.used, 0)
  assert.equal(status.currentState.failureBudget.resetOn, 'human-plan-or-execute')
  assert.equal(shell.calls.length, 3, 'the budget reset precedes any new successful check')
  const recovered = await check(h)
  assert.equal(recovered.status, 'checked')
  assert.equal(recovered.currentState.recentReceipts.find(value => value.id === first.receipt.id).invalidatedBy, timeout.receipt.id)
  assert.equal(recovered.currentState.recentReceipts.at(-1).invalidatedBy, null)
})

test('successful checks, verification and receipt invalidation do not clear the current authorization budget', async () => {
  const { h } = await prepared([{ exitCode: 1 }, {}, {}])
  await check(h)
  const passed = await check(h)
  assert.equal(passed.currentState.failureBudget.used, 1)
  const before = await h.project(), verified = await h.call('guide_verify', { workItemId: 'W1' }), after = await h.project()
  assert.equal(verified.status, 'passed')
  assert.equal(after.workItems[0].status, 'verified')
  assert.equal(verified.currentState.project.workItem.verification, 'passed')
  assert.equal(verified.currentState.project.version, after.version)
  assert.equal(verified.effects.projectVersion, after.version)
  assert(after.version > before.version)
  assert.equal(verified.effects.projectWrite, 'recorded')
  assert.equal(verified.effects.runtimeWrite, 'recorded')
  assert.equal(verified.currentState.failureBudget.used, 1)
  assert(rendered(h, 'guide_verify', verified).includes(`项目记录 已写入 v${after.version}`))
  await h.deps.runtime.record(h.exec, state => ({ ...state, receipts: state.receipts.map(receipt => ({ ...receipt, invalidatedBy: 'later-probe' })) }))
  assert.equal((await h.call('guide_control', { action: 'status' })).currentState.failureBudget.used, 1)
})

test('status is read-only, refreshes external project edits and clears missing or unreadable cached state', async () => {
  const { h } = await prepared()
  const prior = await h.project()
  // Another writer changes the file through the store without updating this session's cache.
  await h.deps.store.update(h.exec, { action: 'set_status', payload: { id: 'W1', status: 'doing' } })
  const original = readFileSync(projectFile(h), 'utf8'), eventCount = h.session.events.length
  const read = await h.call('guide_control', { action: 'status' })
  assert.equal(read.currentState.project.version, prior.version + 1)
  assert.equal(h.deps.cache.get(h.session).version, prior.version + 1)
  assert.equal(readFileSync(projectFile(h), 'utf8'), original)
  assert.equal(h.session.events.length, eventCount)
  unlinkSync(projectFile(h))
  const missing = await h.call('guide_control', { action: 'status' })
  assert.equal(missing.currentState.project.exists, false)
  assert.equal(h.deps.cache.has(h.session), false)
  assert(h.contexts[0].text({ agent: h.exec.agent }).includes('先 guide_brief(read)'))
  writeFileSync(projectFile(h), 'invalid project document')
  const unreadable = await h.call('guide_control', { action: 'status' })
  assert.equal(unreadable.ok, false)
  assert.equal(unreadable.currentState.available, false)
  assert.equal(h.deps.cache.has(h.session), false)
  assert(rendered(h, 'guide_control', unreadable).includes('不能沿用旧版本'))
})

test('a long receipt history cannot displace current budget, project version or cleanup facts from the rendered head', async () => {
  const { h } = await prepared()
  await h.deps.runtime.record(h.exec, state => ({ ...state, failures: { W1: 2 },
    receipts: Array.from({ length: 64 }, (_, index) => ({ id: `old-${index}`, workItemId: 'W1', kind: 'command', ok: false,
      outcome: 'failed', evidenceEpoch: 0, reason: 'unneeded historical detail'.repeat(2000) })) }))
  const result = await h.call('guide_control', { action: 'status' })
  const text = rendered(h, 'guide_control', result)
  assert.equal(result.runtime.receipts.length, 64, 'structured runtime remains available')
  assert.equal(result.currentState.recentReceipts.length, 6)
  assert(text.length < 4096)
  assert(text.slice(0, 1000).includes('W1 2/3'))
  assert(text.slice(0, 1000).includes(`项目 v${(await h.project()).version}`))
  assert(!text.includes('unneeded historical detail'))
  assert(!text.includes('有效通过'))
})

test('discussion file checks and rejected verification do not claim a project write', async () => {
  const h = diskHarness(); await h.command('setup 只读与核验')
  writeFileSync(join(h.cwd, 'note.md'), 'existing file')
  const before = readFileSync(projectFile(h), 'utf8')
  const file = await h.call('guide_check', { kind: 'file', workItemId: 'W1', path: 'note.md' })
  assert.equal(file.effects.projectWrite, 'not-attempted')
  assert.equal(file.effects.runtimeWrite, 'recorded')
  assert.equal(readFileSync(projectFile(h), 'utf8'), before)
  await h.command('plan W1')
  const verified = await h.call('guide_verify', { workItemId: 'W1' })
  assert.equal(verified.status, 'needs-evidence')
  assert.equal(verified.effects.projectWrite, 'not-attempted')
  assert.equal(verified.effects.runtimeWrite, 'not-recorded')
  assert.equal(readFileSync(projectFile(h), 'utf8'), before)
  const recordedFile = await h.call('guide_check', { kind: 'file', workItemId: 'W1', path: 'note.md' })
  assert.equal(recordedFile.effects.projectWrite, 'recorded')
  assert(recordedFile.currentState.project.version > file.currentState.project.version)
})

test('unconfirmed cleanup reports the restart boundary and does not offer same-session recovery', async () => {
  const { h } = await prepared()
  await h.deps.runtime.record(h.exec, state => ({ ...state, mode: 'discuss', grant: null, paused: true,
    reason: 'GUIDE_CHECK_EXECUTION_ERROR: cleanup unavailable', lastCheck: { workItemId: 'W1', outcome: 'execution-error', cleanupConfirmed: false } }))
  const result = await h.call('guide_control', { action: 'status' })
  assert.equal(result.currentState.recovery, 'restart-required')
  assert.equal(result.currentState.execution.blockedReason, 'process-cleanup-unconfirmed')
  const text = rendered(h, 'guide_control', result)
  assert(text.includes('进程清理未确认'))
  assert(text.includes('重启宿主并在新会话继续'))
  assert(!text.includes('可在本会话恢复'))
  assert.equal((await h.command('execute W1')).kind, 'error')
})

test('recording failure and post-check read failure remain explicit rather than claiming unchanged or known state', async () => {
  const { h } = await prepared()
  h.ctx.fs.writeText = () => { throw new Error('write denied') }
  const rejected = await check(h)
  assert.equal(rejected.status, 'rejected')
  assert.equal(rejected.effects.projectWrite, 'unconfirmed')
  assert.equal(rejected.currentState.execution.paused, true)
  assert(rendered(h, 'guide_check', rejected).includes('写入未获确认'))
  const next = await prepared()
  const original = next.h.ctx.fs.readText
  next.h.ctx.fs.writeText = async (...args) => {
    writeFileSync(args[0].targetKey, args[1])
    next.h.ctx.fs.readText = () => { throw new Error('read denied after saving') }
  }
  const saved = await check(next.h)
  assert.equal(saved.status, 'checked')
  assert.equal(saved.effects.projectWrite, 'recorded')
  assert.equal(saved.currentState.available, false)
  assert.equal(next.h.deps.cache.has(next.h.session), false)
  assert(rendered(next.h, 'guide_check', saved).includes('不能沿用旧版本'))
  next.h.ctx.fs.readText = original
})
