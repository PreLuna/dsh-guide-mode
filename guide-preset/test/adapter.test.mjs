import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { diskHarness } from './runtime-harness.mjs'
const started = async () => { const h = diskHarness(); await h.command('setup 项目陪同'); await h.command('plan W1'); return h }

test('adapter registers twelve tools and the guide state context', () => {
  const h = diskHarness()
  assert.deepEqual([...h.tools.keys()].sort(), ['guide_ask', 'guide_brief', 'guide_check', 'guide_control', 'guide_mode', 'guide_next', 'guide_openspec', 'guide_prepare', 'guide_probe', 'guide_propose', 'guide_repo', 'guide_update', 'guide_verify'])
  assert.equal(h.contexts[0].name, 'guide:state')
})
test('business updates validate exact action fields, decision author and unknown relevance', async () => {
  const h = await started()
  assert.equal((await h.call('guide_update', { action: 'add_unknown', payload: { question: '以后做吗', affects: '范围', relevance: 'future' } })).ok, true)
  assert.equal((await h.project()).unknowns[0].relevance, 'future')
  assert.equal((await h.call('guide_update', { action: 'add_unknown', payload: { question: '未知', affects: ['not a string'] } })).ok, false)
  assert.equal((await h.call('guide_update', { action: 'add_decision', payload: { question: '取舍', choice: 'A', rationale: '原因', decidedBy: 'invented' } })).ok, false)
  assert.equal((await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', doneCriteria: 'alias' } })).ok, false)
  assert.equal((await h.call('guide_update', { action: 'set_focus', payload: { id: 'W1' } })).ok, true)
})
test('stale versions reject before changing business data', async () => {
  const h = await started(), before = await h.project()
  const response = await h.call('guide_update', { action: 'add_unknown', expectedVersion: before.version + 1, payload: { question: '未知', affects: '范围' } })
  assert.equal(response.ok, false); assert.match(response.message, /GUIDE_STALE_STATE/)
  assert.equal((await h.project()).version, before.version)
})
test('observations and successful saves do not claim evidence verification', async () => {
  const h = await started()
  assert.equal((await h.call('guide_update', { action: 'record_observation', payload: { sources: ['file README.md'] } })).ok, true)
  const state = await h.project()
  assert.equal(state.basis.evidenceCheckedAt, null)
  assert.equal(state.basis.observedThrough.sessionId, h.session.header.id)
  assert.deepEqual(state.basis.observedThrough.sources, ['file README.md'])
})
test('child packages require the current authorized parent and OpenSpec owns detailed tasks', async () => {
  const h = await started()
  const added = await h.call('guide_update', { action: 'add_work_item', payload: { title: '项目级子包', why: '拆分', parentWorkItemId: 'W1' } })
  assert.equal(added.ok, true)
  assert.equal((await h.call('guide_update', { action: 'set_status', payload: { id: 'W2', status: 'doing' } })).ok, false)
  await h.deps.store.update(h.exec, { action: 'bind_change', payload: { id: 'W1', change: 'probe' } })
  assert.equal((await h.call('guide_update', { action: 'add_work_item', payload: { title: '具体文件任务', why: '重复', parentWorkItemId: 'W1' } })).ok, false)
  assert.equal((await h.command('add 新项目工作包')).kind, 'success')
  assert.equal(h.state().grant, null); assert.equal((await h.project()).workItems.length, 3)
})
test('skill permission comes from the real user invocation and load failure stays failed', async () => {
  const skills = { async list() { return [{ name: 'grill-me', description: '访谈', invocation: { modelInvocable: false, userInvocable: true } }] }, async get() { throw new Error('load failed') } }
  const h = diskHarness({ skills }); await h.command('setup 技能范围'); await h.command('plan W1')
  assert.equal((await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'grill-me', fit: 'recommended' })).status, 'consent-required')
  h.session.events.push({ seq: h.session.events.length, type: 'user/message', data: { source: { kind: 'skill-invocation', name: 'grill-me' } } })
  const loaded = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'grill-me', fit: 'recommended' })
  assert.equal(loaded.status, 'failed')
  assert.equal((await h.project()).skillEvents.at(-1).phase, 'failed')
  assert(!JSON.stringify(loaded).includes('undefined'))
})
test('file-system errors are reported verbatim and do not claim completion', async () => {
  const h = await started(), before = readFileSync(join(h.cwd, '.guide/PROJECT.md'), 'utf8')
  h.ctx.fs.writeText = () => { throw Object.assign(new Error('sandbox test denial'), { code: 'FS_SANDBOX_DENIED' }) }
  const result = await h.call('guide_update', { action: 'set_status', payload: { id: 'W1', status: 'doing' } })
  assert.equal(result.ok, false); assert.match(result.message, /FS_SANDBOX_DENIED/)
  assert.equal(readFileSync(join(h.cwd, '.guide/PROJECT.md'), 'utf8'), before)
})
