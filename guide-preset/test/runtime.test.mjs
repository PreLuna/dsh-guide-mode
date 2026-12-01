import assert from 'node:assert/strict'
import { writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'
import { foldRuntime, initialRuntime } from '../runtime.js'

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

async function bindTests(h, paths) {
  await h.command('plan W1')
  const result = await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', acceptanceCriteria: paths.map((path, index) => ({ id: `C${index + 1}`, text: `运行 ${path}`, method: 'test', required: index === 0, check: { kind: 'node-test', path } })) } })
  assert.equal(result.ok, true, JSON.stringify(result))
  await h.command('execute W1')
}

test('discussion creates no project files and rejects writes, shell, delegation and fake grants', async () => {
  const h = diskHarness()
  assert.equal((await h.call('guide_brief', { action: 'init' })).status, 'error')
  assert.equal(existsSync(join(h.cwd, '.guide')), false)
  for (const name of ['write', 'pwsh', 'subagent', 'workflow', 'bmad_update']) assert.equal((await h.call(name, { file_path: 'oops.js' })).status, 'guarded')
  await h.command('setup 测试项目')
  const grant = await h.call('guide_update', { action: 'set_authorization', payload: { id: 'W1', granted: true, scope: 'execute', grantedBy: 'user' } })
  assert.equal(grant.ok, false)
  assert.equal(h.state().grant, null)
})

test('human plan grant admits planning paths and survives replay without leaking to a fork', async () => {
  const h = diskHarness()
  await h.command('setup 测试目标'); assert.equal((await h.command('plan W1')).kind, 'success')
  assert.equal((await h.call('write', { file_path: 'openspec/proposal.md' })).status, 'admitted')
  assert.equal((await h.call('write', { file_path: 'app.js' })).status, 'guarded')
  assert.equal((await h.call('pwsh', { command: 'Write-Output nope' })).status, 'guarded')
  const recovered = h.session.events.reduce(foldRuntime, initialRuntime(h.session.header))
  assert.equal(recovered.mode, 'plan')
  const fork = h.session.events.reduce(foldRuntime, initialRuntime({ id: 'fork' }, h.session.events.length))
  assert.equal(fork.mode, 'discuss'); assert.equal(fork.grant, null)
})

test('mode commands submit their complete trailing task to this session only after granting', async () => {
  const h = diskHarness(); await h.command('setup 命令后续任务')
  const plan = await h.command('plan W1 为求和函数建立 OpenSpec 规划\n保留原始测试标准。')
  assert.equal(plan.kind, 'success')
  assert.equal(h.followups.length, 1)
  assert.deepEqual(h.followups[0], { mode: 'plan', message: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '为求和函数建立 OpenSpec 规划\n保留原始测试标准。' }] } })
  await h.command('execute W1 实现 sum.mjs，通过 guide_check 运行 sum.test.mjs，用真实回执验收。')
  assert.equal(h.followups.length, 2); assert.equal(h.followups[1].mode, 'execute')
  await h.command('pause')
  assert.equal(h.followups.length, 2); assert.equal(h.state().paused, true)
  assert.equal((await h.command('pause 丢弃这段话')).kind, 'error')
  assert.equal((await h.command('accept W1 丢弃这段话')).kind, 'error')
  h.exec.agent.followup = undefined
  assert.equal((await h.command('execute W1 不支持时不授权')).kind, 'error')
  assert.equal(h.state().paused, true)
})

test('criteria revision invalidates an existing grant; model flags cannot start a user skill', async () => {
  const h = diskHarness(); await h.command('setup 测试目标'); await h.command('plan W1')
  assert.equal((await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', completionCriteria: '测试通过' } })).ok, true)
  assert.equal((await h.call('write', { file_path: 'openspec/a.md' })).status, 'guarded')
  assert.equal((await h.call('skill', { name: 'bmad-build-auto' })).status, 'guarded')
  assert.equal((await h.call('skill', { name: 'to-spec', userStarted: true })).status, 'guarded')
})

test('a file receipt cannot verify functionality and forged refs are refused', async () => {
  const h = diskHarness(); await h.command('setup 测试目标'); await h.command('execute W1')
  writeFileSync(join(h.cwd, 'app.js'), 'export const value=1\n')
  const checked = await h.call('guide_check', { kind: 'file', workItemId: 'W1', path: 'app.js' })
  assert.equal(checked.ok, true)
  const verified = await h.call('guide_verify', { workItemId: 'W1', receiptIds: [checked.receipt.id] })
  assert.equal(verified.ok, false); assert.match(verified.message, /EVIDENCE_REQUIRED/)
  assert.equal((await h.call('guide_verify', { workItemId: 'W1', receiptIds: ['fake'] })).ok, false)
  assert.equal((await h.call('guide_update', { action: 'verify', payload: { id: 'W1', result: 'passed', evidenceRefs: ['fake'] } })).ok, false)
})

test('actual passing test verifies; an edit after the check invalidates its receipt', async () => {
  const h = diskHarness({ shell }); await h.command('setup 运行实际测试'); await h.command('execute W1')
  writeFileSync(join(h.cwd, 'app.mjs'), 'export const value=1\n')
  writeFileSync(join(h.cwd, 'app.test.mjs'), "import assert from 'node:assert/strict';import{value}from'./app.mjs';assert.equal(value,1)\n")
  await bindTests(h, ['app.test.mjs'])
  const checked = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'app.test.mjs' })
  assert.equal(checked.ok, true, JSON.stringify(checked))
  assert.match(checked.stdout, /pass 1/)
  assert.equal((await h.call('guide_verify', { workItemId: 'W1', receiptIds: [checked.receipt.id] })).status, 'passed')
  writeFileSync(join(h.cwd, 'app.mjs'), 'export const value=2\n')
  const stale = await h.call('guide_verify', { workItemId: 'W1', receiptIds: [checked.receipt.id] })
  assert.equal(stale.ok, false); assert.match(stale.message, /STALE/)
})

test('three real test failures stop further execution; only a human command resumes it', async () => {
  const h = diskHarness({ shell }); await h.command('setup 失败预算'); await h.command('execute W1')
  writeFileSync(join(h.cwd, 'bad.test.mjs'), "throw new Error('intentional test failure')\n")
  await bindTests(h, ['bad.test.mjs'])
  for (let index = 0; index < 3; index++) assert.equal((await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'bad.test.mjs' })).status, 'failed')
  assert.equal(h.state().failures.W1, 3)
  const stopped = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'bad.test.mjs' })
  assert.match(stopped.message, /RETRY_LIMIT/)
  assert.equal((await h.call('pwsh', { command: 'echo again' })).status, 'guarded')
  const recovered = h.session.events.reduce(foldRuntime, initialRuntime(h.session.header))
  assert.equal(recovered.failures.W1, 3)
  await h.command('execute W1'); assert.equal(h.state().failures.W1, 0)
})

test('human acceptance is a real receipt and pause revokes execution', async () => {
  const h = diskHarness(); await h.command('setup 用户验收'); await h.command('plan W1')
  await h.command('accept W1')
  const receipt = h.state().receipts.find(entry => entry.kind === 'confirmation')
  assert.equal((await h.call('guide_verify', { workItemId: 'W1', receiptIds: [receipt.id] })).status, 'passed')
  await h.command('pause')
  assert.equal((await h.call('write', { file_path: 'openspec/x.md' })).status, 'guarded')
})

test('archive refuses paper completion and a changed specification', async () => {
  const h = diskHarness(); await h.command('setup 归档门禁'); await h.command('plan W1')
  const change = 'sum-function'
  const dir = join(h.cwd, 'openspec/changes', change); mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'tasks.md'), '- [x] Paper completion\n')
  await h.deps.store.update(h.exec, { action: 'bind_change', payload: { id: 'W1', change } })
  const request = { action: 'archive', change, workItemId: 'W1' }
  assert.match((await h.call('guide_openspec', request)).message, /ARCHIVE_UNVERIFIED/)
  await h.command('accept W1')
  const receipt = h.state().receipts.findLast(entry => entry.kind === 'confirmation')
  assert.equal((await h.call('guide_verify', { workItemId: 'W1', change, receiptIds: [receipt.id] })).status, 'passed')
  writeFileSync(join(dir, 'tasks.md'), '- [x] Changed specification after acceptance\n')
  assert.match((await h.call('guide_openspec', request)).message, /ARCHIVE_UNVERIFIED/)
})

test('a later failed check invalidates old successful evidence and archive authority', async () => {
  const h = diskHarness({ shell }); await h.command('setup 失败覆盖旧依据'); await h.command('execute W1')
  mkdirSync(join(h.cwd, 'openspec/changes/probe'), { recursive: true })
  writeFileSync(join(h.cwd, 'openspec/changes/probe/tasks.md'), '- [x] Done\n')
  writeFileSync(join(h.cwd, 'pass.test.mjs'), "import assert from 'node:assert/strict';assert.equal(1,1)\n")
  writeFileSync(join(h.cwd, 'fail.test.mjs'), "throw new Error('deliberate failure')\n")
  await bindTests(h, ['pass.test.mjs', 'fail.test.mjs'])
  await h.deps.store.update(h.exec, { action: 'bind_change', payload: { id: 'W1', change: 'probe' } })
  const passed = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'pass.test.mjs' })
  assert.equal(passed.ok, true)
  const verify = { workItemId: 'W1', change: 'probe', receiptIds: [passed.receipt.id] }
  assert.equal((await h.call('guide_verify', verify)).status, 'passed')
  assert.equal((await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'fail.test.mjs' })).status, 'failed')
  assert.equal((await h.call('guide_verify', verify)).ok, false)
  assert.match((await h.call('guide_openspec', { action: 'archive', change: 'probe', workItemId: 'W1' })).message, /ARCHIVE_UNVERIFIED/)
})
