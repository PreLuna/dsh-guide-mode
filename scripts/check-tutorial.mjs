// Exercise the tutorial against the actual plugin in disposable workspaces.
import assert from 'node:assert/strict'
import { writeFileSync, readFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { diskHarness } from '../guide-preset/test/runtime-harness.mjs'
import { list as snapshots } from '../guide-preset/snapshot.js'

const goal = '每周读书记录，帮助新人写下第一条记录'
const file = '上手说明.md'
const item = {
  title: '写一页上手说明', why: '让第一次打开项目的人能开始记录',
  completionCriteria: '上手说明.md 写清用途、第一步、书名和心得示例、保存与找回步骤',
  acceptanceCriteria: [{ id: 'C1', method: 'user', required: true, text: '我能按说明写下书名和心得，再次打开能找到这条记录' }]
}
export async function walkthrough(existing = false) {
  const h = diskHarness()
  async function send(line) {
    const r = await h.command(line)
    assert.equal(r.kind, 'success', line + ' ' + r.text)
    return r.data
  }
  const id = existing ? 'W2' : 'W1'
  await send(existing ? 'setup 已有项目' : 'draft ' + JSON.stringify({goal,item}))
  const start = await h.project()
  if (existing) {
    const { proposalId } = await send('item propose ' + JSON.stringify({op:'add',item,expectedVersion:start.version}))
    assert.deepEqual(await h.project(), start)
    await send('item apply ' + JSON.stringify({proposalId}))
  }

  const ready = await h.project()
  if (existing) assert.deepEqual(ready.workItems[0],start.workItems[0])
  assert.equal(ready.workItems.at(-1).title,item.title)
  assert.equal(h.state().grant,null)
  await send('plan ' + id)
  assert.equal((await h.call('write',{file_path:file})).status,'guarded')
  await send('execute ' + id)
  assert.equal((await h.call('write',{file_path:file})).status,'admitted')
  // Simulate the host's file write after the real guard has admitted it.
  writeFileSync(join(h.cwd,file),'# 每周读书记录\n用来记下本周的阅读心得。新建 读书记录.md，写一行书名和心得，保存并重新打开。能看到刚才的文字就成功了。')
  assert.match(readFileSync(join(h.cwd,file),'utf8'),/书名和心得/)
  writeFileSync(join(h.cwd,'读书记录.md'),'小王子｜友谊需要时间。')
  assert.match(readFileSync(join(h.cwd,'读书记录.md'),'utf8'),/友谊/)
  await send('discuss')
  const confirm = async (reuse = '') => send('accept '+id+' C1 --version '+(await h.project()).version+' --verify'+reuse)
  assert.equal((await confirm()).verification,'unavailable')
  const accepted = await h.project()
  assert.notEqual(accepted.workItems.at(-1).status,'verified')
  await send('delegate verify '+id)
  assert.equal((await confirm(' --reuse')).verification,'passed')

  await send('discuss')
  assert.equal(h.state().grant,null)
  const next = diskHarness({cwd:h.cwd,sessionId:'tutorial-return'})
  const done = await next.project()
  assert.equal(done.workItems.at(-1).status,'verified')
  assert.equal(next.state().grant,null)
  const second = {
    title:'请一位新人试用说明', why:'找出新人会卡住的地方',
    completionCriteria:'试读者能独立写入并找回记录',
    acceptanceCriteria:[{id:'C1',method:'user',text:'我看过试读结果并确认可以独立操作'}]
  }
  const proposal = await next.command('item propose '+JSON.stringify({op:'add',item:second,expectedVersion:done.version}))
  assert.equal(proposal.kind,'success',proposal.text)
  assert.equal((await next.command('item apply '+JSON.stringify({proposalId:proposal.data.proposalId}))).kind,'success')
  const after = await next.project()
  const stages = {}
  assert.equal(after.workItems.at(-1).status,'todo')
  console.log(id, [start,ready,accepted,done,after].map(s=>[s.version,...s.workItems.map(w=>w.status)]))
  if (!existing) {
    const w2 = { ...second, id:'W2' }

    const cmd = async line => {
      const r=await next.command(line)
      assert.equal(r.kind,'success',r.text)
    }
    const edit = async () => cmd('item apply '+JSON.stringify({op:'edit',item:w2,expectedVersion:(await next.project()).version}))
    stages.edited = await next.project()
    for(const status of ['unmet','met']) {
      await cmd('plan W2')
      const r=await next.call('guide_update',{action:'revise_work_item',payload:{id:'W2',preconditions:[{text:'上手说明已通过验收',status}]}})
      assert.equal((await next.project()).workItems.at(-1).preconditions[0].status,status,JSON.stringify(r))
      stages[status] = await next.project()
      if(status==='unmet')assert.equal((await next.command('execute W2')).kind,'error')
    }
    w2.completionCriteria+='，并能追加第二条记录'
    w2.acceptanceCriteria = [
      {id:'C1',method:'user',required:true,text:'朋友没听提示就写下第一条记录，重开后还能找到'},
      {id:'C2',method:'user',required:true,text:'朋友在同一文件追加第二条，重开后两条都在'}
    ]
    await edit()
    await cmd('delegate verify W2')
    for(const cid of ['C1','C2']){
      await cmd('accept W2 '+cid+' --version '+(await next.project()).version+' --verify')
      assert.equal((await next.project()).workItems.at(-1).status==='verified',cid==='C2')
    }

    await cmd('discuss')
    stages.reviewed = await next.project()
    assert.deepEqual(stages.reviewed.workItems.map(w=>w.status),['verified','verified'])
    console.log('After review:',(await next.project()).workItems.map(w=>w.status))
  }
  if (!existing && import.meta.main) await checkLongReview(h.cwd)
  return {goal,item,start,ready,accepted,done,after,stages}
}
async function checkLongReview(cwd) {
  const replies = ['discuss','continue']
  const h = diskHarness({cwd,sessionId:'tutorial-long-review',questions:{
    async ask() { return {questionId:'tutorial',at:Date.now(),status:'answered',choiceId:replies.shift()} }
  }})
  const send = async line => {
    const r = await h.command(line)
    assert.equal(r.kind,'success',line + ' ' + r.text)
    return r.data
  }
  const path = '长评示例.md'
  const proposal = await send('item propose '+JSON.stringify({op:'add',item:{
    title:'给读书心得加一个长评示例',why:'帮助读者选择记录方式',
    completionCriteria:'新建 长评示例.md，围绕同一本书写一句短评和一段长评，分别注明适用场合',
    acceptanceCriteria:[{id:'C1',method:'user',text:'我能看出两种写法各适合哪种场合'}]
  }}))
  await send('item apply '+JSON.stringify({proposalId:proposal.proposalId}))
  assert.equal((await h.project()).workItems.at(-1).id,'W3')
  await send('delegate plan W3')
  for(const to of ['discuss','plan']){
    assert.equal((await h.call('guide_mode',{to})).status,'mode')
    assert.equal(h.state().delegation.workItemId,'W3')
  }
  await send('discuss')
  assert.equal(h.state().delegation,null)
  await send('delegate execute W3')
  assert.equal((await h.call('write',{file_path:path})).status,'guarded')
  assert.equal((await h.call('guide_ask',{kind:'checkpoint',question:'新建长评示例.md，继续吗？',actions:[{tool:'write',path}]})).status,'answered')
  assert.equal(h.state().mode,'discuss')
  assert.equal((await h.call('write',{file_path:path})).status,'guarded')
  await send('delegate execute W3')
  assert.equal((await h.call('guide_ask',{kind:'checkpoint',question:'只保存改稿，继续吗？',actions:[{tool:'write',path}]})).status,'answered')
  assert.equal((await h.call('write',{file_path:path})).status,'admitted')
  writeFileSync(join(cwd,path),'《小王子》\n随手记：狐狸让我想起老朋友。\n读书会：小王子告别狐狸时，我想起毕业那天。我们也约好了以后再见。')
  await send('discuss')
  assert.equal(h.state().delegation,null)
  await send('delegate verify W3')
  await send('accept W3 C1')
  const review = await h.call('guide_verify',{workItemId:'W3'})
  assert.equal(review.status,'passed',JSON.stringify(review))
  await send('discuss')
  const changed=(await h.project()).workItems
  console.log('W3 after checkpoint:',changed.map(w=>[w.status,w.verification?.status]))
  assert.deepEqual(changed.map(w=>w.status),['done','done','verified'])
  assert.deepEqual(changed.map(w=>w.verification.status),['stale','stale','passed'])
  for (const workItemId of ['W1','W2']) {
    await send('plan '+workItemId)
    await send('accept '+workItemId+(workItemId==='W2'?' C1,C2':' C1'))
    const result=await h.call('guide_verify',{workItemId})
    assert.equal(result.status,'passed',JSON.stringify(result))
    await send('discuss')
  }
  assert.deepEqual((await h.project()).workItems.map(w=>w.status),['verified','verified','verified'])
  console.log('W1, W2 and W3 verified after review')
}

async function checkExercise() {
  const path = 'test/notes.test.mjs'
  const run = () => spawnSync(process.execPath,['--test',path],{cwd:h.cwd,encoding:'utf8',timeout:30000})
  const h = diskHarness({shell:{
    resolve(request) {return request},
    async execute() {
      const r=run()
      return {result:async()=>({exitCode:r.status, stdout:{text:r.stdout}, stderr:{text:r.stderr}})}
    }
  }})
  const copy = (tree,name) => {
    const file = name === 'test' ? path : name === 'src' ? 'src/notes.js' : name
    if (name !== file) mkdirSync(join(h.cwd,name), {recursive:true})
    copyFileSync(join(import.meta.dirname,'../教程/练习',tree,file),join(h.cwd,file))
  }
  for(const name of ['package.json','src','test']) copy('起点',name)
  assert.equal(run().status,0)
  copy('参考答案','test')
  const red=run()
  assert.equal(red.status,1)
  assert.match(red.stdout,/searchNotes is not a function/)
  copy('参考答案','src')
  const cmd=async line=>{
    const r=await h.command(line)
    assert.equal(r.kind,'success',r.text)
  }
  await cmd('setup 给笔记加关键词搜索')
  await cmd('item apply '+JSON.stringify({op:'edit',expectedVersion:1,item:{
    id:'W1',title:'按关键词查找笔记',why:'查找笔记',completionCriteria:'按顺序返回搜索结果',
    acceptanceCriteria:[{id:'C1',text:'运行 '+path,method:'test',check:{kind:'node-test',path}},
      {id:'C2',text:'我检查过搜索结果的内容、顺序和原列表',method:'user'}]
  }}))
  await cmd('delegate verify W1')
  assert.equal(h.state().mode,'verify')
  const check=await h.call('guide_check',{kind:'node-test',workItemId:'W1',path})
  assert.equal(check.ok,true,JSON.stringify(check))
  const partial = await h.call('guide_verify',{workItemId:'W1'})
  assert.deepEqual(partial.criteria.map(c=>c.status),['passed','missing'])
  await cmd('accept W1 C2')
  const result=await h.call('guide_verify',{workItemId:'W1'})
  assert.equal(result.status,'passed',JSON.stringify(result))
  await cmd('discuss')
  console.log('Search exercise: baseline, expected failure, bound test and review passed')
}
async function checkRecovery() {
  const h = diskHarness()
  const send = async command => {
    const r = await h.command(command)
    assert.equal(r.kind,'success',r.text)
    return r
  }
  await send('setup 验证委托和撤销')
  await send('delegate plan W1')
  assert.equal(h.state().mode,'plan')
  assert.equal((await h.call('guide_mode',{to:'discuss'})).status,'mode')
  assert.equal(h.state().delegation.scope,'plan')
  await send('discuss')
  assert.equal(h.state().delegation,null)
  await send('pause')
  assert.equal(h.state().paused,true)
  await send('plan W1')
  assert.equal(h.state().paused,false)
  await send('execute W1')
  const path='撤销练习.md'
  const file=join(h.cwd,path)
  for(const [tool,value] of [['write','第一版'],['edit','第二版']]){
    assert.equal((await h.call(tool,{file_path:path})).status,'admitted')
    writeFileSync(file,value)
  }
  await send('discuss')
  const preview=await send('undo')
  const rows=snapshots(h.cwd,{sessionId:'runtime-test',limit:5})
  assert.equal(rows.length,2)
  const restore=rows.find(row=>row.existed && row.path===path)
  assert.ok(restore && preview.text.includes(restore.id))
  assert.equal(readFileSync(file,'utf8'),'第二版')
  await send('undo '+restore.id)
  assert.equal(readFileSync(file,'utf8'),'第一版')
  assert.equal(h.state().mode,'discuss')
  console.log('Delegation, pause, snapshot preview and recovery passed')
}
if(import.meta.main) {
  await walkthrough()
  await walkthrough(true)
  await checkExercise()
  await checkRecovery()
}
