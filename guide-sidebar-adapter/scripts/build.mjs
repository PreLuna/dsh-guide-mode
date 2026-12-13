// The client half is generated from our own sources: client.entry.js plus the
// pure registry/facade code in core.js. Upstream better-sidebar stays a runtime
// dependency; no upstream code is copied. `--check` fails when client.js is
// stale, so the loadable bundle can never drift from the reviewed sources.
import { readFileSync, writeFileSync } from 'node:fs'

const core = readFileSync(new URL('../core.js', import.meta.url), 'utf8').replace(/^export /gm, '')
const entry = readFileSync(new URL('../client.entry.js', import.meta.url), 'utf8')
if (!entry.includes('/* OWN_CORE */')) throw new Error('Missing own-code insertion point')
const expected = entry.replace('/* OWN_CORE */', core)
const target = new URL('../client.js', import.meta.url)
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== expected) throw new Error('Generated sidebar client is stale; run node guide-sidebar-adapter/scripts/build.mjs')
  console.log('Generated sidebar client matches own sources')
} else {
  writeFileSync(target, expected)
  console.log('Built sidebar client from own sources; no upstream code included')
}
