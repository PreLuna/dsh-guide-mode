import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
// `npm test` exports npm_execpath; a direct `node scripts/test.mjs` does not.
// The release/remote tests need an npm CLI to pack, so fall back to the npm
// shipped with the running Node instead of failing five suites with
// "run-through-npm".
if(!process.env.npm_execpath){
  const npmCli=[join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js'),
    join(dirname(process.execPath),'..','lib','node_modules','npm','bin','npm-cli.js')].find(path=>existsSync(path))
  if(npmCli)process.env.npm_execpath=npmCli
}
// Historical (0.2.1-era) paths kept for reference only; see each file header.
// The retired better-sidebar facade and its generated client are no longer
// injected or loaded, so their suites and the generated-client --check are not
// part of the run. Delete this exclusion only together with the code.
const historical=new Set([
  'guide-sidebar-adapter/test/core.test.mjs',
  'guide-sidebar-adapter/test/generated-client.test.mjs',
  'guide-sidebar-adapter/test/official-consumers.test.mjs',
  'guide-panel/test/projection-runtime.test.mjs',
])
const paths=['scripts/sync-guide-engine.mjs --check']
for(const dir of ['guide-panel','guide-admission','guide-goal-adapter','guide-sidebar-adapter','guide-manager'])for(const name of readdirSync(resolve(root,dir,'test'))){
  if(!name.endsWith('.test.mjs'))continue
  const path=`${dir}/test/${name}`
  if(historical.has(path))continue
  paths.push(path)
}
for(const name of (existsSync(resolve(root,'guide-preset','test'))?readdirSync(resolve(root,'guide-preset','test')):[])){
  if(name.endsWith('.test.mjs'))paths.push(`guide-preset/test/${name}`)
}
for(const name of (existsSync(resolve(root,'guide-engine','test'))?readdirSync(resolve(root,'guide-engine','test')):[])){
  if(name.endsWith('.test.mjs'))paths.push(`guide-engine/test/${name}`)
}
const results=await Promise.all(paths.map(path=>new Promise(resolveResult=>{
  const child=spawn(process.execPath,path.split(' '),{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']})
  let output='';child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>output+=c)
  child.on('error',error=>resolveResult({path,passed:false,output:String(error)}))
  child.on('exit',code=>resolveResult({path,passed:code===0,output}))
})))
for(const result of results)console.log(JSON.stringify(result))
if(process.env.GUIDE_TEST_RESULTS)writeFileSync(process.env.GUIDE_TEST_RESULTS,JSON.stringify(results,null,2)+'\n')
if(results.some(result=>!result.passed))process.exitCode=1
