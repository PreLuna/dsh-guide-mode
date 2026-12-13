import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { diskHarness } from './runtime-harness.mjs'
import { parseDocument, renderDocument } from '../../guide-engine/core/index.js'

test('cold start stays discussion; user setup creates exactly one draft without authority', async () => {
  const h = diskHarness(), file = join(h.cwd, '.guide/PROJECT.md')
  assert.equal((await h.call('guide_brief', { action: 'read' })).status, 'missing')
  assert.equal((await h.call('guide_brief', { action: 'init', goal: '模型建档' })).status, 'error')
  assert.equal(existsSync(file), false)
  assert.equal((await h.command('setup 我想强化指导模式')).kind, 'success')
  const state = await h.project()
  assert.equal(state.schema, 2); assert.equal(state.workItems.length, 1)
  assert.equal(state.next, null); assert.equal(state.workItems[0].status, 'todo')
  assert.equal(state.workItems[0].authorization, undefined); assert.equal(h.state().grant, null)
  const before = readFileSync(file, 'utf8')
  await h.command('setup 再次提出想法'); assert.equal(readFileSync(file, 'utf8'), before)
  assert.equal((await h.call('guide_update', { action: 'add_work_item', payload: { title: '私自扩范围', why: '猜测', parentWorkItemId: 'W1' } })).ok, false)
})

test('ended scope produces a read-only conclusion without inventing another task', async () => {
  const h = diskHarness(); await h.command('setup 体验确认'); await h.command('plan W1')
  await h.command('accept W1')
  assert.equal((await h.call('guide_verify', { workItemId: 'W1' })).status, 'passed')
  const before = readFileSync(join(h.cwd, '.guide/PROJECT.md'), 'utf8')
  const result = await h.call('guide_next')
  assert.equal(result.conclude, true); assert.equal(result.persisted, false)
  assert.equal(readFileSync(join(h.cwd, '.guide/PROJECT.md'), 'utf8'), before)
  assert.equal((await h.project()).workItems.length, 1)
})

test('a newer discussion session gets a provisional candidate without writing observations or gaining authority', async () => {
  const writer = diskHarness(); await writer.command('setup 解释已有项目的下一步')
  const file = join(writer.cwd, '.guide/PROJECT.md'), before = readFileSync(file, 'utf8')
  const reader = diskHarness({ cwd: writer.cwd, sessionId: 'new-discussion' })
  reader.session.header.createdAt = Date.parse((await writer.project()).basis.observedThrough.at) + 1000
  const brief = await reader.call('guide_brief', { action: 'read' })
  assert.equal(brief.freshness.coverage, 'state-behind-thread')
  assert(!brief.humanBrief.includes('暂无下一步'))
  const next = await reader.call('guide_next')
  assert.equal(next.status, 'needs-coverage')
  assert.equal(next.next.workItemId, 'W1')
  assert.equal(next.persisted, false)
  const rendered = reader.tools.get('guide_next').output.render({}, next).map(block => block.text).join('\n')
  assert(rendered.includes(next.next.action))
  assert(rendered.includes(next.next.criteria))
  assert(!rendered.includes('undefined'))
  assert.equal(readFileSync(file, 'utf8'), before)
  assert.equal(reader.state().grant, null)
  assert.equal(reader.session.events.length, 2, 'brief and next record runtime provenance, not project writes')
  assert.equal((await reader.call('write', { file_path: 'openspec/proposal.md' })).status, 'guarded')
  assert.equal((await reader.call('pwsh', { command: 'echo no' })).status, 'guarded')
  assert.equal((await reader.call('guide_verify', { workItemId: 'W1' })).status, 'rejected')

  const stale = parseDocument(before).state
  stale.basis.stale = true; stale.basis.staleReason = '已有来源失效'
  writeFileSync(file, renderDocument(stale))
  const staleBytes = readFileSync(file, 'utf8')
  const blocked = await reader.call('guide_next')
  assert.equal(blocked.status, 'needs-refresh')
  assert.equal(blocked.next, undefined)
  assert.equal(readFileSync(file, 'utf8'), staleBytes)
})
