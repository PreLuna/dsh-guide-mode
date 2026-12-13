/**
 * Focused command-catalog probe against one isolated real Host.
 *
 * Answers the two questions D01 depends on:
 *   1. Does the Host service return the child's scoped commands for the live
 *      child Agent (`ctx.commands.list(childAgent)`)?
 *   2. Does the same catalog reach a browser-shaped caller through the Typert
 *      Gateway (`commands/list` with the child SessionId as `agentId`), which
 *      is the exact dispatch `remote.commands.list(sessionId)` performs?
 *
 * The guide preset's `/guide-mode` is the scoped command under test. The
 * deterministic model and the isolated DSH_HOME keep the desktop profile
 * untouched; only this Host PID is stopped.
 */
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const out = resolve(workspace, process.env.GUIDE_PROBE_DIR ?? 'evidence/command-catalog-probe')
mkdirSync(out, { recursive: true })
const home = join(out, 'isolated-home')
const profile = join(home, 'profiles', 'behavior')
mkdirSync(join(profile, 'node_modules/@local'), { recursive: true })
const fixturePath = join(workspace, 'scripts/validation/behavior-fixture.mjs').replaceAll('\\', '/')

const packages = ['guide-preset', 'guide-shield', 'guide-admission', 'guide-panel', 'guide-goal-adapter', 'guide-sidebar-adapter']
const dependencies = {}
for (const name of packages) {
  const source = join(workspace, name)
  const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
  const target = join(profile, 'node_modules', manifest.name)
  if (!existsSync(target)) symlinkSync(source, target, 'junction')
  dependencies[manifest.name] = `link:${source.replaceAll('\\', '/')}`
}
writeFileSync(join(profile, 'package.json'), JSON.stringify({
  name: 'dsh-guide-command-probe', private: true, dependencies,
  dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app',
    '@deepseek-ai/dsh-tool-subagent-control', '@deepseek-ai/dsh-tool-subagent', ...Object.keys(dependencies)] } },
}, null, 2) + '\n')
writeFileSync(join(profile, 'cordis.yml'), '[]\n')
writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([{ insert: [{
  id: 'guide-behavior-fixture', name: fixturePath,
}] }], null, 2) + '\n')

const executable = process.env.DSH_ELECTRON ?? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData/Local'), 'Programs/DeepSeek Harness/DeepSeek Harness.exe')
const cli = join(dirname(executable), 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')
const logs = []
const child = spawn(executable, ['--expose-internals', cli, '--profile', 'behavior', '--no-open', '--host', '127.0.0.1', '--port', '0'], {
  cwd: workspace, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' },
})
child.stdout.on('data', chunk => logs.push(String(chunk)))
child.stderr.on('data', chunk => logs.push(String(chunk)))

let baseUrl, cookie
const deadline = Date.now() + 60000
while (Date.now() < deadline) {
  const found = logs.join('').match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)
  if (found) {
    const entry = new URL(found[0])
    baseUrl = entry.origin
    try {
      const login = await fetch(found[0], { redirect: 'manual', signal: AbortSignal.timeout(1500) })
      cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
    } catch {}
    break
  }
  if (child.exitCode !== null) break
  await new Promise(resolve => setTimeout(resolve, 250))
}
const post = async (path, body, timeout = 25000) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: cookie ?? '' },
    body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(timeout),
  })
  const text = await response.text()
  let parsed
  try { parsed = JSON.parse(text) } catch { parsed = text }
  return { status: response.status, body: parsed }
}

const result = { steps: [] }
const step = async (name, fn) => {
  try {
    const value = await fn()
    result.steps.push({ name, ...value })
    return value
  } catch (error) {
    result.steps.push({ name, error: String(error?.stack ?? error) })
    return undefined
  }
}

if (baseUrl) {
  for (let i = 0; i < 80; i += 1) {
    try { const probe = await post('/guide/api/state', {}); if (probe.status < 500 && probe.status !== 401) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  const parent = await step('create-parent', async () => (await post('/probe-behavior/parent')).body)
  const parentId = parent?.id
  result.parentId = parentId
  const started = await step('start-child', async () => (await post('/probe-behavior/start-raw', { sessionId: parentId })).body)
  const childId = started?.childId
  result.childId = childId
  await step('subagent-modes', async () => (await post('/probe-behavior/subagent-modes', {})).body)
  if (childId) {
    await step('service-command-list-parent', async () => (await post('/probe-behavior/service-command-list', { sessionId: parentId })).body)
    await step('service-command-list-child', async () => (await post('/probe-behavior/service-command-list', { sessionId: childId })).body)
    const gateway = async (method, args) => {
      const response = await post('/probe-behavior/gateway', { namespace: 'commands', method, args })
      return { status: response.status, response: response.body }
    }
    await step('gateway-command-list-parent', async () => gateway('list', { agentId: parentId }))
    await step('gateway-command-list-child', async () => gateway('list', { agentId: childId }))
    await step('gateway-command-execute-child', async () => gateway('execute', { agentId: childId, line: '/guide-mode discuss', submittedAttachments: [] }))
  }
}

writeFileSync(join(out, 'probe-result.json'), `${JSON.stringify(result, null, 2)}\n`)
writeFileSync(join(out, 'host.log'), logs.join('').replace(/([?&]token=)[^\s"'<>]+/g, '$1[redacted]'))
child.kill('SIGTERM')
await Promise.race([new Promise(resolve => child.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 4000))])
if (child.exitCode === null) child.kill('SIGKILL')
console.log(JSON.stringify(result, null, 2))
