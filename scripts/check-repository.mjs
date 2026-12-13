import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root }).toString().split('\0').filter(Boolean)
const forbidden = /(^|\/)(node_modules|__pycache__|isolated-home|\.dsh)(\/|$)|^(evidence|better-sidebar-fork|dist|\.guide|\.local-archive|\.scratch|\.dsh-pilot|教程示例)\/|(^|\/)\.env($|\.)|\.(pyc|tgz|zip)$/
const errors = []
for (const name of [...new Set(files)]) {
  const path = resolve(root, name)
  if (!existsSync(path)) continue // A tracked file pending deletion is absent from the proposed tree.
  if (forbidden.test(name)) errors.push(`Excluded artifact in repository: ${name}`)
  if (!name.endsWith('.md')) continue
  const text = readFileSync(path, 'utf8')
  for (const [, link] of text.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^[a-z]+:\/\//i.test(link) || link.startsWith('#')) continue
    const local = link.split('#')[0]
    const target = resolve(dirname(path), local)
    const within = relative(root, target)
    // Original evidence stays on the maintainer's machine and is intentionally not in Git.
    if (within === 'evidence' || within.startsWith(`evidence${sep}`)) continue
    if (!existsSync(target)) errors.push(`Missing Markdown target in ${name}: ${link}`)
  }
}
const book = readFileSync(resolve(root,'教程/阅读版.html'), 'utf8')
const names = new Set(files.filter(name => existsSync(resolve(root, name))))
const ids = [...book.matchAll(/ id="([^"]+)"/g)].map(match => match[1])
for(const [,url] of book.matchAll(/(?:href|src)="([^"]+)"/g)){
  if(url.startsWith('#')){
    if(ids.filter(id => id === decodeURIComponent(url.slice(1))).length !== 1) errors.push('Invalid tutorial anchor: '+url)
    continue
  }
  const target = relative(root, resolve(root, '教程', decodeURIComponent(url.split('#')[0]))).split(sep).join('/')
  if(!names.has(target) && ![...names].some(name => name.startsWith(target+'/'))) errors.push('Missing tutorial resource: '+url)
}
for(const name of ['教程/README.md','教程/阅读版.html','教程/练习/准备实验.mjs']){
  if(!names.has(name)) errors.push('Missing tutorial entry: '+name)
}
if (errors.length) throw Error(errors.join('\n'))
console.log('Repository boundaries and current Markdown links passed; local evidence is excluded.')
