import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diskHarness } from './runtime-harness.mjs'
import { selectNext } from '../engine/index.js'
import { projectReview } from '../tools/project-review.js'
import { currentStatus } from '../status-report.js'
const check = state => projectReview(state, {coverage:'current', stale:false}, selectNext(state))
test('overview and handoff include the same advisory review without writes or authority', async()=>{
  const h = diskHarness()
  await h.command('setup 完全离线；导出清单')
  await h.command('add 接入云端')
  await h.command('add 接入云端')
  const before = await h.project()
  const overview = await h.call('guide_brief',{action:'read',view:'overview'})
  const handoff = await h.call('guide_prepare',{action:'handoff',workItemId:'W1'})
  const review = overview.projectReview
  assert.deepEqual(handoff.projectReview,review)
  const flags = review.findings.map(row => row.code)
  for(const key of ['duplicate','constraint','coverage','goal-trace']) assert(flags.includes(key),key)
  assert.match(handoff.task,/离线要求/)
  assert.equal(h.state().grant,null)
  assert.deepEqual(await h.project(),before)
})
test('confirmed boundaries, stale evidence, open conflicts and blocked work give concrete review prompts', async()=>{
  const h=diskHarness()
  await h.command('setup 写一份说明')
  const state=await h.project()
  state.project.nonGoals=['云同步']
  Object.assign(state.workItems[0],{title:'添加云同步',status:'blocked',verification:{status:'stale'}})
  state.conflicts=[{status:'open'}]
  const result=check(state)
  assert.deepEqual(result.findings.map(row=>row.code),['conflict','scope','recheck','blocked'])
  assert.equal(result.recovery.length,3)
  state.workItems=Array.from({length:30},(_,i)=>({...state.workItems[0],id:'W'+i}))
  const bounded=check(state)
  assert.equal(bounded.findings.length,10)
  assert(bounded.omitted>0)
})
test('a fully checked current goal invites a trial without adding scope',async()=>{
  const h=diskHarness()
  await h.command('setup 写一份说明')
  await h.command('plan W1')
  await h.command('accept W1 C1 --version 1 --verify')
  const state=await h.project()
  assert.match(check(state).nextAction,/结束/)
  state.workItems[0].goalRelevance='future'
  assert.equal(check(state).findings[0].code,'no-current-item')
})
test('recovery prioritizes unconfirmed process cleanup over exhausted retries and records no action',async()=>{
  const h=diskHarness()
  await h.command('setup 读书')
  const record=await h.deps.store.read(h.exec)
  const run=h.state()
  const status=()=>currentStatus({run,record,config:{failureThreshold:3},blockedReason:'retry-budget-exhausted'})
  assert.match(status().recoverySteps.join(''),/快照/)
  run.lastCheck={cleanupConfirmed:false}
  assert.match(status().recoverySteps[0],/进程/)
  assert.equal(h.state().grant,null)
})
