/**
 * Isolated rehearsal of the manager's cold first-install chain.
 *
 * Mirrors what the manager page does: build a release catalog from a dist
 * snapshot, plan -> stage install-pending.json, run the real executor
 * (guide-manager/helper/apply-install.mjs, official pnpm), then start a fresh
 * isolated Host on the resulting profile and read the manager/panel state as
 * the "restart verification" step.
 *
 * Run with Electron as node:
 *   $env:ELECTRON_RUN_AS_NODE='1'
 *   & '<DSH>\DeepSeek Harness.exe' --expose-internals scripts/validation/rehearse-manager-install.mjs
 *
 * Safety: everything lives under GUIDE_MANAGER_DIR; the desktop profile is never
 * read or written. Link deps are not involved (fresh profile).
 */
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const executable = process.execPath
const root = process.env.DSH_ASAR_ROOT ?? join(dirname(executable), 'resources', 'app.asar', 'dsh')
const out = resolve(workspace, process.env.GUIDE_MANAGER_DIR ?? 'evidence/manager-rehearsal')
if (existsSync(out)) rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const home = join(out, 'home')
const profile = join(home, 'profiles', 'rehearse')
mkdirSync(profile, { recursive: true })

const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const dist = resolve(workspace, process.env.GUIDE_MANAGER_DIST ?? 'dist/1.1.0-4b325cee0660')
const result = { steps: [], status: 'starting' }
const step = async (name, fn) => {
  try {
    const value = await fn()
    result.steps.push({ name, ok: true, value })
    return value
  } catch (error) {
    result.steps.push({ name, ok: false, error: String(error?.stack ?? error) })
    result.status = 'failed'
    throw error
  }
}

const { COMPONENTS, hostStatus } = await import(pathToFileURL(join(workspace, 'guide-manager/core.js')).href)
const { createInstallPlan, stageInstall, readCatalog, cacheArtifact, readJson, writeJson } = await import(pathToFileURL(join(workspace, 'guide-manager/install.js')).href)
const { applyInstall, officialRuntime } = await import(pathToFileURL(join(workspace, 'guide-manager/helper/apply-install.mjs')).href)

try {
  // 1. Profile bootstrap (what DSH creates on first use).
  writeFileSync(join(profile, 'package.json'), `${JSON.stringify({
    name: 'dsh-profile-rehearse', private: true, dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
  }, null, 2)}\n`)
  writeFileSync(join(profile, 'cordis.patch.yml'), '[]\n')
  writeFileSync(join(profile, 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')
  result.steps.push({ name: 'profile-bootstrap', ok: true, value: profile })

  const runtime = await officialRuntime()
  const context = (name) => ({ dir: profile, profile: name, cwd: profile, installAnchor: join(root, 'node_modules/@deepseek-ai/dsh/package.json') })
  const runPnpm = async (args) => {
    const output = await runtime.run(context('rehearse'), args)
    if (output.exitCode !== 0 || output.timedOut) throw new Error(`pnpm failed: ${output.logPath ?? output.output ?? output.exitCode}`)
    return output
  }

  // 2. Install the manager itself first (the page must exist before components).
  const snapshotManifest = read(join(dist, 'manifest.json'))
  const managerArtifact = snapshotManifest.artifacts.find(item => item.name === '@local/dsh-guide-manager')
  if (!managerArtifact) throw new Error(`manager artifact missing in ${dist}`)
  const managerTgz = join(dist, managerArtifact.file)
  if (!existsSync(managerTgz)) throw new Error(`manager tgz missing: ${managerTgz}`)
  await runPnpm(['add', cacheArtifact(profile, { file: managerTgz, sha256: sha256(managerTgz) }), '--save-exact', '--config.auto-install-peers=false', '--ignore-scripts'])
  const managerManifest = readJson(join(profile, 'package.json'))
  const managerBundles = managerManifest.dsh?.profile?.bundles ?? []
  if (!managerBundles.includes('@local/dsh-guide-manager')) {
    managerManifest.dsh = { ...managerManifest.dsh, profile: { ...managerManifest.dsh?.profile, bundles: [...managerBundles, '@local/dsh-guide-manager'] } }
    await runtime.saveManifest(profile, managerManifest)
  }
  result.steps.push({ name: 'manager-installed', ok: true, value: readJson(join(profile, 'package.json')).dependencies['@local/dsh-guide-manager'] })

  // 3. Release catalog from the dist snapshot (6 installable components).
  const manifest = snapshotManifest
  const byPackage = new Map(manifest.artifacts.filter(item => item.name).map(item => [item.name, item]))
  const components = COMPONENTS.map((definition) => {
    const artifact = byPackage.get(definition.package)
    if (!artifact) throw new Error(`missing artifact for ${definition.package}`)
    return {
      key: definition.key, package: definition.package, version: artifact.version, contract: 1,
      file: join(dist, artifact.file), sha256: artifact.sha256,
    }
  })
  const catalogPath = join(out, 'release-catalog.json')
  writeJson(catalogPath, { schema: 1, product: 'dsh-guide-mode', components })

  // 4. Host state as the page would compute it.
  const dshPackage = read(join(root, 'node_modules/@deepseek-ai/dsh/package.json'))
  const cordisPackage = read(join(root, 'node_modules/@deepseek-ai/cordis/package.json'))
  const managerManifestJson = read(join(workspace, 'guide-manager/package.json'))
  const host = hostStatus({ dsh: { version: dshPackage.version, commit: null }, cordis: cordisPackage.version }, managerManifestJson.dshGuide.host)
  const catalog = readCatalog(catalogPath)
  const state = {
    profile: { dir: profile, name: 'rehearse', installAnchor: join(root, 'node_modules/@deepseek-ai/dsh/package.json') },
    pending: { present: false },
    host,
    skills: { status: 'ready' },
    components: COMPONENTS.map((definition) => ({
      key: definition.key, expectedVersion: catalog.catalog.components.find(item => item.key === definition.key).version,
      expectedContract: 1, installed: false, version: null, enabled: false, contract: null,
    })),
  }
  result.steps.push({ name: 'host-state', ok: true, value: { dsh: dshPackage.version, cordis: cordisPackage.version, verified: host.verified } })

  // 5. Plan -> stage -> real executor (the chain the page triggers).
  const plan = await step('plan', async () => {
    const value = createInstallPlan(state, catalog, ['panel', 'goal'])
    if (value.blockers.length) throw new Error(`blocked: ${value.blockers.join(',')}`)
    return { id: value.id, entries: value.entries.map(entry => `${entry.key}:${entry.action}`), warnings: value.warnings }
  })
  const staged = await step('stage', async () => stageInstall(state, catalog, ['panel', 'goal'], plan.id))
  const receipt = await step('apply-install', async () => {
    const value = await applyInstall(staged.pendingPath, runtime)
    if (value.status !== 'installed-awaiting-restart') throw new Error(`receipt status ${value.status}: ${value.error ?? ''}`)
    return { status: value.status, planId: value.planId, backup: value.backup }
  })
  const after = readJson(join(profile, 'package.json'))
  result.steps.push({
    name: 'installed-profile',
    ok: true,
    value: {
      dependencies: Object.fromEntries(Object.entries(after.dependencies ?? {}).map(([name, spec]) => [name, spec.startsWith('file:') ? 'file:…' : spec])),
      bundles: after.dsh?.profile?.bundles ?? [],
      pendingLeft: existsSync(join(profile, '.guide-manager', 'install-pending.json')),
      receipt: readJson(join(profile, '.guide-manager', 'install-result.json')).status,
    },
  })

  // 6. Restart verification: boot a fresh isolated Host on this profile.
  const logs = []
  const hostProcess = spawn(executable, ['--expose-internals', join(root, 'node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js'),
    '--profile', 'rehearse', '--no-open', '--host', '127.0.0.1', '--port', '0'], {
    cwd: workspace, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' },
  })
  hostProcess.stdout.on('data', chunk => logs.push(String(chunk)))
  hostProcess.stderr.on('data', chunk => logs.push(String(chunk)))
  const deadline = Date.now() + 60000
  let entryUrl
  while (Date.now() < deadline) {
    const found = logs.join('').match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)
    if (found) { entryUrl = found[0]; break }
    if (hostProcess.exitCode !== null) break
    await new Promise(resolveDelay => setTimeout(resolveDelay, 250))
  }
  if (!entryUrl) throw new Error(`host did not publish a URL; log tail:\n${logs.join('').slice(-2500)}`)
  const login = await fetch(entryUrl, { redirect: 'manual', signal: AbortSignal.timeout(3000) })
  const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
  const base = new URL(entryUrl).origin
  const post = async (path, body) => {
    const response = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(8000) })
    const text = await response.text()
    try { return { status: response.status, body: JSON.parse(text) } } catch { return { status: response.status, body: text } }
  }
  const get = async (path) => {
    const response = await fetch(`${base}${path}`, { headers: { cookie }, signal: AbortSignal.timeout(8000) })
    const text = await response.text()
    try { return { status: response.status, body: JSON.parse(text) } } catch { return { status: response.status, body: text } }
  }
  let managerState
  for (let index = 0; index < 40; index += 1) {
    managerState = await get('/guide-manager/api/state')
    if (managerState.status === 200) break
    await new Promise(resolveDelay => setTimeout(resolveDelay, 250))
  }
  const managerValue = managerState.body?.value ?? managerState.body?.data ?? managerState.body
  const panelState = await post('/guide/api/state', {})
  result.steps.push({
    name: 'restart-verification',
    ok: true,
    value: {
      managerStatus: managerState.status,
      managerMode: managerValue?.manager?.mode ?? null,
      host: managerValue?.host ?? null,
      components: (managerValue?.components ?? []).map(item => ({ key: item.component ?? item.key, status: item.status, version: item.version })),
      warnings: managerValue?.warnings ?? null,
      panelCompat: panelState.body?.value?.panelCompat?.mode ?? panelState.body?.panelCompat?.mode ?? null,
    },
  })
  hostProcess.kill('SIGTERM')
  await Promise.race([new Promise(resolveExit => hostProcess.once('exit', resolveExit)), new Promise(resolveDelay => setTimeout(resolveDelay, 3000))])
  if (hostProcess.exitCode === null) hostProcess.kill('SIGKILL')
  writeFileSync(join(out, 'host.log'), logs.join('').replace(/([?&]token=)[^\s"'<>]+/g, '$1[redacted]'))
  result.status = 'passed'
} catch (error) {
  result.status = 'failed'
  result.error = String(error?.stack ?? error)
} finally {
  writeFileSync(join(out, 'result.json'), `${JSON.stringify(result, null, 2)}\n`)
  console.log(JSON.stringify({ status: result.status, steps: result.steps.map(item => ({ name: item.name, ok: item.ok })) }, null, 2))
  if (result.status !== 'passed') process.exitCode = 1
}
