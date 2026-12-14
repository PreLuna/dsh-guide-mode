import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readProjectSummary } from '../project.js'
import { diskHarness } from '../../guide-preset/test/runtime-harness.mjs'

// Real panel serialization -> human command handler -> disk -> read-only panel projection.
// Only the client loader, question transport and the DSH session services are simulated.
let panel
globalThis.window = { __ModuleLoader__: { load({factory}) { panel = factory(() => ({})).__internals } } }
await import('../client.js')
delete globalThis.window

test('a first-time reader can confirm an editable draft, check the outcome and return without inherited authority', async () => {
  const h = diskHarness({sessionId:'first'})
  const goal = '整理读书笔记。首项：写一页说明。完成标准：有书名和心得。验收：重新打开能找回记录'
  const t = key => key
  const preview = panel.firstDraft(goal,t)
  const line = panel.draftLine(goal,preview,t)
  const send = async command => (await h.ctx.commands.execute(h.exec.agent,command,[],h.exec.signal)).result
  assert.equal((await readProjectSummary(h.cwd)).exists,false)
  const created = await send(line)
  assert.equal(created.kind,'success',created.text)
  const project = await readProjectSummary(h.cwd)
  assert.equal(project.workItems[0].title,'写一页说明')
  assert.equal(project.workItems[0].acceptanceCriteria[0].text,'重新打开能找回记录')
  assert.equal(h.state().mode,'discuss')
  const next = await h.call('guide_next')
  assert.equal(next.planFirst,null)
  assert.equal(next.guidance.route,'light')
  await h.command('plan W1')
  const confirm = panel.acceptLine(project,'W1','C1')
  const confirmed = await send(confirm)
  assert.equal(confirmed.data?.verification,'passed',confirmed.text)
  assert.equal((await readProjectSummary(h.cwd)).workItems[0].status,'verified')
  assert.equal((await send(confirm)).kind,'error')
  const back = diskHarness({cwd:h.cwd,sessionId:'return'})
  const read = await back.call('guide_brief',{action:'read',view:'overview'})
  assert.match(read.projectReview.summary,/已验证 1 项/)
  assert.equal(back.state().grant,null)
  assert.equal(back.state().delegation,null)
})

test('a second conversation verifies the original receipt without signing again', async () => {
  const h = diskHarness({sessionId:'original'})
  const goal = '请做一份自己能使用的每周学习计划'
  const preview = panel.firstDraft(goal,key=>key)
  assert.equal(preview.completionCriteria,'weekGoal')
  await h.command(panel.draftLine(goal,preview,key=>key).slice(12))
  const accept = async (session, renew=false) => {
    const line = panel.acceptLine(await readProjectSummary(session.cwd),'W1','C1',renew)
    return session.command(line.slice(12))
  }
  assert.equal((await accept(h)).data.verification,'unavailable')
  const brief = await readProjectSummary(h.cwd)
  assert.match(panel.acceptLine(brief,'W1','C1'),/--reuse$/)
  const other = diskHarness({cwd:h.cwd,sessionId:'other',readSession:async()=>h.session})
  await other.command('delegate verify W1')
  const result = await accept(other)
  assert.equal(result.data?.verification,'passed',result.text)
  assert.equal((await other.project()).workItems[0].evidence.filter(e=>e.kind==='confirmation').length,1)
  assert.equal(other.state().receipts.filter(r=>r.kind==='confirmation').length,0)
})

test('reuse rejects a changed workspace and never silently signs a replacement', async () => {
  const h = diskHarness()
  const goal = '每周学习计划'
  await h.command(panel.draftLine(goal,panel.firstDraft(goal,key=>key),key=>key).slice(12))
  await h.command('accept W1 C1 --version 1 --verify')
  const before = await h.project()
  writeFileSync(join(h.cwd,'review.js'),'changed')
  const line = panel.acceptLine(await readProjectSummary(h.cwd),'W1','C1')
  assert.equal((await h.command(line.slice(12))).kind,'error')
  assert.deepEqual(await h.project(),before)
  assert.equal(h.state().receipts.length,1)
})
