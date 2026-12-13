/**
 * Keep the preset-bundled copy of the pure core identical to the canonical
 * `guide-engine/core` source.
 *
 * The preset package must be self-contained (profile installs do not resolve a
 * sibling `@local/dsh-guide-engine`), so the adapter imports `guide-preset/engine`.
 * `--check` fails on drift and is run by the repository test suite.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'guide-engine', 'core')
const target = join(root, 'guide-preset', 'engine')
const check = process.argv.includes('--check')

function filesOf(directory) {
  if (!existsSync(directory)) return []
  return readdirSync(directory).filter((name) => name.endsWith('.js')).sort()
}

const sourceFiles = filesOf(source)
const targetFiles = filesOf(target)
const problems = []
for (const name of sourceFiles) {
  const expected = readFileSync(join(source, name))
  const actualPath = join(target, name)
  if (!existsSync(actualPath)) {
    problems.push(`missing guide-preset/engine/${name}`)
    continue
  }
  if (!expected.equals(readFileSync(actualPath))) problems.push(`drifted guide-preset/engine/${name}`)
}
for (const name of targetFiles) {
  if (!sourceFiles.includes(name)) problems.push(`extra guide-preset/engine/${name}`)
}

if (check) {
  if (problems.length > 0) {
    console.error(`guide engine copy is out of sync:\n${problems.join('\n')}\nRun: node scripts/sync-guide-engine.mjs`)
    process.exitCode = 1
  } else {
    console.log(`guide-preset/engine matches guide-engine/core (${sourceFiles.length} files)`)
  }
} else {
  mkdirSync(target, { recursive: true })
  for (const name of targetFiles) if (!sourceFiles.includes(name)) rmSync(join(target, name))
  for (const name of sourceFiles) writeFileSync(join(target, name), readFileSync(join(source, name)))
  console.log(`synced guide-preset/engine (${sourceFiles.length} files)`)
}
