/**
 * W5-PROPOSE: a recommendation is runtime data, never a grant.
 *
 *   node guide-preset/test/propose.test.mjs
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'

test('a proposal records an actionable recommendation without granting', async () => {
  const h = diskHarness()
  await h.command('setup 提案测试')
  const result = await h.call('guide_propose', {
    action: 'execute', workItemId: 'W1', reason: '标准已写清，剩下是改代码', task: '先跑检查',
  })
  assert.equal(result.status, 'proposed')
  assert.equal(result.proposal.workItemId, 'W1')
  assert.equal(result.proposal.action, 'execute')
  assert.match(result.proposal.digest, /^sha256:/)
  assert.equal(h.state().proposal.workItemId, 'W1')
  assert.equal(h.state().grant, null, 'a proposal must not create a grant')
  assert.equal(h.state().mode, 'discuss')
})

test('replacing a proposal keeps one current card', async () => {
  const h = diskHarness()
  await h.command('setup 提案测试')
  await h.call('guide_propose', { action: 'plan', workItemId: 'W1', reason: '先规划' })
  await h.call('guide_propose', { action: 'execute', workItemId: 'W1', reason: '再执行' })
  assert.equal(h.state().proposal.action, 'execute')
})

test('missing, blocked and out-of-scope items are refused', async () => {
  const h = diskHarness()
  await h.command('setup 提案测试')
  const missing = await h.call('guide_propose', { action: 'execute', workItemId: 'W9', reason: 'x' })
  assert.equal(missing.status, 'rejected')
  assert.match(missing.message, /GUIDE_PROPOSE_UNKNOWN_ITEM/)

  await h.command('plan W1')
  const updated = await h.call('guide_update', {
    action: 'set_status', payload: { id: 'W1', status: 'blocked', note: '等待外部依赖' },
  })
  assert.equal(updated.ok, true, JSON.stringify(updated))
  const blocked = await h.call('guide_propose', { action: 'execute', workItemId: 'W1', reason: 'x' })
  assert.equal(blocked.status, 'rejected')
  assert.match(blocked.message, /GUIDE_PROPOSE_BLOCKED/)
  assert.equal(h.state().grant.workItemId, 'W1', 'a rejected proposal must not touch the existing grant')
})

test('discuss is proposable even for a blocked item', async () => {
  const h = diskHarness()
  await h.command('setup 提案测试')
  await h.command('plan W1')
  const updated = await h.call('guide_update', { action: 'set_status', payload: { id: 'W1', status: 'blocked', note: '等待外部依赖' } })
  assert.equal(updated.ok, true)
  const result = await h.call('guide_propose', { action: 'discuss', workItemId: 'W1', reason: '先解释阻塞' })
  assert.equal(result.status, 'proposed')
})
