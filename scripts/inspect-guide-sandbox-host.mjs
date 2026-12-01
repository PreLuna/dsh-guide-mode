/** Read installed SDK contracts only; do not mount a runner, change ACLs or load a live profile. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const output = resolve(process.argv[2])
mkdirSync(output, { recursive: true })
const host = join(dirname(process.execPath), 'resources/app.asar/dsh/node_modules/@deepseek-ai')
const rows = []
for (const name of ['dsh-sandbox', 'dsh-sandbox-policy', 'dsh-sandbox-local', 'dsh-sandbox-windows-acl', 'dsh-pwsh-sandbox', 'dsh-pwsh-local', 'dsh-subprocess-local']) {
  const root = join(host, name)
  if (!existsSync(join(root, 'package.json'))) { rows.push({ name, available: false }); continue }
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const module = await import(pathToFileURL(join(root, 'lib/index.js')).href)
  const target = join(output, name)
  mkdirSync(target)
  for (const file of ['package.json', 'lib/index.d.ts', 'lib/index.js']) if (existsSync(join(root, file))) {
    writeFileSync(join(target, file.replaceAll('/', '-')), readFileSync(join(root, file)))
  }
  rows.push({ name, available: true, version: manifest.version, exports: Object.keys(module) })
}
writeFileSync(join(output, 'result.json'), JSON.stringify(rows, null, 2) + '\n')
