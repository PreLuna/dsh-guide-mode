/**
 * Isolated rehearsal of the manager's execution chain: page confirm -> worker
 * -> stop Host -> apply install -> restart -> new-Host verification.
 *
 * The profile is a fresh, isolated one (no link: deps). The Host is started as
 * a headless web instance on a fixed port, which start-execution.ps1 recognizes
 * as a "web" launcher and restarts with the same command line after the change.
 *
 * Run with Electron as node:
 *   $env:ELECTRON_RUN_AS_NODE='1'
 *   & '<DSH>\DeepSeek Harness.exe' --expose-internals scripts/validation/rehearse-manager-execution.mjs
 *
 * The desktop profile is never read or written.
 */
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const executable = process.execPath
const root = process.env.DSH_ASAR_ROOT ?? join(dirname(executable), 'resources', 'app.asar', 'dsh')
const requestedOut = resolve(workspace, process.env.GUIDE_MANAGER_DIR ?? 'evidence/manager-execution')
let out = requestedOut
if (existsSync(out)) {
  try { rmSync(out, { recursive: true, force: true }) } catch { out = `${requestedOut}-${Date.now()}` }
}
mkdirSync(out, { recursive: true })
const home = join(out, 'home')
const profile = join(home, 'profiles', 'rehearse')
mkdirSync(profile, { recursive: true })
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const dist = resolve(workspace, process.env.GUIDE_MANAGER_DIST ?? 'dist/1.1.0-4b325cee0660')
const result = { steps: [], status: 'starting' }
const record = (name, value, ok = true) => result.steps.push({ name, ok, value })
const delay = (ms) => new Promise(resolveDelay => setTimeout(resolveDelay, ms))
const freePort = () => new Promise((resolvePort, reject) => {
  const server = createServer()
  server.once('error', reject)
  server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolvePort(port)) })
})

const modules = {
  core: await import(pathToFileURL(join(workspace, 'guide-manager/core.js')).href),
  install: await import(pathToFileURL(join(workspace, 'guide-manager/install.js')).href),
  executor: await import(pathToFileURL(join(workspace, 'guide-manager/helper/apply-install.mjs')).href),
}
const { COMPONENTS, hostStatus } = modules.core
const { createInstallPlan, stageInstall, readCatalog, cacheArtifact, readJson, writeJson } = modules.install
const { officialRuntime } = modules.executor

let hostProcess
let relaunchedPid = null
const stopHost = async (pid) => {
  if (!Number.isSafeInteger(pid)) return
  try { process.kill(pid) } catch {}
}

try {
  // 1. Fresh profile + manager (the page must exist before execution).
  writeFileSync(join(profile, 'package.json'), `${JSON.stringify({
    name: 'dsh-profile-rehearse', private: true, dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
  }, null, 2)}\n`)
  writeFileSync(join(profile, 'cordis.patch.yml'), '[]\n')
  writeFileSync(join(profile, 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')
  const runtime = await officialRuntime()
  const context = { dir: profile, profile: 'rehearse', cwd: profile, installAnchor: join(root, 'node_modules/@deepseek-ai/dsh/package.json') }
  const runPnpm = async (args) => {
    const output = await runtime.run(context, args)
    if (output.exitCode !== 0 || output.timedOut) throw new Error(`pnpm failed: ${output.logPath ?? output.output ?? output.exitCode}`)
  }
  const snapshotManifest = read(join(dist, 'manifest.json'))
  const managerArtifact = snapshotManifest.artifacts.find(item => item.name === '@local/dsh-guide-manager')
  if (!managerArtifact) throw new Error(`manager artifact missing in ${dist}`)
  const managerTgz = join(dist, managerArtifact.file)
  await runPnpm(['add', cacheArtifact(profile, { file: managerTgz, sha256: sha256(managerTgz) }), '--save-exact', '--config.auto-install-peers=false', '--ignore-scripts'])
  const managerManifest = readJson(join(profile, 'package.json'))
  const bundles = managerManifest.dsh?.profile?.bundles ?? []
  if (!bundles.includes('@local/dsh-guide-manager')) {
    managerManifest.dsh = { ...managerManifest.dsh, profile: { ...managerManifest.dsh?.profile, bundles: [...bundles, '@local/dsh-guide-manager'] } }
    await runtime.saveManifest(profile, managerManifest)
  }
  record('profile-and-manager', profile)

  // 2. Release catalog + staged install pending (what the install page stages).
  const manifest = snapshotManifest
  const byPackage = new Map(manifest.artifacts.filter(item => item.name).map(item => [item.name, item]))
  const catalogPath = join(out, 'release-catalog.json')
  writeJson(catalogPath, {
    schema: 1, product: 'dsh-guide-mode',
    components: COMPONENTS.map((definition) => {
      const artifact = byPackage.get(definition.package)
      return { key: definition.key, package: definition.package, version: artifact.version, contract: 1, file: join(dist, artifact.file), sha256: artifact.sha256 }
    }),
  })
  const dshPackage = read(join(root, 'node_modules/@deepseek-ai/dsh/package.json'))
  const cordisPackage = read(join(root, 'node_modules/@deepseek-ai/cordis/package.json'))
  const managerJson = read(join(workspace, 'guide-manager/package.json'))
  const host = hostStatus({ dsh: { version: dshPackage.version, commit: null }, cordis: cordisPackage.version }, managerJson.dshGuide.host)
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
  const plan = createInstallPlan(state, catalog, ['panel', 'goal'])
  if (plan.blockers.length) throw new Error(`install plan blocked: ${plan.blockers.join(',')}`)
  const staged = stageInstall(state, catalog, ['panel', 'goal'], plan.id)
  record('install-pending', { planId: plan.id, entries: plan.entries.map(entry => entry.key) })

  // 3. Boot the isolated Host exactly as start-execution.ps1 recognizes a web launcher.
  const port = await freePort()
  const cli = join(root, 'node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')
  const logs = []
  hostProcess = spawn(executable, ['--expose-internals', cli, '--profile', 'rehearse', '--no-open', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: workspace, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' },
  })
  hostProcess.stdout.on('data', chunk => logs.push(String(chunk)))
  hostProcess.stderr.on('data', chunk => logs.push(String(chunk)))
  let entryUrl
  const firstDeadline = Date.now() + 60000
  while (Date.now() < firstDeadline) {
    const found = logs.join('').match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)
    if (found) { entryUrl = found[0]; break }
    if (hostProcess.exitCode !== null) break
    await delay(250)
  }
  if (!entryUrl) throw new Error(`host did not publish a URL; log tail:\n${logs.join('').slice(-2500)}`)
  record('host-started', { port })

  const login = async (url) => {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(3000) })
    return response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
  }
  const call = async (method, path, body) => {
    const response = await fetch(`${new URL(entryUrl).origin}${path}`, {
      method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    })
    const text = await response.text()
    let parsed
    try { parsed = JSON.parse(text) } catch { parsed = text }
    return { status: response.status, body: parsed }
  }
  let cookie = await login(entryUrl)
  let managerState
  for (let index = 0; index < 60; index += 1) {
    managerState = await call('GET', '/guide-manager/api/state')
    if (managerState.status === 200) break
    await delay(250)
  }
  if (managerState.status !== 200) throw new Error(`manager state unavailable: ${managerState.status}`)
  record('manager-ready', { mode: managerState.body?.value?.manager?.mode ?? null })

  // 4. Execution: plan -> start (worker) -> ack (worker waits for ready.json).
  const executionPlan = await call('POST', '/guide-manager/api/execution/plan', { pendingId: staged.planId })
  if (executionPlan.status !== 200) throw new Error(`execution plan failed: ${executionPlan.status} ${JSON.stringify(executionPlan.body)}`)
  const planId = executionPlan.body?.value?.id
  record('execution-plan', { planId, blockers: executionPlan.body?.value?.blockers ?? null, kind: executionPlan.body?.value?.kind ?? null })

  const started = await call('POST', '/guide-manager/api/execution/start', { planId, confirm: true })
  if (started.status !== 200) throw new Error(`execution start failed: ${started.status} ${JSON.stringify(started.body)}`)
  const taskId = started.body?.value?.taskId
  record('execution-start', { taskId, application: started.body?.value?.application ?? null })

  const ack = await call('POST', '/guide-manager/api/execution/ack', { taskId, confirm: true })
  record('execution-ack', { status: ack.status, application: ack.body?.value?.application ?? null })
  if (ack.status !== 200) throw new Error(`execution ack failed: ${ack.status} ${JSON.stringify(ack.body)}`)

  // 5. Wait for the worker to stop this Host and restart it on the same port.
  const stoppedAt = Date.now()
  while (Date.now() - stoppedAt < 90000) {
    if (hostProcess.exitCode !== null) break
    await delay(250)
  }
  const launcherPath = join(profile, '.guide-manager/launcher.json')
  let relaunched
  const restartDeadline = Date.now() + 90000
  while (Date.now() < restartDeadline) {
    if (existsSync(launcherPath)) {
      const value = read(launcherPath)
      if (Number.isSafeInteger(value.pid) && value.pid !== hostProcess.pid && existsSync(value.stdout)) {
        relaunched = value
        const text = readFileSync(value.stdout, 'utf8')
        if (/token=/.test(text)) break
      }
    }
    await delay(250)
  }
  if (!relaunched) throw new Error('host was not relaunched; inspect the execution log')
  const newUrl = readFileSync(relaunched.stdout, 'utf8').match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)?.[0]
  if (!newUrl) throw new Error(`relaunched host did not publish a URL; stdout: ${readFileSync(relaunched.stdout, 'utf8').slice(-2000)}`)
  entryUrl = newUrl
  cookie = await login(entryUrl)
  relaunchedPid = relaunched.pid
  record('host-restarted', { pid: relaunched.pid, port: relaunched.port })

  // 6. New-Host verification: execution task must become completed.
  let final
  const verifyDeadline = Date.now() + 60000
  while (Date.now() < verifyDeadline) {
    const state = await call('GET', '/guide-manager/api/state')
    if (state.status === 200) {
      const value = state.body?.value
      writeFileSync(join(out, 'manager-state-final.json'), `${JSON.stringify(value, null, 2)}\n`)
      final = {
        manager: value?.manager?.mode ?? null,
        installation: value?.installation?.verification ?? null,
        execution: value?.execution?.task ? { status: value.execution.task.status, error: value.execution.task.error ?? null } : null,
        components: (value?.components ?? []).map(item => `${item.key ?? item.component ?? '?'}:${item.status}:exp=${item.expectedVersion ?? '?'}:inst=${item.version ?? '?'}`),
      }
      if (['completed', 'failed'].includes(final.execution?.status)) break
    }
    await delay(500)
  }
  record('verification', final ?? null, final?.execution?.status === 'completed')
  record('profile-after', {
    pendingLeft: existsSync(join(profile, '.guide-manager/install-pending.json')),
    receipt: readJson(join(profile, '.guide-manager/install-result.json')).status,
    installed: Object.keys(readJson(join(profile, 'package.json')).dependencies ?? {}),
  })
  result.status = final?.execution?.status === 'completed' ? 'passed' : 'failed'
  await stopHost(relaunched.pid)
  relaunchedPid = null
} catch (error) {
  result.status = 'failed'
  result.error = String(error?.stack ?? error)
} finally {
  if (hostProcess) { try { hostProcess.kill('SIGTERM') } catch {} }
  if (relaunchedPid !== null) await stopHost(relaunchedPid)
  writeFileSync(join(out, 'result.json'), `${JSON.stringify(result, null, 2)}\n`)
  console.log(JSON.stringify({ status: result.status, steps: result.steps.map(item => ({ name: item.name, ok: item.ok })) }, null, 2))
  if (result.status !== 'passed') process.exitCode = 1
}
