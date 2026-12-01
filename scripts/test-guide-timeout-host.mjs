/** Local-only native executor/subprocess integration. Never loads or modifies a live profile. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { diskHarness } from '../guide-preset/test/runtime-harness.mjs'
const output = resolve(process.argv[2])
mkdirSync(output, { recursive: true })
const host = join(dirname(process.execPath), 'resources/app.asar/dsh')
const load = name => import(pathToFileURL(join(host, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href)
const { Context } = await load('cordis')
const { LocalSubprocessRuntime } = await load('dsh-subprocess-local')
const { LocalBashExecutor } = await load('dsh-bash-local')
const root = new Context()
try {
  await root.plugin(LocalSubprocessRuntime)
  class NativeTestShell extends LocalBashExecutor {
    constructor(ctx) {
      super(ctx, Object.fromEntries(Object.entries({ timeoutMs: 3000, maxTimeoutMs: 3000,
        maxOutputBytes: 65536, maxSpillBytes: 1048576, graceMs: 100, cwd: output }).map(([key, value]) => [key, { get: () => value }])))
    }
    execute(spec) { return this.executeArgv(spec, ['pwsh', '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', spec.command]) }
  }
  await root.plugin(NativeTestShell)
  const h = diskHarness({ shell: root.shell })
  await h.command('setup 真实宿主进程终止')
  writeFileSync(join(h.cwd, 'pass.test.mjs'), "import assert from 'node:assert/strict';assert.equal(2+3,5)\n")
  writeFileSync(join(h.cwd, 'fail.test.mjs'), "import assert from 'node:assert/strict';assert.equal(2+3,6)\n")
  const waiting = "import {spawn} from 'node:child_process';import{writeFileSync}from'node:fs';const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});writeFileSync('.guide/PIDS',JSON.stringify({parent:process.pid,child:child.pid}));console.log('child ready');setInterval(()=>{},1000);\n"
  writeFileSync(join(h.cwd, 'wait.test.mjs'), waiting)
  await h.command('plan W1')
  assert.equal((await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', acceptanceCriteria:
    ['pass', 'fail', 'wait'].map((name, index) => ({ id: `C${index + 1}`, text: name, method: 'test', required: index === 0,
      check: { kind: 'node-test', path: `${name}.test.mjs` } })) } })).ok, true)
  await h.command('execute W1')
  const check = path => h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path })
  const pass = await check('pass.test.mjs')
  assert.equal(pass.status, 'checked', JSON.stringify(pass))
  assert.equal(pass.requestedTimeoutMs, 300000); assert.equal(pass.timeoutMs, 3000)
  const fail = await check('fail.test.mjs')
  assert.equal(fail.status, 'failed', JSON.stringify(fail)); assert.equal(h.state().failures.W1, 1)
  const timeout = await check('wait.test.mjs')
  assert.equal(timeout.status, 'timed-out', JSON.stringify(timeout))
  assert(timeout.stdout.includes('child ready'))
  assert.equal(timeout.cleanupConfirmed, true)
  assert.equal(h.state().paused, true); assert.equal(h.state().failures.W1, 1)
  const timeoutPids = JSON.parse(readFileSync(join(h.cwd, '.guide/PIDS')))
  const alive = pid => { try { process.kill(pid, 0); return true } catch (error) { if (error.code === 'ESRCH') return false; throw error } }
  for (const pid of Object.values(timeoutPids)) assert.equal(alive(pid), false, `timed-out process still alive: ${pid}`)
  assert.equal((await check('pass.test.mjs')).status, 'rejected')
  await h.command('execute W1')
  const controller = new AbortController()
  h.exec.signal = controller.signal
  const pending = check('wait.test.mjs')
  const started = Date.now()
  let cancelledPids
  while (Date.now() - started < 2500) {
    if (existsSync(join(h.cwd, '.guide/PIDS'))) {
      const candidate = JSON.parse(readFileSync(join(h.cwd, '.guide/PIDS')))
      if (candidate.parent !== timeoutPids.parent) { cancelledPids = candidate; break }
    }
    await new Promise(resolve => setTimeout(resolve, 30))
  }
  assert(cancelledPids, 'cancellation fixture did not start')
  controller.abort('user cancelled')
  const cancelled = await pending
  assert.equal(cancelled.status, 'cancelled', JSON.stringify(cancelled))
  for (const pid of Object.values(cancelledPids)) assert.equal(alive(pid), false, `cancelled process still alive: ${pid}`)
  assert.equal(h.state().failures.W1, 0)
  assert.equal((await h.project()).workItems[0].verification.status, 'needs-review')
  writeFileSync(join(output, 'result.json'), JSON.stringify({ status: 'passed', nativeExecutor: true,
    nativeSubprocess: true, requestedTimeoutMs: pass.requestedTimeoutMs, effectiveTimeoutMs: pass.timeoutMs,
    passedAndFailedTests: true, timeoutAndCancelClassified: true, parentAndChildStopped: true,
    outputPreserved: true, retryPaused: true, functionalFailureBudgetPreserved: true,
    timeoutPids, cancelledPids, liveProfileModified: false, modelCalls: 0 }, null, 2))
} catch (error) {
  writeFileSync(join(output, 'result.json'), JSON.stringify({ status: 'failed', error: String(error.stack ?? error) }, null, 2))
  throw error
} finally { await root.fiber.dispose() }
