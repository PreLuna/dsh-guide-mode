import assert from 'node:assert/strict'
import { test } from 'node:test'
import { writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { diskHarness } from './runtime-harness.mjs'
import { resolveGuideConfig } from '../config.js'
import { runProgram } from '../integrations.js'
import { foldRuntime, initialRuntime } from '../runtime.js'

const passed = { exitCode: 0, stdout: { text: 'TAP version 13\nok 1 - actual test\n' }, stderr: { text: '' } }
function scripted(outcomes, cap = 600000) {
  const requests = [], calls = []
  return { requests, calls,
    resolve(request) { requests.push(request); return { ...request, timeoutMs: Math.min(cap, request.timeoutMs) } },
    async execute(spec) {
      calls.push(spec)
      const next = outcomes.shift()
      return typeof next === 'function' ? next(spec) : { result: async () => ({ ...passed, ...next }) }
    },
  }
}
async function prepared(shell, options = {}) {
  const h = diskHarness({ shell, ...options })
  await h.command('setup 检查时限回归')
  await h.command('plan W1')
  writeFileSync(join(h.cwd, 'check.test.mjs'), "import assert from 'node:assert/strict'; assert.equal(2+3,5)\n")
  assert.equal((await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', acceptanceCriteria: [
    { id: 'C1', text: '测试通过', method: 'test', check: { kind: 'node-test', path: 'check.test.mjs' } },
  ] } })).ok, true)
  await h.command('execute W1')
  return h
}
const check = h => h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'check.test.mjs' })

test('trusted timeout config is bounded; model arguments cannot extend it; other programs keep 120 seconds', async () => {
  assert.equal(resolveGuideConfig().testTimeoutMs, 300000)
  assert.equal(resolveGuideConfig({ testTimeoutMs: '60000' }).testTimeoutMs, 60000)
  for (const value of [0, -1, 59999, 1800001, Infinity, NaN, null, true, 'none']) {
    assert.throws(() => resolveGuideConfig({ testTimeoutMs: value }), /GUIDE_CONFIG/)
  }
  const shell = scripted([{}])
  const h = await prepared(shell, { config: { testTimeoutMs: 1800000 } })
  const denied = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'check.test.mjs', timeoutMs: 0 })
  assert.equal(denied.status, 'rejected'); assert.equal(shell.calls.length, 0)
  const result = await check(h)
  assert.equal(result.status, 'checked')
  assert.equal(result.requestedTimeoutMs, 1800000); assert.equal(result.timeoutMs, 600000)
  assert.equal(shell.requests[0].onExpiry, 'kill')
  assert.equal(result.cleanupConfirmed, true); assert(result.elapsedMs >= 0)
  const display = h.tools.get('guide_check').output.render({}, result)[0].text
  assert(display.includes('1800000')); assert(display.includes('600000'))
  await runProgram(h.ctx, h.exec, process.execPath, ['--version'])
  assert.equal(shell.requests.at(-1).timeoutMs, 120000)
})

test('timeout preserves output, pauses retries and survives replay without spending functional failures', async () => {
  const shell = scripted([{ exitCode: 1 }, { exitCode: 1, timedOut: true, stdout: { text: 'already ran 3 tests' } }, {}])
  const h = await prepared(shell)
  assert.equal((await check(h)).status, 'failed')
  assert.equal(h.state().failures.W1, 1)
  const result = await check(h)
  assert.equal(result.status, 'timed-out'); assert.equal(result.stdout, 'already ran 3 tests')
  assert.equal(result.receipt.ok, false); assert.equal(result.retryRequiresUser, true)
  assert.equal(h.state().failures.W1, 1); assert.equal(h.state().paused, true); assert.equal(h.state().grant, null)
  assert.equal((await h.project()).workItems[0].verification.status, 'needs-review')
  assert.equal((await h.project()).workItems[0].evidenceEpoch, 2)
  assert.equal((await check(h)).status, 'rejected'); assert.equal(shell.calls.length, 2)
  assert.equal((await h.call('write', { file_path: 'app.js' })).status, 'guarded')
  const replay = h.session.events.reduce(foldRuntime, initialRuntime(h.session.header))
  assert.equal(replay.lastCheck.outcome, 'timed-out'); assert.equal(replay.paused, true)
  await h.command('execute W1')
  assert.equal((await check(h)).status, 'checked')
  assert.equal((await h.call('guide_verify', { workItemId: 'W1' })).status, 'passed')
})

test('a later timeout invalidates old success across sessions and remains incomplete after reauthorization', async () => {
  const shell = scripted([{}, { timedOut: true, exitCode: 1 }])
  const source = await prepared(shell, { sessionId: 'timeout-source' })
  assert.equal((await check(source)).ok, true)
  assert.equal((await source.call('guide_verify', { workItemId: 'W1' })).status, 'passed')
  assert.equal((await check(source)).status, 'timed-out')
  const reader = diskHarness({ cwd: source.cwd, sessionId: 'timeout-reader', readSession: async () => ({
    session: source.session.header, events: source.session.events, inheritedEventCount: 0,
  }) })
  await reader.command('plan W1')
  const verdict = await reader.call('guide_verify', { workItemId: 'W1' })
  assert.equal(verdict.status, 'needs-evidence')
  assert.equal(verdict.criteria[0].status, 'incomplete')
  assert.equal((await reader.project()).workItems[0].verification.status, 'needs-review')
  assert.equal(source.state().failures.W1, 0)
})

test('cancellation, denial, truncation, empty output and unknown exit are not functional test failures', async () => {
  for (const [partial, expected] of [
    [{ aborted: true, exitCode: 1 }, 'cancelled'],
    [{ sandbox: { denied: true }, exitCode: 1 }, 'execution-error'],
    [{ stdout: { text: 'partial', truncated: true } }, 'incomplete'],
    [{ stdout: { text: '' } }, 'incomplete'],
    [{ exitCode: null }, 'incomplete'],
    [{ signal: 'SIGTERM', exitCode: 1 }, 'incomplete'],
  ]) {
    const h = await prepared(scripted([partial]))
    assert.equal((await check(h)).status, expected)
    assert.equal(h.state().failures.W1, 0)
    assert.equal(h.state().paused, true)
    assert.equal((await h.project()).workItems[0].verification.status, 'needs-review')
  }
})

test('failed execution is joined before return; unresolved cleanup blocks execution even after a new grant', async () => {
  for (const cleanupWorks of [true, false]) {
    let killed = false, joined = false
    const shell = scripted([() => ({ result: async () => { throw new Error('provider error') },
      kill() { killed = true; if (!cleanupWorks) throw new Error('cleanup failed') },
      done: Promise.resolve().then(() => { joined = true }),
    })])
    const h = await prepared(shell)
    const result = await check(h)
    assert.equal(result.status, 'execution-error'); assert.equal(killed, true); assert.equal(joined, true)
    assert.equal(result.cleanupConfirmed, cleanupWorks)
    assert.equal(h.state().failures.W1, 0)
    if (!cleanupWorks) {
      assert.equal((await h.command('execute W1')).kind, 'error')
      assert.equal((await h.command('plan W1')).kind, 'error')
      assert.equal(h.state().grant, null)
      assert.match((await check(h)).message, /GUIDE_CHECK_CLEANUP/)
      assert.equal((await h.call('pwsh', { command: 'echo blocked' })).status, 'guarded')
      assert.equal(shell.calls.length, 1)
    }
  }
})

test('unbounded or invalid host settings never start a process', async () => {
  for (const spec of [{ timeoutMs: 0 }, { timeoutMs: Infinity }, { timeoutMs: 999999999 }, { onExpiry: 'none' }, { onExpiry: undefined }, { onExpiry: 'unknown' }]) {
    const shell = scripted([])
    shell.resolve = request => ({ ...request, ...spec })
    const h = await prepared(shell)
    assert.equal((await check(h)).status, 'execution-error')
    assert.equal(shell.calls.length, 0); assert.equal(h.state().failures.W1, 0)
  }
})

test('user pause during a running test cannot be overwritten by its successful exit', async () => {
  let finish, entered
  const seen = new Promise(resolve => { entered = resolve })
  const shell = scripted([() => ({ result: () => new Promise(resolve => { finish = resolve; entered() }) })])
  const h = await prepared(shell)
  const pending = check(h); await seen
  await h.command('pause')
  finish(passed)
  assert.equal((await pending).status, 'cancelled')
  assert.equal(h.state().paused, true); assert.equal(h.state().grant, null); assert.equal(h.state().failures.W1, 0)
})

test('only one test can run in a session and no check is restarted while cleanup is pending', async () => {
  let finish, entered
  const seen = new Promise(resolve => { entered = resolve })
  const shell = scripted([() => ({ result: () => new Promise(resolve => { finish = resolve; entered() }) })])
  const h = await prepared(shell)
  const pending = check(h); await seen
  assert.match((await check(h)).message, /GUIDE_CHECK_RUNNING/)
  assert.equal(shell.calls.length, 1)
  finish(passed); assert.equal((await pending).status, 'checked')
})

test('changed source and failed recording cannot be reported as successful checks', async () => {
  const shell = scripted([() => ({ result: async () => { writeFileSync(join(h.cwd, 'changed.js'), 'changed'); return passed } })])
  const h = await prepared(shell)
  assert.equal((await check(h)).status, 'incomplete')
  assert.equal(h.state().failures.W1, 0); assert.equal(h.state().paused, true)
  await h.command('execute W1')
  shell.execute = async () => ({ result: async () => passed })
  const before = readFileSync(join(h.cwd, '.guide/PROJECT.md'), 'utf8')
  h.ctx.fs.writeText = () => { throw new Error('storage denied') }
  const failed = await check(h)
  assert.equal(failed.status, 'rejected'); assert.match(failed.message, /storage denied/)
  assert.equal(failed.stdout, passed.stdout.text)
  assert.equal(h.state().paused, true)
  assert.equal(readFileSync(join(h.cwd, '.guide/PROJECT.md'), 'utf8'), before)
})

test('read_image is available in discussion without granting writes or shell', async () => {
  const h = diskHarness()
  assert.equal((await h.call('read_image', { file_path: 'design.png' })).status, 'admitted')
  assert.equal((await h.call('write', { file_path: 'design.png' })).status, 'guarded')
  assert.equal((await h.call('pwsh', { command: 'echo nope' })).status, 'guarded')
  assert.equal(h.state().grant, null)
})
