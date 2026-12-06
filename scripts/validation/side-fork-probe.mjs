/**
 * D02 companion-session runtime probe — ordinary-fork proxy on the installed Host.
 *
 * The installed DSH is 0.2.2-rc.5. Its shipped `session.fork` contract has no
 * `origin` field and its Session header only knows `origin: 'subagent'`; the
 * experimental sidechat package is also absent. The fixed 0.2.3-alpha.3 commit
 * D02 is written against has `origin: 'side'` and sidechat. Therefore this probe:
 *
 *   1. records the version boundary at runtime: one gateway `session.fork`
 *      call WITH `origin: 'side'` is attempted and its raw rejection is kept;
 *   2. runs the required observations on the closest available path, an
 *      ordinary `session.fork` WITHOUT `origin` (explicitly labelled proxy),
 *      to verify ordinary-Session task semantics: parent catalog/descendants
 *      exclude the fork, `waitForTreeWork(parent)` returns fast while the fork
 *      runs, no `subagent-settled` notification is produced, the child inherits
 *      the parent preset, and a second Host cold-resumes the child on prompt;
 *   3. never calls an external model: the fixture registers a deterministic
 *      adapter and no title-LLM row is mounted.
 *
 * It launches only an isolated Host: temporary DSH_HOME, profile and workspace
 * under the OS temp dir, the desktop profile is never read or written, and only
 * the PIDs this script starts are stopped. Tokens are redacted from host.log;
 * temp/workspace paths are replaced before anything is written to evidence.
 *
 * Usage:
 *   node scripts/validation/side-fork-probe.mjs [--no-phase2] [--keep-temp]
 *        [--desktop <DeepSeek Harness.exe>] [--output-dir <dir>]
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'

const here = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(here, '../..')
const cliArgs = process.argv.slice(2)
const flag = name => cliArgs.includes(name)
const option = name => {
  const at = cliArgs.indexOf(name)
  if (at < 0) return undefined
  const value = cliArgs[at + 1]
  if (value === undefined || value.startsWith('--')) throw new Error(`${name} requires a value`)
  return value
}
if (flag('--help')) {
  console.log('node scripts/validation/side-fork-probe.mjs [--no-phase2] [--keep-temp] [--desktop <exe>] [--output-dir <dir>]')
  console.log('Runs one isolated Host for phase 1 (ordinary-fork proxy) and, unless --no-phase2, a second Host for cold resume.')
  process.exit(0)
}
const phase2Enabled = !flag('--no-phase2')
const keepTemp = flag('--keep-temp')
const evidenceDir = resolve(workspaceRoot, option('--output-dir') ?? 'evidence/d02-probe-20261205')
const fixturePath = join(here, 'side-fork-fixture.mjs').replaceAll('\\', '/')

const executable = resolve(option('--desktop') ?? process.env.DSH_ELECTRON
  ?? join(process.env.LOCALAPPDATA ?? '', 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe'))
if (!existsSync(executable)) throw new Error(`Desktop executable not found: ${executable}`)
const cli = join(dirname(executable), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js')
const runtimeRoot = join(dirname(executable), 'resources', 'app.asar', 'dsh')

mkdirSync(evidenceDir, { recursive: true })
const tempRoot = mkdtempSync(join(tmpdir(), 'd02-side-fork-'))
const home = join(tempRoot, 'home')
const workspace = join(tempRoot, 'workspace')
const profile = join(home, 'profiles', 'd02')
mkdirSync(profile, { recursive: true })
mkdirSync(workspace, { recursive: true })

const profileManifest = {
  name: 'd02-side-fork-probe',
  private: true,
  dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
}
writeFileSync(join(profile, 'package.json'), `${JSON.stringify(profileManifest, null, 2)}\n`)
writeFileSync(join(profile, 'cordis.yml'), '[]\n')
writeFileSync(join(profile, 'cordis.patch.yml'), `${JSON.stringify([
  // Keep the isolated Host model-only-deterministic: the first-prompt title
  // provider would otherwise resolve the default commercial route.
  { id: 'session-title-llm', disabled: true },
  { insert: [{ id: 'd02-side-fork-fixture', name: fixturePath }] },
], null, 2)}\n`)

const sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms))

// ── installed-source / runtime boundary, read through the shipped Electron ──

function runElectronNode(script, args = []) {
  const result = spawnSync(executable, ['-e', script, ...args], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  })
  if (result.status !== 0) throw new Error(`Electron-as-Node failed (${String(result.status)}): ${result.stderr ?? ''}`)
  const text = String(result.stdout ?? '').trim()
  const line = text.split(/\r?\n/).filter(Boolean).at(-1)
  return JSON.parse(line)
}

function inspectInstalledRuntime() {
  const script = `
const fs = require('node:fs')
const path = require('node:path')
const base = process.argv[1].replace(/\\\\/g, '/')
const packages = base + '/node_modules/@deepseek-ai'
const readText = file => { try { return fs.readFileSync(file, 'utf8') } catch { return null } }
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const runtime = readJson(base + '/package.json')
const names = fs.readdirSync(packages)
const controllerTypes = readText(packages + '/dsh-api-session-controller/src/types.ts')
const clientFace = readText(packages + '/dsh-api-session-controller/src/client/contract/sessions.ts')
const sessionTypes = readText(packages + '/dsh-session/src/types.ts')
const block = (text, pattern) => { const match = text === null ? null : text.match(pattern); return match === null ? null : match[0] }
console.log(JSON.stringify({
  runtime: { name: runtime.name, version: runtime.version, node: process.versions.node, electron: process.versions.electron },
  sidechatPackages: names.filter(name => /sidechat|side-chat/i.test(name)),
  sessionForkRequestSource: block(controllerTypes, /export interface SessionForkRequest \\{[\\s\\S]*?\\n\\}/),
  clientForkFaceSource: block(clientFace, /fork\\(opts: \\{[\\s\\S]*?\\n  \\}\\): Promise<SessionId>/),
  sessionHeaderOriginSource: block(sessionTypes, /readonly origin\\?: 'subagent'[^\\n]*/),
}))
`
  return runElectronNode(script, [runtimeRoot.replaceAll('\\', '/')])
}

// ── evidence sanitisation (no tokens, cookies, temp or personal paths) ──────

const redactedValues = [tempRoot, home, workspace, profile, runtimeRoot, executable, dirname(executable), workspaceRoot]
const redactionNames = ['<isolated-runtime>', '<isolated-home>', '<isolated-workspace>', '<isolated-profile>',
  '<desktop-runtime>', '<desktop-exe>', '<desktop-dir>', '<project-root>']
function makeSanitizer() {
  const escaped = []
  for (const [index, value] of redactedValues.entries()) {
    if (typeof value !== 'string' || value.length === 0) continue
    escaped.push([value, redactionNames[index]])
    const slash = value.replaceAll('\\', '/')
    if (slash !== value) escaped.push([slash, redactionNames[index]])
  }
  return function sanitize(value) {
    if (typeof value === 'string') {
      let text = value
      for (const [from, to] of escaped) text = text.split(from).join(to)
      text = text.replace(/([?&]token=)[^\s"'<>]+/g, '$1[redacted]')
      text = text.replace(/((?:set-)?cookie["']?\s*[:=]\s*)[^\s"',;]+/gi, '$1[redacted]')
      text = text.replace(/[A-Za-z]:[\\/]+Users[\\/][^\s"'<>]+/gi, '<user-path>')
      return text
    }
    if (Array.isArray(value)) return value.map(sanitize)
    if (value !== null && typeof value === 'object') {
      const copy = {}
      for (const [key, nested] of Object.entries(value)) copy[key] = sanitize(nested)
      return copy
    }
    return value
  }
}
const sanitize = makeSanitizer()

// ── isolated Host lifecycle ────────────────────────────────────────────────

const hosts = []
function startHost(label) {
  const logs = []
  const child = spawn(executable, [
    '--expose-internals', cli,
    '--profile', 'd02', '--no-open', '--host', '127.0.0.1', '--port', '0',
  ], {
    cwd: workspace,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      DSH_HOME: home,
      DSH_TELEMETRY_DISABLED: '1',
    },
  })
  const host = { label, child, logs, exited: false, exitCode: null, signal: null, baseUrl: null, cookie: null }
  child.stdout.on('data', chunk => logs.push(String(chunk)))
  child.stderr.on('data', chunk => logs.push(String(chunk)))
  child.on('exit', (code, signal) => { host.exited = true; host.exitCode = code; host.signal = signal ?? null })
  hosts.push(host)
  return host
}

async function waitForHostReady(host, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const found = host.logs.join('').match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)
    if (found !== null) {
      const login = await fetch(found[0], { redirect: 'manual', signal: AbortSignal.timeout(5000) })
      const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
      if (cookie.length === 0) throw new Error(`${host.label}: local login returned no session cookie`)
      host.baseUrl = new URL(found[0]).origin
      host.cookie = cookie
      return
    }
    if (host.exited) throw new Error(`${host.label}: Host exited before readiness (code ${String(host.exitCode)})`)
    await sleep(200)
  }
  throw new Error(`${host.label}: Host readiness timed out`)
}

async function post(host, path, body, timeoutMs = 45000) {
  try {
    const response = await fetch(`${host.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: host.cookie },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const text = await response.text()
    let parsed
    try { parsed = JSON.parse(text) } catch { parsed = text }
    return { httpStatus: response.status, body: parsed }
  } catch (error) {
    return { httpStatus: 0, body: { ok: false, transportError: String(error?.message ?? error) } }
  }
}

async function waitForFixture(host, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const probe = await post(host, '/probe-side/ping', {}, 5000)
    if (probe.httpStatus === 200 && probe.body?.ok === true) return probe.body
    if (host.exited) throw new Error(`${host.label}: Host exited before the fixture answered`)
    await sleep(300)
  }
  throw new Error(`${host.label}: fixture did not answer /probe-side/ping`)
}

async function stopHost(host) {
  if (host === undefined || host.exited || host.child.pid === undefined) return
  const exited = new Promise(resolvePromise => {
    if (host.exited) resolvePromise()
    else host.child.once('exit', () => resolvePromise())
  })
  host.child.kill('SIGTERM')
  await Promise.race([exited, sleep(8000)])
  if (!host.exited) {
    host.child.kill('SIGKILL')
    await Promise.race([exited, sleep(3000)])
  }
}

function hostLogs(hostsToDump) {
  return hostsToDump.map(host => {
    const text = host.logs.join('').replace(/([?&]token=)[^\s"'<>]+/g, '$1[redacted]')
    const termination = host.exitCode === null ? `signal ${host.signal ?? 'unknown'}` : `exit ${host.exitCode}`
    return `===== ${host.label} (${termination}) =====\n${text.trimEnd()}\n`
  }).join('\n')
}

// ── observation helpers ────────────────────────────────────────────────────

async function inspect(host, sessionId) {
  return post(host, '/probe-side/inspect', { sessionId })
}

async function waitForInspect(host, sessionId, predicate, timeoutMs, intervalMs = 150) {
  const started = Date.now()
  let last = null
  while (Date.now() - started < timeoutMs) {
    const response = await inspect(host, sessionId)
    last = response.body
    if (response.httpStatus === 200 && last?.ok === true && predicate(last) === true) {
      return { reached: true, elapsedMs: Date.now() - started, inspect: last }
    }
    await sleep(intervalMs)
  }
  return { reached: false, elapsedMs: Date.now() - started, last }
}

// ── phase 1: parent turn, side-origin boundary, ordinary-fork proxy ────────

async function runPhase1() {
  const host = startHost('host-1')
  await waitForHostReady(host)
  const ping = await waitForFixture(host)
  const phase = {
    label: 'phase 1 — ordinary-fork proxy (installed 0.2.2-rc.5)',
    host: { fixture: ping, version: ping.runtime },
    parent: {},
    sideOriginAttempt: {},
    ordinaryFork: {},
    catalog: null,
    childHold: {},
    parentStats: null,
    flush: null,
    childFinal: null,
  }

  // 1. Parent: live ordinary Session with the deterministic model.
  const parent = await post(host, '/probe-side/create-parent', { workspace }, 60000)
  phase.parent.create = parent
  const parentId = parent.body?.id
  if (typeof parentId !== 'string') throw new Error(`phase 1: parent creation failed: ${JSON.stringify(parent.body)}`)
  phase.parentId = parentId
  const parentBefore = await inspect(host, parentId)
  phase.parent.inspectBefore = parentBefore.body

  const parentPrompt = await post(host, '/probe-side/prompt', {
    sessionId: parentId,
    requestId: `req-parent-${Date.now()}`,
    text: 'PROBE_PARENT first deterministic turn from the probe',
  }, 60000)
  phase.parent.prompt = parentPrompt
  const parentIdle = await waitForInspect(host, parentId,
    view => view.status === 'idle' && (view.counts?.turnEnd ?? 0) > (parentBefore.body?.counts?.turnEnd ?? 0),
    30000)
  phase.parent.turnCompleted = parentIdle
  phase.parent.inspectAfter = (await inspect(host, parentId)).body

  // 2. Version boundary: the installed fork contract rejects origin:'side'.
  const sideAttempt = await post(host, '/probe-side/fork', {
    sessionId: parentId,
    origin: 'side',
  }, 60000)
  phase.sideOriginAttempt = {
    request: { sessionId: parentId, origin: 'side' },
    response: sideAttempt,
  }
  const sideChildId = sideAttempt.body?.childId
  if (typeof sideChildId === 'string') {
    phase.sideOriginAttempt.childId = sideChildId
    phase.sideOriginAttempt.inspect = (await inspect(host, sideChildId)).body
  }

  // 3. Proxy: the closest available creation path in this version.
  const fork = await post(host, '/probe-side/fork', { sessionId: parentId }, 60000)
  phase.ordinaryFork.response = fork
  const childId = fork.body?.childId
  phase.ordinaryFork.childId = typeof childId === 'string' ? childId : null
  if (typeof childId !== 'string') return phase
  phase.childId = childId
  phase.ordinaryFork.inspectAfterCreate = (await inspect(host, childId)).body

  // 4. Parent catalog while the fork exists.
  phase.catalog = (await post(host, '/probe-side/catalog', { parentId }, 30000)).body

  // 5. Hold the child in `running`, race waitForTreeWork against 2.5s.
  const childBefore = await inspect(host, childId)
  phase.childHold.inspectBefore = childBefore.body
  const childPrompt = await post(host, '/probe-side/prompt', {
    sessionId: childId,
    requestId: `req-fork-hold-${Date.now()}`,
    text: 'PROBE_HOLD 我们现在在干什么（isolated deterministic hold）',
  }, 60000)
  phase.childHold.prompt = childPrompt
  const running = await waitForInspect(host, childId, view => view.status === 'running', 15000, 100)
  phase.childHold.running = running
  const waitTree = await post(host, '/probe-side/wait-tree', { parentId, childId }, 15000)
  phase.childHold.waitTree = waitTree
  const childIdle = await waitForInspect(host, childId,
    view => view.status === 'idle' && (view.counts?.turnEnd ?? 0) > (childBefore.body?.counts?.turnEnd ?? 0),
    30000)
  phase.childHold.idle = childIdle

  // 6. Settlement observation on the parent and the durable event scan.
  phase.parentStats = (await post(host, '/probe-side/parent-stats', { parentId }, 30000)).body
  phase.parent.afterChild = (await inspect(host, parentId)).body
  phase.childFinal = (await inspect(host, childId)).body

  // Flush durable storage before the cold restart.
  phase.flush = (await post(host, '/probe-side/flush', {}, 30000)).body
  return phase
}

// ── phase 2: second Host cold-resumes the same fork on gateway prompt ──────

async function runPhase2(childId, parentId, phase1) {
  const host = startHost('host-2')
  const phase = {
    label: 'phase 2 — cold resume on a second Host',
    childId,
    parentId,
    host: null,
    coldInspect: null,
    prompt: null,
    resumed: null,
    liveAfter: null,
    parentColdSettlement: null,
    flush: null,
  }
  try {
    await waitForHostReady(host)
    const ping = await waitForFixture(host)
    phase.host = { fixture: ping, version: ping.runtime }

    phase.coldInspect = (await inspect(host, childId)).body
    phase.parentColdInspect = (await inspect(host, parentId)).body
    if (typeof childId !== 'string') return phase

    phase.prompt = await post(host, '/probe-side/prompt', {
      sessionId: childId,
      requestId: `req-cold-resume-${Date.now()}`,
      text: 'PROBE_COLD_RESUME follow-up after host restart',
    }, 60000)
    if (phase.prompt.body?.ok === true) {
      const coldTurnEnd = phase.coldInspect?.counts?.turnEnd ?? 0
      phase.resumed = await waitForInspect(host, childId,
        view => view.live === true && view.status === 'idle' && (view.counts?.turnEnd ?? 0) > coldTurnEnd,
        30000)
      phase.liveAfter = (await inspect(host, childId)).body
      phase.parentColdSettlement = (await inspect(host, parentId)).body
    }
    phase.flush = (await post(host, '/probe-side/flush', {}, 30000)).body
    phase.phase1ChildInheritedEventCount = phase1?.childFinal?.inheritedEventCount ?? null
    phase.phase1ChildPreset = phase1?.childFinal?.preset ?? null
    return phase
  } finally {
    await stopHost(host)
  }
}

// ── checks ─────────────────────────────────────────────────────────────────

function makeCheck(id, category, description, passed, observed) {
  return {
    id,
    category,
    description,
    status: passed === true ? 'pass' : passed === false ? 'fail' : 'not-run',
    observed,
  }
}

function sideOriginOutcome(attempt) {
  const body = attempt?.response?.body
  if (body?.ok !== true) return 'rejected'
  return attempt?.inspect?.header?.origin === 'side' ? 'side-session-created' : 'accepted-and-silently-dropped'
}

function evaluate(phase1, phase2, phase2Status, versionBoundary) {
  const checks = []
  const parent = phase1?.parent ?? {}
  const parentInspect = parent.inspectBefore
  const parentAfter = parent.inspectAfter
  const fork = phase1?.ordinaryFork ?? {}
  const child = fork.inspectAfterCreate
  const catalog = phase1?.catalog
  const hold = phase1?.childHold ?? {}
  const stats = phase1?.parentStats

  checks.push(makeCheck('c1-parent-session', 'proxy-required',
    'ctx.agents.create produced a live ordinary parent Session running the requested deterministic model and default preset',
    parentInspect?.live === true
      && parentInspect?.header?.isSeeded === false
      && parentInspect?.header?.origin === null
      && parentInspect?.header?.agentPreset === clientDefaultPreset(phase1)
      && parentInspect?.preset === clientDefaultPreset(phase1)
      && parentInspect?.status === 'idle',
    {
      parentId: phase1?.parentId ?? null,
      live: parentInspect?.live ?? null,
      status: parentInspect?.status ?? null,
      header: parentInspect?.header ?? null,
      preset: parentInspect?.preset ?? null,
      defaultId: clientDefaultPreset(phase1),
    }))

  checks.push(makeCheck('c1b-parent-turn', 'proxy-required',
    'one gateway session.prompt parent turn reached turn/end and returned to idle',
    parent.prompt?.body?.ok === true
      && parent.turnCompleted?.reached === true
      && (parentAfter?.counts?.turnEnd ?? 0) >= 1
      && parentAfter?.status === 'idle',
    {
      promptAccepted: parent.prompt?.body ?? null,
      turnCompleted: parent.turnCompleted?.reached ?? null,
      turnCompletedElapsedMs: parent.turnCompleted?.elapsedMs ?? null,
      turnEnd: parentAfter?.counts?.turnEnd ?? null,
      status: parentAfter?.status ?? null,
    }))

  checks.push(makeCheck('c2-side-origin-accepted', 'version-boundary',
    'installed 0.2.2-rc.5 gateway session.fork with origin:\'side\' creates a Session whose header origin is \'side\' (side semantics)',
    phase1?.sideOriginAttempt?.response?.body?.ok === true
      && phase1?.sideOriginAttempt?.inspect?.header?.origin === 'side',
    {
      request: phase1?.sideOriginAttempt?.request ?? null,
      response: phase1?.sideOriginAttempt?.response ?? null,
      childInspect: phase1?.sideOriginAttempt?.inspect ?? null,
      outcome: sideOriginOutcome(phase1?.sideOriginAttempt),
      expectation: 'not achievable on 0.2.2-rc.5; the fixed 0.2.3-alpha.3 build is required for a direct side-origin run',
    }))

  const forkCreated = typeof fork.childId === 'string' && fork.response?.body?.ok === true
  checks.push(makeCheck('c3-ordinary-fork-created', 'proxy-required',
    'ordinary session.fork (no origin argument) created a live seeded child Session',
    forkCreated && child?.live === true,
    {
      childId: fork.childId ?? null,
      response: fork.response ?? null,
      child: child ?? null,
    }))

  checks.push(makeCheck('c3b-ordinary-fork-identity', 'proxy-required',
    'proxy child is a plain ordinary fork: origin null, parentSession null, isSeeded true, inheritedEventCount > 0 and equal to its replayable prefix length',
    forkCreated
      && child?.header?.origin === null
      && child?.header?.parentSession === null
      && child?.header?.isSeeded === true
      && (child?.inheritedEventCount ?? 0) > 0
      && child?.prefixLength === child?.inheritedEventCount,
    {
      header: child?.header ?? null,
      inheritedEventCount: child?.inheritedEventCount ?? null,
      prefixLength: child?.prefixLength ?? null,
    }))

  checks.push(makeCheck('c3c-ordinary-fork-inherits-parent-preset', 'proxy-required',
    'ordinary fork inherits the parent preset through the fork composition path',
    forkCreated && child?.preset !== null && child?.preset === parentInspect?.preset,
    {
      parentPreset: parentInspect?.preset ?? null,
      childPreset: child?.preset ?? null,
      childHeaderPreset: child?.header?.agentPreset ?? null,
    }))

  const catalogIds = (catalog?.catalog ?? []).map(row => row.id)
  const descendantIds = (catalog?.descendants ?? []).map(row => row.id)
  checks.push(makeCheck('c4-catalog-excludes-fork-child', 'proxy-required',
    'parent subagentCatalog and listDescendants exclude the fork child, and the parent log has no subagent/catalog event for it',
    forkCreated
      && catalog?.ok === true
      && catalog?.catalogCount === 0
      && catalog?.descendantsCount === 0
      && catalogIds.includes(fork.childId) === false
      && descendantIds.includes(fork.childId) === false
      && (stats?.logScan?.counts?.['subagent/catalog'] ?? null) === 0,
    {
      catalogCount: catalog?.catalogCount ?? null,
      descendantsCount: catalog?.descendantsCount ?? null,
      catalogIds,
      descendantIds,
      parentLogSubagentCatalogEvents: stats?.logScan?.counts?.['subagent/catalog'] ?? null,
    }))

  checks.push(makeCheck('c5-wait-tree-not-blocked', 'proxy-required',
    'while the fork child runs, ctx.subagents.waitForTreeWork(parent) returns without joining the fork (fast, parent idle)',
    hold?.waitTree?.body?.ok === true
      && hold?.waitTree?.body?.outcome === 'returned'
      && (hold?.waitTree?.body?.elapsedMs ?? Infinity) < 2500
      && hold?.waitTree?.body?.parentStatus === 'idle',
    {
      childRunningReached: hold?.running?.reached ?? null,
      runningElapsedMs: hold?.running?.elapsedMs ?? null,
      waitTree: hold?.waitTree?.body ?? null,
    }))

  const settlementRows = stats?.logScan?.settlementEvents ?? []
  const observedSettlements = stats?.observed?.settlements ?? null
  const parentSources = stats?.logScan?.userMessageSources ?? {}
  const phase2ParentSettlements = phase2Status === 'ran'
    ? (phase2?.parentColdSettlement?.settlementEvents ?? [])
    : null
  checks.push(makeCheck('c6-no-settlement-notification', 'proxy-required',
    'after the fork child completes, the parent has no subagent-settled user message (durable scan and live listener agree, including the second Host cold read)',
    stats?.ok === true
      && settlementRows.length === 0
      && (observedSettlements?.length ?? 0) === 0
      && (parentSources?.['subagent-settled'] ?? 0) === 0
      && (phase2Status !== 'ran' || (phase2ParentSettlements?.length ?? 0) === 0),
    {
      logScanSettlements: settlementRows,
      observedSettlements,
      parentUserMessageSources: parentSources,
      phase2ParentColdSettlements: phase2ParentSettlements,
      parentStatusAfterChild: phase1?.parent?.afterChild?.status ?? null,
      childTurnEnd: phase1?.childFinal?.counts?.turnEnd ?? null,
    }))

  const beforeCount = phase2?.coldInspect?.inheritedEventCount ?? null
  const afterCount = phase2?.liveAfter?.inheritedEventCount ?? null
  const beforePrefix = phase2?.coldInspect?.prefixLength ?? null
  const afterPrefix = phase2?.liveAfter?.prefixLength ?? null
  const presetBefore = phase2?.coldInspect?.preset ?? null
  const presetAfter = phase2?.liveAfter?.preset ?? null
  const resumePassed = phase2Status === 'ran'
    && phase2?.prompt?.body?.ok === true
    && phase2?.resumed?.reached === true
    && phase2?.liveAfter?.live === true
    && presetAfter !== null
    && presetAfter === presetBefore
    && presetAfter === (phase1?.childFinal?.preset ?? null)
    && afterCount !== null
    && afterCount === beforeCount
    && afterPrefix === beforePrefix
    && (phase2?.liveAfter?.counts?.turnEnd ?? 0) > (phase2?.coldInspect?.counts?.turnEnd ?? 0)
  checks.push(makeCheck('c7-cold-resume', 'optional-phase2',
    'second Host cold-resumes the same fork Session on gateway session.prompt: accepted, same preset, unchanged inherited-prefix length, new turn',
    phase2Status === 'ran' ? resumePassed : null,
    {
      phase2Status,
      prompt: phase2?.prompt ?? null,
      resumed: phase2?.resumed ?? null,
      coldInspect: phase2?.coldInspect ?? null,
      liveAfter: phase2?.liveAfter ?? null,
      inheritedEventCount: { before: beforeCount, after: afterCount },
      prefixLength: { before: beforePrefix, after: afterPrefix },
      preset: { before: presetBefore, after: presetAfter, phase1: phase1?.childFinal?.preset ?? null },
    }))

  const installed = versionBoundary?.installed
  const forkSource = installed?.sessionForkRequestSource ?? ''
  const clientFace = installed?.clientForkFaceSource ?? ''
  const originSource = installed?.sessionHeaderOriginSource ?? ''
  checks.push(makeCheck('v1-installed-fork-contract-boundary', 'version-boundary',
    'the shipped 0.2.2-rc.5 contract has no fork origin field, the header origin type is subagent-only, and no sidechat package is installed',
    typeof forkSource === 'string'
      && forkSource.includes('sessionId') === true
      && forkSource.includes('origin') === false
      && typeof clientFace === 'string'
      && clientFace.includes('origin') === false
      && typeof originSource === 'string'
      && originSource.includes("'subagent'") === true
      && originSource.includes("'side'") === false
      && Array.isArray(installed?.sidechatPackages)
      && installed.sidechatPackages.length === 0,
    {
      installedVersion: installed?.version ?? null,
      sessionForkRequestSource: forkSource,
      clientForkFaceSource: clientFace,
      sessionHeaderOriginSource: originSource,
      sidechatPackages: installed?.sidechatPackages ?? null,
    }))

  return checks
}

function clientDefaultPreset(phase1) {
  return phase1?.parent?.create?.body?.defaultId ?? null
}

function summarise(checks, versionBoundary) {
  const proxy = checks.filter(check => check.category === 'proxy-required')
  const boundary = checks.filter(check => check.category === 'version-boundary')
  const optional = checks.filter(check => check.category === 'optional-phase2')
  const tally = rows => ({
    total: rows.length,
    pass: rows.filter(row => row.status === 'pass').length,
    fail: rows.filter(row => row.status === 'fail').length,
    notRun: rows.filter(row => row.status === 'not-run').length,
  })
  return {
    proxy: tally(proxy),
    versionBoundary: tally(boundary),
    optional: tally(optional),
    proxyPassed: proxy.every(check => check.status === 'pass'),
    sideOriginRuntimeSupported: boundary.find(check => check.id === 'c2-side-origin-accepted')?.status === 'pass',
    installedVersion: versionBoundary.installed?.version ?? null,
  }
}

function collectErrors(...roots) {
  const rows = []
  const visit = (value, path) => {
    if (value === null || value === undefined) return
    if (Array.isArray(value)) {
      for (const [index, nested] of value.entries()) visit(nested, `${path}[${index}]`)
      return
    }
    if (typeof value !== 'object') return
    if (value.ok === false && value.error !== undefined) {
      rows.push({ path, error: value.error })
      return
    }
    for (const [key, nested] of Object.entries(value)) visit(nested, path === '' ? key : `${path}.${key}`)
  }
  for (const [index, root] of roots.entries()) visit(root, `root[${index}]`)
  return rows
}

function buildDetails(phase1, phase2, phase2Status) {
  const hold = phase1?.childHold ?? {}
  const stats = phase1?.parentStats ?? {}
  const catalog = phase1?.catalog ?? {}
  const child = phase1?.ordinaryFork?.inspectAfterCreate ?? null
  const cold = phase2?.coldInspect ?? null
  const after = phase2?.liveAfter ?? null
  return {
    phase1: {
      parentId: phase1?.parentId ?? null,
      childId: phase1?.childId ?? null,
      parentPreset: phase1?.parent?.inspectBefore?.preset ?? null,
      childPreset: child?.preset ?? null,
      childHeader: child?.header ?? null,
      inheritedEventCount: child?.inheritedEventCount ?? null,
      prefixLength: child?.prefixLength ?? null,
      sideOriginOutcome: sideOriginOutcome(phase1?.sideOriginAttempt),
      sideOriginAttemptChildId: phase1?.sideOriginAttempt?.childId ?? null,
      catalog: {
        catalogCount: catalog.catalogCount ?? null,
        descendantsCount: catalog.descendantsCount ?? null,
        childInCatalog: (catalog.catalog ?? []).some(row => row.id === phase1?.childId),
        childInDescendants: (catalog.descendants ?? []).some(row => row.id === phase1?.childId),
        parentLogSubagentCatalogEvents: stats?.logScan?.counts?.['subagent/catalog'] ?? null,
      },
      waitForTreeWork: hold.waitTree?.body ?? null,
      childRunningObservation: {
        reached: hold.running?.reached ?? null,
        elapsedMs: hold.running?.elapsedMs ?? null,
        atObservationStatus: hold.running?.inspect?.status ?? null,
      },
      childIdleAfterHoldMs: hold.idle?.elapsedMs ?? null,
      settlements: {
        durableScan: stats?.logScan?.settlementEvents ?? null,
        liveListener: stats?.observed?.settlements ?? null,
        userMessageSources: stats?.logScan?.userMessageSources ?? null,
      },
      flush: phase1?.flush ?? null,
    },
    phase2: phase2Status === 'ran'
      ? {
        status: 'ran',
        promptAccepted: phase2?.prompt?.body?.ok === true,
        cold: {
          header: cold?.header ?? null,
          preset: cold?.preset ?? null,
          inheritedEventCount: cold?.inheritedEventCount ?? null,
          prefixLength: cold?.prefixLength ?? null,
          eventCount: cold?.eventCount ?? null,
          counts: cold?.counts ?? null,
        },
        after: {
          live: after?.live ?? null,
          status: after?.status ?? null,
          preset: after?.preset ?? null,
          inheritedEventCount: after?.inheritedEventCount ?? null,
          prefixLength: after?.prefixLength ?? null,
          counts: after?.counts ?? null,
        },
        parentColdSettlementEvents: phase2?.parentColdSettlement?.settlementEvents ?? null,
        flush: phase2?.flush ?? null,
      }
      : { status: phase2Status, error: phase2?.error ?? null },
    rawErrors: collectErrors(phase1, phase2),
    rawErrorsNote: sideOriginOutcome(phase1?.sideOriginAttempt) === 'accepted-and-silently-dropped'
      ? 'the origin:\'side\' request returned no error at all: the gateway accepted the extra field and the controller dropped it, creating an ordinary fork'
      : null,
  }
}

// ── main ───────────────────────────────────────────────────────────────────

const result = {
  kind: 'd02-companion-session-runtime-probe',
  generatedAt: null,
  startedAt: new Date().toISOString(),
  probeScope: 'ordinary-fork proxy on the installed 0.2.2-rc.5 Host; origin:\'side\' runtime evidence is NOT claimed',
  versionBoundary: null,
  environment: {
    platform: process.platform,
    launcherNode: process.version,
    launcherExecutable: '<desktop-exe>',
    isolation: 'temporary DSH_HOME + profile + workspace under OS temp; removed after the run unless --keep-temp',
    bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'],
    model: { provider: 'li-deterministic', model: 'mock', holdMs: 9000 },
    externalModelCalls: 'none: deterministic adapter only; session-title-llm disabled in the profile patch',
  },
  phases: {},
  checks: [],
  summary: null,
  error: null,
}

let phase1
let phase2 = null
let phase2Status = phase2Enabled ? 'failed' : 'skipped'
try {
  const installed = inspectInstalledRuntime()
  result.environment.runtime = installed.runtime
  result.versionBoundary = {
    installed: {
      version: installed.runtime.version,
      sessionForkRequestSource: installed.sessionForkRequestSource,
      clientForkFaceSource: installed.clientForkFaceSource,
      sessionHeaderOriginSource: installed.sessionHeaderOriginSource,
      sidechatPackages: installed.sidechatPackages,
      runtimeOriginSideAttempt: null,
    },
    fixedCommit: {
      baseline: 'deepseek-harness @ 841f76d3c51966375ebed9b25512ebce4ac02079 (0.2.3-alpha.3)',
      sideOriginSupported: true,
      sidechatAvailable: true,
      source: 'docs/upstream/D02-companion-session.md (read-only; fixed-commit source citations at lines 14-18, 57-59, 66)',
      sourceKind: 'fixed-commit source citations recorded in the D02 draft; not re-fetched or rebuilt in this environment',
      runtimeEvidence: 'not run: requires a 0.2.3-alpha.3 build; this probe ran the installed 0.2.2-rc.5 only',
    },
    conclusion: 'side-origin and sidechat exist only in the fixed 0.2.3-alpha.3 baseline; the installed 0.2.2-rc.5 fork contract has no origin field, so this run measures ordinary-fork proxy semantics only',
  }

  phase1 = await runPhase1()
  result.phases.phase1 = phase1
  result.versionBoundary.installed.runtimeOriginSideAttempt = {
    ...phase1.sideOriginAttempt,
    outcome: sideOriginOutcome(phase1.sideOriginAttempt),
    note: sideOriginOutcome(phase1.sideOriginAttempt) === 'accepted-and-silently-dropped'
      ? 'The gateway returned ok with a new ordinary Session: the unknown origin field was accepted by the non-strict request object and ignored by the controller. No error was raised; the child header origin is null and its parentSession is null.'
      : null,
  }
  result.versionBoundary.installed.originSideSupportConclusion =
    'not supported by the installed 0.2.2-rc.5 fork contract; a direct origin:\'side\' runtime observation requires the fixed 0.2.3-alpha.3 build'

  await post(hosts[0], '/probe-side/flush', {}, 30000).catch(() => undefined)
  await stopHost(hosts[0])

  if (phase2Enabled) {
    try {
      phase2 = await runPhase2(phase1?.childId, phase1?.parentId, phase1)
      phase2Status = 'ran'
      result.phases.phase2 = phase2
    } catch (error) {
      phase2Status = 'failed'
      result.phases.phase2 = { label: 'phase 2 — cold resume', error: String(error?.stack ?? error) }
    }
  } else {
    result.phases.phase2 = { label: 'phase 2 — cold resume', status: 'skipped by --no-phase2' }
  }
} catch (error) {
  result.error = String(error?.stack ?? error)
} finally {
  for (const host of hosts) await stopHost(host)
}

result.checks = evaluate(phase1, phase2, phase2Status, result.versionBoundary)
result.summary = summarise(result.checks, result.versionBoundary)
result.details = buildDetails(phase1, phase2, phase2Status)
result.generatedAt = new Date().toISOString()
result.proxy = {
  kind: 'ordinary-fork-proxy',
  warning: 'NOT a direct runtime verification of origin:\'side\'. The installed 0.2.2-rc.5 fork contract has no origin field and the gateway silently drops the extra field; these observations describe the ordinary Session fork that exists in this version.',
  phase2Status,
}

const sanitized = sanitize(result)
const serialised = JSON.stringify(sanitized, null, 2)
if (/[A-Za-z]:[\\/]+Users[\\/]/i.test(serialised)) {
  sanitized.summary = { ...sanitized.summary, sanitizerWarning: 'a personal-looking path escaped sanitisation' }
  sanitized.error = sanitized.error ?? 'sanitizer leak detected'
}
writeFileSync(join(evidenceDir, 'probe-result.json'), `${JSON.stringify(sanitized, null, 2)}\n`)
writeFileSync(join(evidenceDir, 'host.log'), sanitize(hostLogs(hosts)))
if (!keepTemp) {
  try { rmSync(tempRoot, { recursive: true, force: true }) } catch { /* best effort */ }
} else {
  console.log(`kept temporary runtime at ${tempRoot}`)
}
console.log(JSON.stringify({
  summary: sanitized.summary,
  phase1Checks: sanitized.checks.map(check => ({ id: check.id, status: check.status })),
  probeError: sanitized.error === null ? null : String(sanitized.error).split('\n')[0],
  phase2Status,
}, null, 2))
process.exitCode = sanitized.error === null && sanitized.summary?.proxyPassed === true ? 0 : 1
