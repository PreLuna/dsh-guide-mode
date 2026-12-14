/**
 * W6-STANDING end-to-end: plan/verify/execute standing delegations, the
 * no-upgrade guide_mode rule, scope vs document self-rebase, the per-turn
 * execute checkpoint in the guard, and verify's bound guide_check tests.
 *
 *   node guide-preset/test/standing.test.mjs
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'
import { taskDigest } from '../runtime.js'

const shell = {
  resolve(request) { return request },
  async execute(spec) {
    return { result: () => new Promise(resolve => {
      const environment = { ...process.env }; delete environment.NODE_TEST_CONTEXT
      const child = spawn('pwsh', ['-NoProfile', '-Command', spec.command], { cwd: spec.workdir, windowsHide: true, env: environment })
      let stdout = '', stderr = ''
      child.stdout.on('data', bytes => stdout += bytes); child.stderr.on('data', bytes => stderr += bytes)
      child.on('error', error => resolve({ exitCode: 1, stdout: { text: '' }, stderr: { text: error.message } }))
      child.on('exit', exitCode => resolve({ exitCode, stdout: { text: stdout }, stderr: { text: stderr } }))
    }) }
  },
}

function fakeBridge() {
  let pending = null
  const calls = []
  return {
    calls,
    ask(input) {
      calls.push(input)
      return new Promise((resolve) => { pending = { input, resolve } })
    },
    get pending() { return pending },
    answer(value) {
      const entry = pending
      pending = null
      entry.resolve({ questionId: 'q-1', at: Date.now(), ...value })
    },
  }
}

function nextTurn(h) {
  const seq = h.session.events.length
  h.session.events.push({ type: 'user/message', seq, data: {
    source: { kind: 'user' }, content: [{ type: 'text', text: '下一回合' }] } })
}

async function checkpoint(h, bridge, choiceId = 'continue') {
  const actions = [{ tool: 'write', path: 'app.js' }, { tool: 'write', path: 'app2.js' }, { tool: 'pwsh', command: 'echo ok' }]
  const pending = h.call('guide_ask', { kind: 'checkpoint', question: '继续吗？', actions })
  await new Promise(resolve => setTimeout(resolve, 0))
  bridge.answer({ status: 'answered', choiceId })
  return pending
}

test('standing plan can plan and self-rebase docs, but cannot verify or execute', async () => {
  const h = diskHarness()
  await h.command('setup standing plan')
  await h.command('delegate plan W1')
  assert.equal(h.state().mode, 'plan')
  const project = await h.project()
  assert.equal(h.deps.runtime.requireMode(h.exec, project, 'W1', 'plan').mode, 'plan')
  assert.throws(() => h.deps.runtime.requireMode(h.exec, project, 'W1', 'verify'), /GUIDE_AUTH_REQUIRED/)
  assert.throws(() => h.deps.runtime.requireMode(h.exec, project, 'W1', 'execute'), /GUIDE_AUTH_REQUIRED/)

  assert.equal((await h.call('write', { file_path: 'openspec/plan.md', content: 'plan' })).status, 'admitted')
  const code = await h.call('write', { file_path: 'app.js', content: 'export const x = 1\n' })
  assert.equal(code.status, 'guarded')
  assert.match(code.message, /GUIDE_PLAN_ONLY/)

  assert.equal((await h.call('guide_mode', { to: 'discuss' })).status, 'mode')
  assert.equal(h.state().mode, 'discuss')
  assert.equal((await h.call('write', { file_path: 'openspec/discuss.md' })).status, 'guarded')
  assert.equal((await h.call('guide_mode', { to: 'plan' })).status, 'mode')

  const documented = await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', why: '文档自回基' } })
  assert.equal(documented.ok, true, JSON.stringify(documented))
  assert.equal((await h.call('write', { file_path: 'openspec/rebased.md', content: 'x' })).status, 'admitted')
})

test('title and precondition changes end plan/verify standing delegations', async () => {
  const retitled = diskHarness()
  await retitled.command('setup standing title')
  await retitled.command('delegate plan W1')
  const title = await retitled.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', title: '新标题' } })
  assert.equal(title.ok, true, JSON.stringify(title))
  const write = await retitled.call('write', { file_path: 'openspec/title.md', content: 'x' })
  assert.equal(write.status, 'guarded')
  assert.match(write.message, /GUIDE_AUTH_REQUIRED/)

  const conditioned = diskHarness()
  await conditioned.command('setup standing preconditions')
  await conditioned.command('delegate verify W1')
  const precondition = await conditioned.call('guide_update', {
    action: 'revise_work_item', payload: { id: 'W1', preconditions: [{ text: '外部条件', status: 'unmet' }] },
  })
  assert.equal(precondition.ok, true, JSON.stringify(precondition))
  const verifyWrite = await conditioned.call('write', { file_path: 'openspec/precondition.md', content: 'x' })
  assert.equal(verifyWrite.status, 'guarded')
  assert.match(verifyWrite.message, /GUIDE_AUTH_REQUIRED/)
})

test('guide_mode only toggles discuss↔the original scope and never upgrades', async () => {
  const plan = diskHarness()
  await plan.command('setup no upgrade plan')
  await plan.command('delegate plan W1')
  for (const target of ['verify', 'execute']) {
    const result = await plan.call('guide_mode', { to: target })
    assert.equal(result.status, 'rejected', target)
    assert.match(result.message, /GUIDE_MODE_UPGRADE/)
  }
  assert.equal(plan.state().mode, 'plan')
  assert.equal(plan.state().delegation.scope, 'plan')

  const verify = diskHarness()
  await verify.command('setup no upgrade verify')
  await verify.command('delegate verify W1')
  const execute = await verify.call('guide_mode', { to: 'execute' })
  assert.equal(execute.status, 'rejected')
  assert.match(execute.message, /GUIDE_MODE_UPGRADE/)
  const planTarget = await verify.call('guide_mode', { to: 'plan' })
  assert.equal(planTarget.status, 'rejected')
  assert.match(planTarget.message, /GUIDE_MODE_UPGRADE/)
  assert.equal(verify.state().mode, 'verify')
  assert.equal((await verify.call('guide_mode', { to: 'discuss' })).status, 'mode')
  assert.equal((await verify.call('guide_mode', { to: 'verify' })).status, 'mode')
})

test('standing verify runs bound tests through guide_check but cannot write code or shell', async () => {
  const h = diskHarness({ shell })
  await h.command('setup standing verify')
  writeFileSync(join(h.cwd, 'app.test.mjs'), "import assert from 'node:assert/strict';assert.equal(1,1)\n")
  await h.command('delegate plan W1')
  const bound = await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', acceptanceCriteria: [
    { id: 'C1', text: '运行 app.test.mjs', method: 'test', required: true, check: { kind: 'node-test', path: 'app.test.mjs' } },
  ] } })
  assert.equal(bound.ok, true, JSON.stringify(bound))
  await h.command('delegate verify W1')
  assert.equal(h.state().mode, 'verify')
  const checked = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'app.test.mjs' })
  assert.equal(checked.ok, true, JSON.stringify(checked))
  assert.equal(checked.status, 'checked')
  assert.equal(checked.receipt.kind, 'command')

  const code = await h.call('write', { file_path: 'app.mjs', content: 'export const x = 1\n' })
  assert.equal(code.status, 'guarded')
  assert.match(code.message, /GUIDE_AUTH_REQUIRED/)
  const arbitrary = await h.call('pwsh', { command: 'echo nope' })
  assert.equal(arbitrary.status, 'guarded')
  assert.match(arbitrary.message, /GUIDE_AUTH_REQUIRED/)

  // A later brief change ends the digest binding; guide_check must not run
  // under a stale verify delegation either.
  const other = diskHarness({ cwd: h.cwd, sessionId: 'standing-verify-other' })
  await other.command('plan W1')
  await other.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', why: '别的会话改动' } })
  const staleCheck = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'app.test.mjs' })
  assert.equal(staleCheck.ok, false)
  assert.match(staleCheck.message, /GUIDE_AUTH_REQUIRED/)
})

test("another session's write ends standing plan/verify/execute delegations", async () => {
  for (const scope of ['plan', 'verify', 'execute']) {
    const a = diskHarness({ sessionId: `standing-${scope}-a` })
    await a.command('setup 跨会话 standing')
    await a.command(`delegate ${scope} W1`)
    const b = diskHarness({ cwd: a.cwd, sessionId: `standing-${scope}-b` })
    await b.command('plan W1')
    const edit = await b.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', why: '别的会话写入' } })
    assert.equal(edit.ok, true, JSON.stringify(edit))
    const write = await a.call('write', { file_path: 'openspec/cross.md', content: 'x' })
    assert.equal(write.status, 'guarded', scope)
    assert.match(write.message, /GUIDE_AUTH_REQUIRED/)
    const mode = await a.call('guide_mode', { to: 'discuss' })
    assert.equal(mode.status, 'rejected', scope)
    assert.match(mode.message, /GUIDE_DELEGATION_EXPIRED/)
  }
})

test('standing execute requires a per-turn continue checkpoint before writes and shell', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ shell, questions: bridge })
  await h.command('setup standing execute')
  writeFileSync(join(h.cwd, 'ok.test.mjs'), "import assert from 'node:assert/strict';assert.equal(1,1)\n")
  await h.command('delegate plan W1')
  const bound = await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', acceptanceCriteria: [
    { id: 'C1', text: '运行 ok.test.mjs', method: 'test', required: true, check: { kind: 'node-test', path: 'ok.test.mjs' } },
  ] } })
  assert.equal(bound.ok, true, JSON.stringify(bound))
  await h.command('delegate execute W1')
  assert.equal(h.state().mode, 'execute')
  assert.equal(h.state().delegation.scope, 'execute')
  assert.equal(h.state().checkpoint, null)

  const blockedWrite = await h.call('write', { file_path: 'app.js', content: 'export const x = 1\n' })
  assert.equal(blockedWrite.status, 'guarded')
  assert.match(blockedWrite.message, /GUIDE_CHECKPOINT_REQUIRED/)
  const blockedShell = await h.call('pwsh', { command: 'echo nope' })
  assert.equal(blockedShell.status, 'guarded')
  assert.match(blockedShell.message, /GUIDE_CHECKPOINT_REQUIRED/)

  // guide_check tests are deliberately exempt from the checkpoint rule.
  const checked = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'ok.test.mjs' })
  assert.equal(checked.ok, true, JSON.stringify(checked))

  const continued = await checkpoint(h, bridge)
  assert.equal(continued.status, 'answered')
  assert.equal(h.state().mode, 'execute')
  assert.ok(h.state().delegation, 'continue keeps the delegation')
  assert.equal(h.state().checkpoint.workItemId, 'W1')
  assert.equal(h.state().checkpoint.turnSeq, h.state().turnSeq)
  assert.equal(h.state().checkpoint.digest, taskDigest(await h.project(), 'W1'))

  assert.equal((await h.call('write', { file_path: 'app.js', content: 'export const x = 1\n' })).status, 'admitted')
  assert.equal((await h.call('pwsh', { command: 'echo ok' })).status, 'admitted')

  // The same checkpoint is not valid on the next user turn.
  nextTurn(h)
  const nextTurnWrite = await h.call('write', { file_path: 'app2.js', content: 'export const y = 2\n' })
  assert.equal(nextTurnWrite.status, 'guarded')
  assert.match(nextTurnWrite.message, /GUIDE_CHECKPOINT_REQUIRED/)
  assert.equal((await h.call('pwsh', { command: 'echo again' })).status, 'guarded')

  const renewed = await checkpoint(h, bridge)
  assert.equal(renewed.status, 'answered')
  assert.equal((await h.call('write', { file_path: 'app2.js', content: 'export const y = 2\n' })).status, 'admitted')

  // Any guide_mode switch clears the per-turn checkpoint.
  assert.equal((await h.call('guide_mode', { to: 'discuss' })).status, 'mode')
  assert.equal(h.state().checkpoint, null)
  assert.equal((await h.call('guide_mode', { to: 'execute' })).status, 'mode')
  const afterSwitch = await h.call('write', { file_path: 'app3.js', content: 'export const z = 3\n' })
  assert.equal(afterSwitch.status, 'guarded')
  assert.match(afterSwitch.message, /GUIDE_CHECKPOINT_REQUIRED/)

  // A brief change invalidates the checkpoint and the execute delegation.
  const other = diskHarness({ cwd: h.cwd, sessionId: 'standing-execute-other' })
  await other.command('plan W1')
  await other.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', why: '别的会话改动' } })
  const stale = await h.call('write', { file_path: 'app4.js', content: 'export const w = 4\n' })
  assert.equal(stale.status, 'guarded')
  assert.match(stale.message, /GUIDE_AUTH_REQUIRED/)
})

test('a stop checkpoint revokes execute and clears the checkpoint', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  await h.command('setup standing stop')
  await h.command('delegate execute W1')
  await checkpoint(h, bridge)
  assert.ok(h.state().checkpoint)
  const stopped = await checkpoint(h, bridge, 'stop')
  assert.equal(stopped.revoked, true)
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)
  assert.equal(h.state().paused, true)
  assert.equal(h.state().checkpoint, null)
  assert.match(h.state().reason, /检查点/)
  const write = await h.call('write', { file_path: 'app.js', content: 'x' })
  assert.equal(write.status, 'guarded')
})
