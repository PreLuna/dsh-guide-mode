/** Bootstrap pinned BMAD assets and update the external guide skill after cold install. */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

const [profileArg, homeArg, outputArg] = process.argv.slice(2)
if (!profileArg || !homeArg || !outputArg) throw new Error('profile, DSH home and fresh receipt directory required')
const profile = resolve(profileArg), home = resolve(homeArg), output = resolve(outputArg)
if (existsSync(output)) throw new Error('Use a new receipt directory; preserve previous backups')
mkdirSync(output, { recursive: true })
const backup = join(output, 'before'); mkdirSync(backup)
const resultFile = join(output, 'result.json')
const skillFile = join(home, 'skills/guide/SKILL.md'), bmadHome = join(home, 'bmad-method')
try {
  if (existsSync(skillFile)) cpSync(skillFile, join(backup, 'guide-SKILL.md'))
  if (existsSync(bmadHome)) cpSync(bmadHome, join(backup, 'bmad-method'), { recursive: true })
  const bmad = await import(pathToFileURL(join(profile, 'node_modules/dsh-bmad-method/lib/bmad.js')).href)
  const bootstrap = await bmad.ensureInstalled({ bmadHome, language: '简体中文', outputFolder: '_bmad-output' })
  if (!bootstrap.installed) throw new Error(`BMAD bootstrap did not finish: ${JSON.stringify(bootstrap)}`)
  const source = join(profile, 'node_modules/@local/dsh-guide-preset/skill/SKILL.md')
  mkdirSync(dirname(skillFile), { recursive: true })
  cpSync(source, skillFile)
  const result = { status: 'prepared-awaiting-restart', profile, home, backup, skillFile,
    guideSkillSha256: createHash('sha256').update(readFileSync(skillFile)).digest('hex'), bootstrap }
  writeFileSync(resultFile, JSON.stringify(result, null, 2) + '\n')
} catch (error) {
  if (existsSync(join(backup, 'guide-SKILL.md'))) cpSync(join(backup, 'guide-SKILL.md'), skillFile)
  writeFileSync(resultFile, JSON.stringify({ status: 'failed', error: String(error.stack ?? error), backup }, null, 2))
  throw error
}
