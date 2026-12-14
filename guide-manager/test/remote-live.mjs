/** Opt-in actual GitHub read acceptance; never publishes or uses a live profile. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRemoteManager } from '../remote.js'
import { COMPONENTS } from '../core.js'
import { fingerprint, profileSnapshot, readJson, writeJson } from '../install.js'
const output = resolve(process.argv[2] ?? '')
if (!process.argv[2] || existsSync(output)) throw Error('new-output-directory-required')
const publicSource = process.argv.includes('--public')
if (!publicSource && !process.env.DSH_GUIDE_GITHUB_TOKEN) throw Error('read-credential-required')
mkdirSync(output, { recursive: true })
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const managerRoot = join(root, 'guide-manager')
const { host, components: expected } = readJson(join(managerRoot, 'package.json')).dshGuide
const sourceConfig = { schema: 1, provider: 'github', owner: 'PreLuna', repo: 'dsh-guide-mode', channel: 'stable', tokenEnv: 'DSH_GUIDE_GITHUB_TOKEN' }
if (publicSource) sourceConfig.access = 'public'
const profile = { dir: join(output, 'profile'), name: 'remote-read', installAnchor: 'isolated-not-executed' }
writeJson(join(profile.dir, 'package.json'), { private: true, dependencies: {}, dsh: { profile: { bundles: [] } } })
const state = {
  profile, pending: { present: false },
  host: { verified: true, dsh: { match: true }, cordis: { match: true }, betterSidebar: { match: true }, artifacts: { verified: true } },
  // Use the manager's independent requirements, never the downloaded catalog as its own oracle.
  components: COMPONENTS.map((c) => {
    const spec = expected[c.package]
    assert.equal(spec?.component, c.key, `missing or mismatched manager component: ${c.package}`)
    return { ...c, installed: false, version: null, expectedVersion: spec.version, expectedContract: spec.contract }
  }),
}
const calls = [], assertions = []
const fetchImpl = async (address, options) => {
  const url = new URL(address)
  if (url.hostname !== 'api.github.com') assert.equal(options.headers.Authorization, undefined)
  const response = await fetch(address, options)
  calls.push({ host: url.hostname, path: ['api.github.com', 'github.com'].includes(url.hostname) ? url.pathname : '(asset-cdn)', status: response.status, authorization: Boolean(options.headers.Authorization) })
  return response
}
const remote = createRemoteManager({ profile, sourceConfig, host, managerRoot, fetchImpl, ...(publicSource ? { env: {} } : {}) })
const assetCalls = () => calls.filter((c) => publicSource ? c.path.endsWith('.tgz') : /\/releases\/assets\//.test(c.path)).length
const before = profileSnapshot(profile.dir)
const resultPath = join(output, 'result.json')
try {
  const job = remote.check()
  assert.throws(() => remote.check(), /source-busy/)
  const checked = await remote.wait(job.taskId)
  assert.equal(checked.status, 'ready', JSON.stringify(checked))
  assert.equal(checked.result.available, true)
  const snapshotId = checked.result.snapshotId
  assert.equal(assetCalls(), publicSource ? 0 : 1)
  assertions.push('actual stable metadata check downloads no packages; concurrent checks refused')
  const ready = await remote.wait(remote.prepare({ kind: 'install', snapshotId, components: ['goal'] }, state).taskId)
  assert.equal(ready.status, 'ready', JSON.stringify(ready))
  assert.equal(ready.progress.total, 1)
  if (publicSource) assert.equal(assetCalls(), 1)
  const plan = remote.plan(ready.id, state)
  if (plan.blockers.length) console.error('Install plan blocked:', plan.blockers)
  assert.deepEqual(plan.blockers, [])
  assert.deepEqual(plan.entries.map((e) => e.key), ['goal'])
  assert.deepEqual(profileSnapshot(profile.dir), before)
  assertions.push('actual goal asset passes length/SHA/tar checks and creates an exact offline plan without changing profile files')
  const downloads = assetCalls()
  const again = await remote.wait(remote.prepare({ kind: 'install', snapshotId, components: ['goal'] }, state).taskId)
  assert.equal(again.status, 'ready')
  assert.equal(assetCalls(), downloads)
  assert.equal(remote.view().catalog.snapshotId, snapshotId)
  assertions.push('verified cache reused with no new asset download; persistent task and catalog can be read')
  const workspacePath = join(profile.dir, 'pnpm-workspace.yaml')
  writeJson(workspacePath, { drift: true })
  assert.throws(() => remote.plan(again.id, state), /source-preparation-stale/)
  unlinkSync(workspacePath)
  assert.equal(fingerprint(profileSnapshot(profile.dir)), fingerprint(before))
  assertions.push('profile drift invalidates the prepared plan')
  const failures = []
  for (const [name, token] of publicSource ? [] : [['absent', undefined], ['invalid', 'invalid-live-acceptance-credential']]) {
    const deniedProfile = { ...profile, dir: join(output, name) }
    writeJson(join(deniedProfile.dir, 'package.json'), { private: true, dependencies: {} })
    const denied = createRemoteManager({ profile: deniedProfile, sourceConfig, host, managerRoot, fetchImpl, env: { DSH_GUIDE_GITHUB_TOKEN: token } })
    const task = await denied.wait(denied.check().taskId)
    assert.equal(task.status, 'failed')
    assert.match(task.error, /^github-http-(401|403|404)$/)
    failures.push({ credential: name, error: task.error })
  }
  if (publicSource) {
    assert.ok(calls.every((c) => !c.authorization && c.host !== 'api.github.com'))
    assertions.push('all actual public requests are anonymous and none uses the REST API')
  } else assertions.push('actual absent/invalid private credentials fail explicitly; CDN requests never receive Authorization')
  writeJson(resultPath, { status: 'passed', access: publicSource ? 'public-anonymous' : 'private-authenticated', repository: sourceConfig.owner + '/' + sourceConfig.repo, release: checked.result.release, snapshotId, assertions, failures, calls, profileUnchanged: true, remoteWrites: 0 })
  console.log(JSON.stringify({ status: 'passed', assertions: assertions.length, output }))
} catch (error) {
  writeJson(resultPath, { status: 'failed', error: /^([a-z0-9-]+)$/.test(error.message) ? error.message : 'assertion-failed', assertions, calls })
  console.error('live-source-acceptance-failed; inspect retained result')
  process.exitCode = 1
} finally { remote.dispose() }
