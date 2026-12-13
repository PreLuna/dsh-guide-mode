// 在临时目录创建新副本。只复制指定文件，不改原项目，不连接远程仓库。
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

export function prepare() {
  const root = mkdtempSync(join(tmpdir(), 'guide-lab-'))
  const dirs = ['A-命令','B-工具','C-迁移'].map(name=>join(root,name))
  const [a,b,c] = dirs
  for(const cwd of [a,b]){
    for(const sub of ['src','test']) mkdirSync(join(cwd,sub),{recursive:true})
    for(const file of ['package.json','src/notes.js','test/notes.test.mjs'])
      copyFileSync(join(import.meta.dirname,'起点',file),join(cwd,file))
  }
  mkdirSync(join(c,'.guide'),{recursive:true})
  copyFileSync(join(import.meta.dirname,'旧版简报.md'),join(c,'.guide','PROJECT.md'))
  writeFileSync(join(b,'.gitignore'),'.guide/\nnode_modules/\n')
  const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k)))
  const git = (...args) => execFileSync('git',args,{cwd:b,env,windowsHide:true,stdio:'pipe'})
  git('init','--quiet')
  git('add','--','.gitignore','src/notes.js','test/notes.test.mjs','package.json')
  git('-c','user.name=Guide Lab','-c','user.email=lab@localhost','-c','commit.gpgsign=false','-c','core.hooksPath=disabled-hooks','commit','-qm','initial notes')
  appendFileSync(join(b,'src/notes.js'),'\n// 试读：保留输入顺序\n')
  return dirs
}
if(import.meta.main) {
  console.log('请在 DSH 中分别打开以下目录。重跑将创建新副本。')
  for(const dir of prepare()) console.log(dir)
}
