// Run after node scripts/check-tutorial.mjs. Use NODE_PATH for the installed OpenSpec 2.2.0.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFileSync,writeFileSync,readdirSync,appendFileSync,mkdirSync,copyFileSync,existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {prepare} from '../教程/练习/准备实验.mjs'
import {diskHarness} from '../guide-preset/test/runtime-harness.mjs'
import {normalizeQuestion} from '../guide-panel/questions.js'
import {packageRoot} from '../guide-preset/integrations.js'
const [a,b,c]=prepare()
const tools=new Set()
const questions={async ask(input){ normalizeQuestion(input);return {status:'skipped',questionId:'practice',at:Date.now()} }}
// The test host only dispatches fixed local programs. Never pass model text to a shell.
let run
const shell={resolve:r=>r,async execute(spec){
  assert.equal(spec.workdir,b)
  const [exe,...argv]=Array.isArray(run[0])?run.shift():run
  for(const arg of argv) assert.ok(spec.command.includes(arg),arg)
  const r=spawnSync(exe,argv,{cwd:b,encoding:'utf8',windowsHide:true,timeout:30000,
    env:{...Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key))),
      GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',
      DO_NOT_TRACK:'1',OPENSPEC_TELEMETRY:'0',CI:'1',
      XDG_CONFIG_HOME:join(b,'.guide/openspec-config'),XDG_DATA_HOME:join(b,'.guide/openspec-data')}})
  if(r.error)throw r.error
  return {result:async()=>({exitCode:r.status,stdout:{text:r.stdout},stderr:{text:r.stderr}})}
}}
let h
async function send(cmd,fail){
  const r=await h.command(cmd)
  assert.equal(r.kind,fail?'error':'success',r.text)
  if(fail)assert.match(r.text,fail)
  return r
}
async function call(tool,args,expected){
  tools.add(tool)
  const r=await h.call(tool,args)
  if(expected instanceof RegExp)assert.match(r.message??'',expected)
  else if(expected)assert.equal(r.status,expected,r.message)
  else assert.equal(r.ok,true,r.message??r.status)
  return r
}
const state=async()=> (await h.project()).workItems.at(-1)
const w={workItemId:'W1'}
const two={op:'edit',item:{id:'W2',title:'试读记录',why:'验证两类人工证据',completionCriteria:'写出书名和心得',acceptanceCriteria:[
  {id:'C1',method:'review',text:'核对字段完整'},{id:'C2',method:'user',text:'本人可读'}]}}
h=diskHarness({cwd:a})
await send('setup 读书笔记实验')
assert.match((await send('undo')).text,/没有可撤销/)
await send('add 试读记录')
await send('resume W2',/暂缓/)
await send('item propose {bad}',/GUIDE_ITEM_JSON/)
const p=await send('item propose '+JSON.stringify(two))
const apply='item apply '+JSON.stringify({proposalId:p.data.proposalId})
await send(apply)
await send(apply,/GUIDE_ITEM_PROPOSAL/)
await send('plan W2')
await call('guide_update',{action:'set_status',payload:{id:'W2',status:'deferred',note:'等待试读'}})
assert.equal((await state()).status,'deferred')
await send('resume W2')
assert.equal((await state()).status,'doing')
await send('execute W2')
assert.equal((await h.call('write',{file_path:'试读.md'})).status,'admitted')
writeFileSync(join(a,'试读.md'),'书名：小王子\n心得：友谊需要时间。')
await call('guide_check',{kind:'file',workItemId:'W2',path:'试读.md'})
await send('accept W2 C1,C2')
await call('guide_verify',{workItemId:'W2'},'passed')
appendFileSync(join(a,'试读.md'),'\n追加：重读。')
await call('guide_brief',{action:'refresh'},'read')
console.log('changed:',(await state()).verification.status)
await send('plan W2')
const stale=await h.call('guide_verify',{workItemId:'W2'})
console.log('recheck:',stale.status,stale.criteria?.map(x=>x.status))
assert.notEqual(stale.status,'passed')
await call('guide_check',{kind:'file',workItemId:'W2',path:'试读.md'})
await send('accept W2 C1,C2')
await call('guide_verify',{workItemId:'W2'},'passed')
await send('discuss')
for (const mode of ['plan','verify','execute']) {
  await send('delegate '+mode+' W1')
  assert.equal(h.state().delegation.scope,mode)
}
await send('pause')
assert.equal(h.state().delegation,null)
console.log('A: recovered')
h=diskHarness({cwd:c})
const old=readFileSync(join(c,'.guide/PROJECT.md'))
await send('migrate')
const backups=join(c,'.guide/migrations')
assert.deepEqual(readFileSync(join(backups,readdirSync(backups)[0])),old)
assert.equal((await h.project()).schema,2)
assert.equal((await state()).title,'旧 schema 工作项')
assert.equal(h.state().grant,null)
console.log('C: migration, backup and preserved W1')
h=diskHarness({cwd:b,questions,shell})
await send('setup 检查读书笔记')
await call('guide_brief',{action:'read',view:'overview'},'read')
const n=await h.call('guide_next')
await call('guide_next',{avoid:[n.next.workItemId]},'avoided')
await call('guide_prepare',{...w,action:'prepare'},'skill-required')
await call('guide_prepare',{...w,action:'handoff'},'handoff')
await call('guide_probe',{kind:'project'},'observed')
run=[['git','--version'],['git','rev-parse','--show-toplevel'],
 ['git','config','--includes','--null','--name-only','--get-regexp','^filter\\.'],
 ['git','status','--porcelain=v1','-z','--untracked-files=normal','--ignore-submodules=all']]
const changes=await call('guide_probe',{kind:'changes'},'observed')
assert.match(JSON.stringify(changes),/notes\.js/)
for(const action of ['status','log','diff','show']){
 const r=await call('guide_repo',action==='show'?{action,ref:'HEAD'}:{action})
 if(action==='diff')assert.match(r.output,/试读：保留输入顺序/)
}
await call('guide_repo',{action:'diff',path:'../outside'},/GUIDE_REPO_PATH/)
await call('guide_repo',{action:'show',ref:'--bad'},/GUIDE_REPO_REF/)
const q={question:'先检查什么？',options:[{id:'A',label:'内容'},{id:'B',label:'顺序'}]}
await call('guide_ask',{...q,options:q.options.slice(0,1)},/GUIDE_ASK_INVALID/)
await call('guide_ask',q,'skipped')
await call('guide_propose',{action:'plan',...w,reason:'先检查笔记'},'proposed')
await call('guide_mode',{to:'plan'},/GUIDE_DELEGATION_REQUIRED/)
const dec={action:'add_decision',payload:{question:'笔记怎样排列',choice:'按输入顺序',rationale:'便于复查',decidedBy:'user'}}
const check={...w,kind:'node-test',path:'test/notes.test.mjs'}
await call('guide_update',dec,/GUIDE_AUTH_REQUIRED/)
await call('guide_check',check,/GUIDE_AUTH_REQUIRED/)
await send('plan W1')
await call('guide_update',dec)
await send('discuss')
await send('delegate plan W1')
await call('guide_mode',{to:'discuss'},'mode')
await call('guide_mode',{to:'plan'},'mode')
await call('guide_mode',{to:'execute'},/GUIDE_MODE_UPGRADE/)
await call('guide_control',{action:'pause'})
await call('guide_control',{action:'status'})
await send('plan W1')
await call('guide_update',{action:'revise_work_item',payload:{id:'W1',completionCriteria:'测试通过并核对顺序',acceptanceCriteria:[
 {id:'C1',method:'test',text:'三项测试',check:{kind:check.kind,path:check.path}},
 {id:'C2',method:'user',text:'我看过列表顺序'}]}})
await send('delegate verify W1')
await send('accept W1 C1',/GUIDE_CONFIRMATION_SCOPE/)
run=[process.execPath,'--test',join(b,check.path)]
await call('guide_check',check)
const part=await h.call('guide_verify',w)
assert.deepEqual(part.criteria.map(x=>x.status),['passed','missing'])
await send('accept W1 C2')
await call('guide_verify',w,'passed')
await send('discuss')
console.log('B: C1 passed, C2 missing, then verified')
if(process.argv.includes('--openspec')){
 const dir=packageRoot('@fission-ai/openspec')
 assert.equal(JSON.parse(readFileSync(join(dir,'package.json'))).version,'2.2.0')
 await send('add 记录列表顺序')
 await send('plan W2')
 const change='notes-order'
 for(const [action,...args] of [
  ['doctor','--version'],['init','init','--tools','dsh','--scope','project','--no-animation'],
  ['create','new','change',change,'--json'],['status','status','--change',change,'--json'],
  ['instructions','instructions','proposal','--change',change,'--json']]){
   run=[process.execPath,join(dir,'bin/openspec.js'),...args]
   await call('guide_openspec',{action,change,workItemId:'W2',artifact:'proposal'})
   console.log('OpenSpec',action,'ok')
 }
 run=[process.execPath,join(dir,'bin/openspec.js'),'validate',change,'--strict']
 const result=await h.call('guide_openspec',{action:'validate',change})
 console.log('empty change validation:',result.status,result.exitCode)
 assert.equal(result.ok,false)
 await send('plan W2')
 await call('guide_openspec',{action:'archive',change,workItemId:'W2'},/GUIDE_ARCHIVE_UNVERIFIED/)
 const folder=join(b,'openspec/changes',change)
 mkdirSync(join(folder,'specs',change),{recursive:true})
 for(const name of ['proposal.md','design.md','tasks.md','specs/notes-order/spec.md'])
   copyFileSync(join(import.meta.dirname,'../教程/练习/变更样本',name),join(folder,name))
 await call('guide_openspec',{action:'validate',change})
 run=[process.execPath,join(dir,'bin/openspec.js'),'instructions','apply','--change',change,'--json']
 assert.equal((await call('guide_openspec',{action:'instructions',change,artifact:'apply'})).data.state,'all_done')
 await call('guide_update',{action:'revise_work_item',payload:{id:'W2',completionCriteria:'规格与列表顺序测试一致',
  acceptanceCriteria:[{id:'C1',method:'user',text:'核对顺序与格式'}]}})
 await send('plan W2')
 await send('accept W2 C1')
 await call('guide_verify',{workItemId:'W2',change},'passed')
 const cli=[process.execPath,join(dir,'bin/openspec.js')]
 run=[[...cli,'instructions','apply','--change',change,'--json'],[...cli,'validate',change,'--strict'],[...cli,'archive',change,'--yes']]
 await call('guide_openspec',{action:'archive',change,workItemId:'W2'})
 assert.ok(!existsSync(folder)&&existsSync(join(b,'openspec/specs',change,'spec.md')))
 console.log('OpenSpec: validated and archived')
}else console.log('OpenSpec skipped: supply --openspec with installed 2.2.0')
assert.equal(tools.size,process.argv.includes('--openspec')?13:12)
console.log('tools:',tools.size)
