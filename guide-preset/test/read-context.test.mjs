import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { diskHarness } from './runtime-harness.mjs'
import { digest } from '../runtime.js'
import { renderDocument } from '../engine/index.js'

test('read and its refresh alias detect changed file evidence without persisting calculation times or granting authority', async () => {
  const h = diskHarness(); await h.command('setup 只读计算')
  const projectFile = join(h.cwd, '.guide/PROJECT.md'), evidenceFile = join(h.cwd, 'evidence.txt')
  writeFileSync(evidenceFile, 'original')
  const state = await h.project(), recordedAt = '2025-01-01T00:00:00.000Z'
  state.basis.evidenceCheckedAt = recordedAt
  state.workItems[0].evidence.push({ kind: 'file', ref: 'evidence.txt', hash: digest(Buffer.from('original')), at: recordedAt })
  writeFileSync(projectFile, renderDocument(state))
  const before = readFileSync(projectFile, 'utf8'), eventCount = h.session.events.length
  const first = await h.call('guide_brief', { action: 'read' })
  assert.equal(first.readReport.fileEvidence.checkedCount, 1)
  assert.equal(first.freshness.reasons.some(reason => reason.includes('evidence changed')), false)
  writeFileSync(evidenceFile, 'changed')
  for (const action of ['read', 'refresh']) {
    const result = await h.call('guide_brief', { action })
    assert(result.freshness.reasons.includes('evidence changed: evidence.txt'))
    assert.equal(result.readReport.recordedEvidenceCheckedAt, recordedAt)
    assert(Date.parse(result.readReport.computedAt) > Date.parse(recordedAt))
    assert.equal(result.readReport.receiptHistoryChecked, false)
    const text = h.tools.get('guide_brief').output.render({ action }, result)[0].text
    assert(text.includes('本次只读计算：'))
    assert(text.includes(`项目保存的证据检查时间：${recordedAt}`))
    assert(text.includes('本次未写回核查时间或观察覆盖'))
  }
  assert.equal(readFileSync(projectFile, 'utf8'), before)
  assert.equal(h.session.events.length, eventCount + 3, 'three reads record only runtime provenance')
  assert.equal(h.state().grant, null)
  assert.equal(h.deps.store.refresh, undefined)
})

test('unreadable indexed file evidence remains explicitly unconfirmed in the actual model-facing result', async () => {
  const h = diskHarness(); await h.command('setup 缺失文件')
  const state = await h.project()
  state.workItems[0].evidence.push({ kind: 'file', ref: 'missing.txt', hash: digest('old'), at: new Date().toISOString() })
  writeFileSync(join(h.cwd, '.guide/PROJECT.md'), renderDocument(state))
  const result = await h.call('guide_brief', { action: 'read', view: 'overview' })
  assert.deepEqual(result.readReport.fileEvidence, { indexedCount: 1, checkedCount: 0, unavailableCount: 1 })
  const text = h.tools.get('guide_brief').output.render({}, result)[0].text
  assert(text.includes('另有 1 项未能核对'))
  assert(text.includes('未追溯完整原始回执历史'))
})

test('empty indexes are scoped facts across brief, overview, handoff, status and cached context without inspecting history', async () => {
  let historyReads = 0
  const h = diskHarness({ readSession() { historyReads += 1; throw new Error('history unavailable') } })
  await h.command('setup 索引不是历史')
  const file = join(h.cwd, '.guide/PROJECT.md'), before = readFileSync(file, 'utf8'), count = h.session.events.length
  const texts = []
  for (const view of ['full', 'overview']) {
    const result = await h.call('guide_brief', { action: 'read', view })
    assert.equal(result.readReport.indexedCount, 0)
    texts.push(h.tools.get('guide_brief').output.render({}, result)[0].text)
  }
  const handoff = await h.call('guide_prepare', { action: 'handoff', workItemId: 'W1' })
  texts.push(handoff.task)
  const status = await h.call('guide_control', { action: 'status' })
  texts.push(h.tools.get('guide_control').output.render({}, status)[0].text)
  texts.push(h.contexts[0].text({ agent: h.exec.agent }))
  for (const text of texts) assert(text.includes('不证明从未执行'), text)
  assert.equal(historyReads, 0)
  assert.equal(readFileSync(file, 'utf8'), before)
  assert.equal(h.session.events.length, count + 2, 'two brief reads record runtime provenance')
  assert.equal(h.state().receipts.length, 0)
})

test('standing delegation is visible in the execution boundary', async () => {
  const h = diskHarness(); await h.command('setup 委托可见')
  await h.command('delegate plan W1')
  const text = h.contexts[0].text({ agent: h.exec.agent })
  assert(text.includes('授权工作项 W1'))
  assert(text.includes('委托 plan（standing）'))
})

test('large cached content cannot remove authority facts and shortened context cannot bypass guards', async () => {
  const h = diskHarness(); await h.command('setup 长上下文')
  await h.call('guide_brief', { action: 'read' })
  const cached = h.deps.cache.get(h.session)
  cached.project.goal = 'very long project detail '.repeat(1500)
  const text = h.contexts[0].text({ agent: h.exec.agent })
  assert(text.startsWith('【执行边界】模式 discuss'))
  assert(text.includes('authorization-required'))
  assert(text.includes('失败预算 0/3'))
  assert(text.length <= 4000)
  assert.equal((await h.call('pwsh', { command: 'echo should not run' })).status, 'guarded')
  await h.command('execute W1'); await h.command('pause')
  assert.equal((await h.call('pwsh', { command: 'echo still forbidden' })).status, 'guarded')
})

test('missing project first-use copy asks before setup, recommends the panel one-click path and never writes the file', async () => {
  const h = diskHarness()
  const file = join(h.cwd, '.guide/PROJECT.md')
  const texts = []
  const brief = await h.call('guide_brief', { action: 'read' })
  assert.equal(brief.status, 'missing')
  assert.equal(brief.path, '.guide/PROJECT.md')
  texts.push(h.tools.get('guide_brief').output.render({ action: 'read' }, brief)[0].text)
  const next = await h.call('guide_next')
  assert.equal(next.status, 'missing')
  texts.push(h.tools.get('guide_next').output.render({}, next)[0].text)
  const prepare = await h.call('guide_prepare', { action: 'prepare', workItemId: 'W1' })
  assert.equal(prepare.status, 'missing')
  texts.push(h.tools.get('guide_prepare').output.render({ action: 'prepare', workItemId: 'W1' }, prepare)[0].text)
  const update = await h.call('guide_update', { action: 'set_project', payload: { goal: '模型不得建档' } })
  assert.equal(update.status, 'rejected')
  texts.push(h.tools.get('guide_update').output.render({}, update)[0].text)
  const context = h.contexts[0].text({ agent: h.exec.agent })
  texts.push(context)
  for (const text of texts) {
    assert(text.includes('先问'), text)
    assert(text.includes('一键创建项目简报'), text)
    assert(/(不要用\s*(write|edit)|模型不(写|创建)|没有建档工具)/.test(text), text)
    assert(!/(请|可以|直接)(用|使用)?\s*(write|edit|fs)\s*(创建|写|生成)/i.test(text), text)
  }
  assert(context.includes('先 guide_brief(read)'))
  assert(context.includes('不是 plan/execute 授权'))
  assert(context.length <= 4000)
  assert.equal(existsSync(file), false)
  assert.equal(existsSync(join(h.cwd, '.guide')), false)
  assert.equal(h.deps.cache.has(h.session), false)
  assert.equal(h.session.events.length, 0)
  assert.equal(h.state().grant, null)
})
