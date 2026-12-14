import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diskHarness } from './runtime-harness.mjs'

const draft = { goal: '让朋友记下第一条读书记录', item: {
  title: '写一页上手说明', why: '让初次使用的人可以自己试一次', completionCriteria: '写清如何打开并找回记录',
  acceptanceCriteria: [{ id: 'C1', method: 'user', required: true, text: '我重新打开后找到了书名' }],
} }
const create = h => h.command('draft ' + JSON.stringify(draft))
test('first draft creates a single reviewed item, no authority, and never replaces an existing project', async () => {
  const h = diskHarness()
  assert.equal((await create(h)).kind, 'success')
  const before = await h.project()
  assert.equal(before.version, 1)
  assert.equal(before.workItems[0].title, draft.item.title)
  assert.deepEqual(before.workItems[0].acceptanceCriteria, draft.item.acceptanceCriteria)
  assert.equal(h.state().grant, null)
  assert.equal(h.state().mode, 'discuss')
  assert.equal((await create(h)).kind, 'error')
  assert.deepEqual(await h.project(), before)
})
test('invalid or privileged drafts leave the directory untouched', async () => {
  const h = diskHarness()
  for (const patch of [{status:'verified'}, {title:'   '}, {title:'<!-- guide-state'}, {why:'-->'}, {acceptanceCriteria:[]}, {acceptanceCriteria:[{...draft.item.acceptanceCriteria[0],method:'test'}]}]) {
    assert.equal((await h.command('draft ' + JSON.stringify({...draft,item:{...draft.item,...patch}}))).kind,'error')
  }
  assert.equal(await h.project(),null)
})
test('panel confirmation is bound to current version, never grants authority and can reuse a real receipt later',async()=>{
  const h=diskHarness()
  await create(h)
  for (const suffix of ['--version 2','--version 0','--verify','--version 1 extra']) {
    assert.equal((await h.command('accept W1 C1 '+suffix)).kind,'error')
  }
  assert.equal(h.state().receipts.length,0)
  assert.equal((await h.command('accept W1 C1 --version 1 --verify')).data.verification,'unavailable')
  assert.equal(h.state().grant,null)
  assert.equal((await h.command('accept W1 C1 --version 1 --verify')).kind,'error')
  await h.command('plan W1')
  assert.equal((await h.call('guide_verify',{workItemId:'W1'})).status,'passed')
})
test('panel combines confirmation and full verification only with effective permission',async()=>{
  const h=diskHarness()
  await create(h)
  await h.command('plan W1')
  const result=await h.command('accept W1 C1 --version 1 --verify')
  assert.equal(result.data?.verification,'passed',result.text)
  assert.equal(result.data.version,(await h.project()).version)
  assert.equal((await h.project()).workItems[0].status,'verified')
})
test('concurrent file changes block confirmation before any receipt can be used', async()=>{
  const h=diskHarness()
  await create(h)
  h.ctx.fs.writeText=async()=>{throw Object.assign(new Error('stale'),{code:'FS_STALE_VERSION'})}
  assert.equal((await h.command('accept W1 C1 --version 1 --verify')).kind,'error')
  assert.equal(h.state().receipts.length,0)
  assert.equal((await h.project()).version,1)
})
test('no manual confirmation replaces a bound test',async()=>{
  const h=diskHarness()
  await create(h)
  const item={...draft.item,id:'W1',acceptanceCriteria:[...draft.item.acceptanceCriteria,{id:'C2',method:'test',text:'测试',required:true,check:{kind:'node-test',path:'a.test.js'}}]}
  assert.equal((await h.command('item apply '+JSON.stringify({op:'edit',item}))).kind,'success')
  await h.command('plan W1')
  const v=(await h.project()).version
  assert.equal((await h.command('accept W1 C2 --version '+v+' --verify')).kind,'error')
  const res=await h.command('accept W1 C1 --version '+v+' --verify')
  assert.equal(res.data?.verification,'needs-evidence',res.text)
  assert.match(res.text,/C2/)
})
