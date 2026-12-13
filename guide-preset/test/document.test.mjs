/**
 * W5/W6 follow-up: document_work_item writes the whole metadata batch once.
 *
 *   node guide-preset/test/document.test.mjs
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'

const ACCEPTANCE = [
  { id: 'C1', text: '真实提问卡可用', method: 'review', required: true },
  { id: 'C2', text: '真实提案卡可用', method: 'review', required: true },
]

test('one document_work_item call writes why, completion criteria and all criteria', async () => {
  const h = diskHarness()
  await h.command('setup 批量建档测试')
  await h.command('plan W1')
  const result = await h.call('guide_update', {
    action: 'document_work_item',
    payload: {
      id: 'W1',
      why: '一次写全，避免多次标准变更各自失效一次授权。',
      completionCriteria: '元数据批量写通过，且只产生一个版本变化。',
      acceptanceCriteria: ACCEPTANCE,
    },
  })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.status, 'documented')
  const item = (await h.project()).workItems.find(entry => entry.id === 'W1')
  assert.equal(item.why, '一次写全，避免多次标准变更各自失效一次授权。')
  assert.equal(item.completionCriteria, '元数据批量写通过，且只产生一个版本变化。')
  assert.deepEqual(item.acceptanceCriteria.map(criterion => criterion.id), ['C1', 'C2'])
  assert.equal(item.scopeRevision, 1, 'one batch changes the scope revision once')
})

test('the plan grant expires after the batch, so a second document call must be re-authorized', async () => {
  const h = diskHarness()
  await h.command('setup 批量建档测试')
  await h.command('plan W1')
  const first = await h.call('guide_update', {
    action: 'document_work_item',
    payload: { id: 'W1', why: 'x', completionCriteria: 'y', acceptanceCriteria: ACCEPTANCE },
  })
  assert.equal(first.ok, true)
  const second = await h.call('guide_update', {
    action: 'document_work_item',
    payload: { id: 'W1', why: 'x2', completionCriteria: 'y2', acceptanceCriteria: ACCEPTANCE },
  })
  assert.equal(second.ok, false)
  assert.match(second.message, /GUIDE_AUTH_REQUIRED/)
})

test('incomplete batch and another item are refused before any write', async () => {
  const h = diskHarness()
  await h.command('setup 批量建档测试')
  await h.command('plan W1')
  const before = (await h.project()).version
  const incomplete = await h.call('guide_update', {
    action: 'document_work_item',
    payload: { id: 'W1', why: 'x', completionCriteria: '', acceptanceCriteria: ACCEPTANCE },
  })
  assert.equal(incomplete.ok, false)
  assert.match(incomplete.message, /GUIDE_DOCUMENT_INCOMPLETE/)
  assert.equal((await h.project()).version, before)

  await h.command('add W2 第二个工作项')
  await h.command('plan W1')
  const wrongItem = await h.call('guide_update', {
    action: 'document_work_item',
    payload: { id: 'W2', why: 'x', completionCriteria: 'y', acceptanceCriteria: ACCEPTANCE },
  })
  assert.equal(wrongItem.ok, false)
  assert.match(wrongItem.message, /GUIDE_TASK_SCOPE/)
})
