import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'

const item = {
  title: '面板新增工作项',
  why: '验证两阶段写入',
  completionCriteria: '用户可以确认',
  acceptanceCriteria: [{ id: 'C1', text: '人工确认', method: 'user' }],
}

test('item propose is read-only and apply writes only on the user command', async () => {
  const h = diskHarness()
  await h.command('setup 两阶段工作项')
  const before = await h.project()
  const proposed = await h.command(`item propose ${JSON.stringify({ op: 'add', item })}`)
  assert.equal(proposed.kind, 'success')
  assert.match(proposed.data.proposalId, /^[0-9a-f-]{36}$/)
  assert.equal((await h.project()).version, before.version, 'propose must not write the brief')
  assert.equal((await h.project()).workItems.length, before.workItems.length)

  const applied = await h.command(`item apply ${JSON.stringify({ op: 'add', item, expectedVersion: before.version })}`)
  assert.equal(applied.kind, 'success')
  const after = await h.project()
  assert.equal(after.version, before.version + 1)
  assert.equal(after.workItems.at(-1).title, item.title)
  assert.deepEqual(after.workItems.at(-1).acceptanceCriteria, item.acceptanceCriteria)
  assert.equal(h.state().grant, null, 'a user business edit must not create authority')
})

test('item apply can consume the proposal id without restating the payload', async () => {
  const h = diskHarness()
  await h.command('setup 两阶段 proposal')
  const proposed = await h.command(`item propose ${JSON.stringify({ op: 'add', item })}`)
  assert.equal(proposed.kind, 'success')
  const applied = await h.command(`item apply ${JSON.stringify({ proposalId: proposed.data.proposalId })}`)
  assert.equal(applied.kind, 'success')
  assert.equal((await h.project()).workItems.at(-1).title, item.title)
})

test('a proposal cannot be applied with a forged newer expectedVersion', async () => {
  const h = diskHarness()
  await h.command('setup proposal 版本绑定')
  const proposed = await h.command(`item propose ${JSON.stringify({ op: 'add', item })}`)
  await h.command('add 并发新增')
  const applied = await h.command(`item apply ${JSON.stringify({ proposalId: proposed.data.proposalId, expectedVersion: (await h.project()).version })}`)
  assert.equal(applied.kind, 'error')
  assert.match(applied.text, /version|版本|expected/i)
  assert.equal((await h.project()).workItems.some(entry => entry.title === item.title), false)
})

test('item edit invalidates authority bound to the changed item', async () => {
  const h = diskHarness()
  await h.command('setup 编辑工作项')
  await h.command('plan W1')
  assert.equal(h.state().grant.workItemId, 'W1')
  const before = await h.project()
  const result = await h.command(`item apply ${JSON.stringify({
    op: 'edit',
    item: {
      id: 'W1', title: '编辑后的标题', why: '新的理由', completionCriteria: '新的完成标准',
      acceptanceCriteria: [{ id: 'C1', text: '新的验收', method: 'user' }],
    },
    expectedVersion: before.version,
  })}`)
  assert.equal(result.kind, 'success')
  assert.equal((await h.project()).workItems[0].title, '编辑后的标题')
  assert.equal(h.state().grant, null)
  assert.match(h.state().reason, /定义已修改/)
})

test('item apply rejects a stale version instead of overwriting a concurrent edit', async () => {
  const h = diskHarness()
  await h.command('setup 并发编辑')
  const stale = (await h.project()).version
  await h.command('add 另一个工作项')
  const result = await h.command(`item apply ${JSON.stringify({ op: 'add', item, expectedVersion: stale })}`)
  assert.equal(result.kind, 'error')
  assert.match(result.text, /version|版本|expected/i)
  assert.equal((await h.project()).version, stale + 1)
})

test('item command rejects malformed or non-object payloads without writing', async () => {
  const h = diskHarness()
  await h.command('setup 非法编辑')
  const before = await h.project()
  for (const line of ['item apply {', 'item apply []', 'item apply {"op":"remove","item":{}}', 'item apply {"op":"add","item":{}}']) {
    const result = await h.command(line)
    assert.equal(result.kind, 'error', line)
  }
  assert.equal((await h.project()).version, before.version)
  assert.equal((await h.project()).workItems.length, before.workItems.length)
})
