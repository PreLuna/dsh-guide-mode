/**
 * W5-ASK: the question bridge tool. The transport is faked here; the panel
 * service has its own test.
 *
 *   node guide-preset/test/ask.test.mjs
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'
import { taskDigest } from '../runtime.js'

function nextTurn(h) {
  const seq = h.session.events.length
  h.session.events.push({ type: 'user/message', seq, data: {
    source: { kind: 'user' }, content: [{ type: 'text', text: '下一回合' }] } })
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
    cancel() {
      const entry = pending
      pending = null
      entry?.resolve({ questionId: 'q-1', at: Date.now(), status: 'aborted' })
    },
  }
}

const OPTIONS = [
  { id: 'A', label: '先补标准' },
  { id: 'B', label: '先改代码' },
]

test('guide_ask is unavailable without the panel bridge and never throws', async () => {
  const h = diskHarness()
  await h.command('setup 提问桥测试')
  const result = await h.call('guide_ask', { question: '先做哪个？', options: OPTIONS })
  assert.equal(result.ok, false)
  assert.equal(result.status, 'unavailable')
  assert.match(result.message, /普通聊天提问/)
  assert.equal(h.state().grant, null)
})

test('a decision answer returns in the same call and is data, not a grant', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  await h.command('setup 提问桥测试')
  const pending = h.call('guide_ask', { question: '先做哪个？', options: OPTIONS, allowCustom: false })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(bridge.calls.length, 1)
  assert.equal(bridge.calls[0].question, '先做哪个？')
  assert.equal(bridge.calls[0].allowCustom, false)
  assert.ok(bridge.calls[0].timeoutMs >= 30000)
  assert.equal(bridge.calls[0].childId, h.session.header.id)
  bridge.answer({ status: 'answered', choiceId: 'A' })
  const result = await pending
  assert.equal(result.status, 'answered')
  assert.equal(result.choiceId, 'A')
  assert.equal(result.choiceLabel, '先补标准')
  assert.equal(h.state().grant, null, 'an answer must not create a grant')
  assert.equal(h.state().lastAsk.choiceId, 'A')
})

test('a custom answer is returned as text', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  await h.command('setup 提问桥测试')
  const pending = h.call('guide_ask', { question: '先做哪个？', options: OPTIONS })
  await new Promise(resolve => setTimeout(resolve, 0))
  bridge.answer({ status: 'answered', customText: '先别动，我要看文档' })
  const result = await pending
  assert.equal(result.status, 'answered')
  assert.equal(result.choiceId, null)
  assert.equal(result.customText, '先别动，我要看文档')
  assert.equal(h.state().grant, null)
})

test('timeout is a coded failure and changes nothing', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  await h.command('setup 提问桥测试')
  const pending = h.call('guide_ask', { question: '先做哪个？', options: OPTIONS })
  await new Promise(resolve => setTimeout(resolve, 0))
  bridge.answer({ status: 'timeout' })
  const result = await pending
  assert.equal(result.status, 'timeout')
  assert.equal(result.ok, false)
  assert.equal(h.state().grant, null)
})

test('a checkpoint requires a live execute grant', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  await h.command('setup 检查点测试')
  const result = await h.call('guide_ask', { kind: 'checkpoint', question: '继续吗？' })
  assert.equal(result.status, 'rejected')
  assert.match(result.message, /GUIDE_CHECKPOINT_REQUIRES_EXECUTE/)
  assert.equal(bridge.calls.length, 0)
})

test('checkpoint continue keeps the grant, stop revokes it immediately', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  await h.command('setup 检查点测试')
  await h.command('execute W1 开始')
  assert.equal(h.state().mode, 'execute')
  assert.equal(h.state().grant.workItemId, 'W1')

  const first = h.call('guide_ask', { kind: 'checkpoint', question: '继续吗？' })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(bridge.calls[0].options.map(option => option.id), ['continue', 'discuss'])
  bridge.answer({ status: 'answered', choiceId: 'continue' })
  const continued = await first
  assert.equal(continued.status, 'answered')
  assert.equal(h.state().mode, 'execute', 'continue keeps the current authorization')
  assert.equal(h.state().grant.workItemId, 'W1')
  assert.equal(h.state().checkpoint.workItemId, 'W1')
  assert.equal(h.state().checkpoint.turnSeq, h.state().turnSeq)
  assert.equal(h.state().checkpoint.digest, taskDigest(await h.project(), 'W1'))

  const second = h.call('guide_ask', { kind: 'checkpoint', question: '还继续吗？' })
  await new Promise(resolve => setTimeout(resolve, 0))
  bridge.answer({ status: 'answered', choiceId: 'stop' })
  const stopped = await second
  assert.equal(stopped.status, 'answered')
  assert.equal(stopped.revoked, true)
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)
  assert.equal(h.state().paused, true)
  assert.equal(h.state().checkpoint, null, 'revocation clears the per-turn checkpoint')
  assert.match(h.state().reason, /检查点/)
})

test('standing execute needs a continue checkpoint for each turn of side effects', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  await h.command('setup 常驻执行检查点')
  await h.command('delegate execute W1')
  assert.equal(h.state().mode, 'execute')
  assert.equal(h.state().grant, null)
  assert.equal(h.state().delegation.scope, 'execute')

  const blocked = await h.call('write', { file_path: 'app.js', content: 'export const x = 1\n' })
  assert.equal(blocked.status, 'guarded')
  assert.match(blocked.message, /GUIDE_CHECKPOINT_REQUIRED/)
  const shell = await h.call('pwsh', { command: 'echo nope' })
  assert.equal(shell.status, 'guarded')
  assert.match(shell.message, /GUIDE_CHECKPOINT_REQUIRED/)

  const actions = [{ tool: 'write', path: 'app.js' }]
  const pending = h.call('guide_ask', { kind: 'checkpoint', question: '继续吗？', actions })
  await new Promise(resolve => setTimeout(resolve, 0))
  bridge.answer({ status: 'answered', choiceId: 'continue' })
  const continued = await pending
  assert.equal(continued.status, 'answered')
  assert.equal(continued.checkpoint.workItemId, 'W1')
  assert.equal(continued.checkpoint.turnSeq, h.state().turnSeq)
  assert.equal(h.state().checkpoint.digest, taskDigest(await h.project(), 'W1'))
  assert.equal(h.state().mode, 'execute')
  assert.equal(h.state().delegation.scope, 'execute', 'continue keeps the standing delegation')
  assert.equal((await h.call('write', { file_path: 'app.js', content: 'export const x = 1\n' })).status, 'admitted')

  nextTurn(h)
  const next = await h.call('write', { file_path: 'app2.js', content: 'export const y = 2\n' })
  assert.equal(next.status, 'guarded')
  assert.match(next.message, /GUIDE_CHECKPOINT_REQUIRED/)
  assert.equal((await h.call('pwsh', { command: 'echo again' })).status, 'guarded')

  const again = h.call('guide_ask', { kind: 'checkpoint', question: '还继续吗？', actions })
  await new Promise(resolve => setTimeout(resolve, 0))
  bridge.answer({ status: 'answered', choiceId: 'stop' })
  const stopped = await again
  assert.equal(stopped.revoked, true)
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().paused, true)
  assert.equal(h.state().checkpoint, null)
})

test('an unanswered checkpoint pauses and drops the grant (fail-closed)', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  await h.command('setup 检查点测试')
  await h.command('execute W1 开始')
  const pending = h.call('guide_ask', { kind: 'checkpoint', question: '继续吗？' })
  await new Promise(resolve => setTimeout(resolve, 0))
  bridge.answer({ status: 'timeout' })
  const result = await pending
  assert.equal(result.status, 'timeout')
  assert.equal(result.revoked, true, 'a timeout must revoke the live execute grant')
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)
  assert.equal(h.state().paused, true)
  assert.match(h.state().reason, /未回答/)
})

test('a decision skip is a completed empty answer and changes no authority', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  const pending = h.call('guide_ask', { question: '要跳过吗？' })
  await new Promise(resolve => setTimeout(resolve, 0))
  bridge.answer({ status: 'skipped' })
  const result = await pending
  assert.equal(result.status, 'skipped')
  assert.equal(result.revoked, false)
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)
})

test('checkpoint pause revokes the grant and asks the guide to explain', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  await h.command('setup 检查点测试')
  await h.command('execute W1 开始')
  const pending = h.call('guide_ask', { kind: 'checkpoint', question: '继续吗？' })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(bridge.calls[0].options.map(option => option.id), ['continue', 'discuss'])
  bridge.answer({ status: 'paused' })
  const result = await pending
  assert.equal(result.status, 'paused')
  assert.equal(result.revoked, true)
  assert.match(result.message, /GUIDE_ASK_PAUSED/)
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)
  assert.equal(h.state().paused, true)
  assert.match(h.state().reason, /暂停并说明/)
})

test('a failed revocation write is reported, not swallowed', async () => {
  const bridge = fakeBridge()
  const h = diskHarness({ questions: bridge })
  await h.command('setup 检查点测试')
  await h.command('execute W1 开始')
  const original = h.deps.runtime.record
  h.deps.runtime.record = async () => { throw new Error('append-boom') }
  try {
    const pending = h.call('guide_ask', { kind: 'checkpoint', question: '继续吗？' })
    await new Promise(resolve => setTimeout(resolve, 0))
    bridge.answer({ status: 'answered', choiceId: 'stop' })
    const result = await pending
    assert.equal(result.ok, false)
    assert.equal(result.status, 'revocation-failed')
    assert.match(result.message, /GUIDE_REVOKE_FAILED/)
    assert.match(result.message, /guide_control\(pause\)/)
    assert.equal(h.state().grant.workItemId, 'W1', 'the test confirms the write failed, so the grant is still live')
  } finally {
    h.deps.runtime.record = original
  }
})
