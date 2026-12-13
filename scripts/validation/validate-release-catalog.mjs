/**
 * Validate a manager release directory: release-catalog.json (schema 1),
 * manager-catalog.json (schema 3) and the matching pack snapshot manifest.
 *
 * Usage: node scripts/validation/validate-release-catalog.mjs <release-dir> [snapshot-dir]
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readCatalog } from '../../guide-manager/install.js'
import { readManagerCatalog } from '../../guide-manager/maintenance.js'

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const [releaseDir, snapshotDir] = process.argv.slice(2)
if (!releaseDir) throw new Error('usage: node scripts/validation/validate-release-catalog.mjs <release-dir> [snapshot-dir]')
const dir = resolve(releaseDir)
const host = JSON.parse(readFileSync(resolve(workspace, 'guide-manager/package.json'), 'utf8')).dshGuide.host
const { catalog, hash } = readCatalog(`${dir}/release-catalog.json`)
const manager = readManagerCatalog(`${dir}/manager-catalog.json`, host)
const result = {
  catalogHash: hash,
  release: catalog.release,
  components: catalog.components.map((item) => ({ key: item.key, version: item.version, contract: item.contract })),
  manager: manager.catalog.artifacts.map((item) => ({ package: item.package, version: item.version })),
}
if (snapshotDir) {
  const snapshot = JSON.parse(readFileSync(resolve(snapshotDir, 'manifest.json'), 'utf8'))
  result.snapshot = snapshot.artifacts.filter((item) => item.name).map((item) => ({ name: item.name, version: item.version }))
}
console.log(JSON.stringify(result, null, 2))
