/**
 * Start one isolated real Host with the guide packages linked from this
 * workspace and print what the host-probe plugin observed.
 *
 * Safety: the isolated home/profile/output live under GUIDE_PROBE_DIR; the
 * desktop profile is never read or written.
 */
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const out = resolve(workspace, process.env.GUIDE_PROBE_DIR ?? 'evidence/probe-host')
mkdirSync(out, { recursive: true })
const home = join(out, 'isolated-home')
const profile = join(home, 'profiles', 'probe-host')
mkdirSync(join(profile, 'node_modules/@local'), { recursive: true })
const packages = ['guide-preset', 'guide-shield', 'guide-admission', 'guide-panel', 'guide-goal-adapter', 'guide-sidebar-adapter', 'guide-manager']
const dependencies = {}
for (const name of packages) {
  const source = join(workspace, name)
  const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
  const target = join(profile, 'node_modules', manifest.name)
  if (!existsSync(target)) symlinkSync(source, target, 'junction')
  dependencies[manifest.name] = `link:${source.replaceAll('\\', '/')}`
}
writeFileSync(join(profile, 'package.json'), JSON.stringify({
  name: 'dsh-guide-probe', private: true, dependencies,
  dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', ...Object.keys(dependencies)] } },
}, null, 2) + '\n')
writeFileSync(join(profile, 'cordis.yml'), '[]\n')
writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([{ insert: [{
  id: 'guide-host-probe', name: join(workspace, 'scripts/validation/host-probe.mjs').replaceAll('\\', '/'),
}] }], null, 2) + '\n')

const probeOut = join(out, 'probe.json')
const executable = process.env.DSH_ELECTRON ?? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData/Local'), 'Programs/DeepSeek Harness/DeepSeek Harness.exe')
const cli = join(dirname(executable), 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')
const logs = []
const child = spawn(executable, ['--expose-internals', cli, '--profile', 'probe-host', '--no-open', '--host', '127.0.0.1', '--port', '0'], {
  cwd: workspace, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home, GUIDE_PROBE_OUT: probeOut, DSH_TELEMETRY_DISABLED: '1' },
})
child.stdout.on('data', chunk => logs.push(String(chunk)))
child.stderr.on('data', chunk => logs.push(String(chunk)))
const deadline = Date.now() + 60000
while (Date.now() < deadline && !existsSync(probeOut)) {
  if (child.exitCode !== null) break
  await new Promise(resolve => setTimeout(resolve, 250))
}
// The probe writes once early and once after the host settles.
if (existsSync(probeOut)) await new Promise(resolve => setTimeout(resolve, 4500))
// Manager page backend regression: its fenced state route must answer.
const manager = { status: 'not-probed' }
try {
  const entry = logs.join('').match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)
  if (entry) {
    const login = await fetch(entry[0], { redirect: 'manual', signal: AbortSignal.timeout(2000) })
    const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
    const base = new URL(entry[0]).origin
    const response = await fetch(`${base}/guide-manager/api/state`, { headers: { cookie }, signal: AbortSignal.timeout(8000) })
    const text = await response.text()
    let body
    try { body = JSON.parse(text) } catch { body = { raw: text.slice(0, 400) } }
    const value = body?.value ?? body?.data ?? body
    manager.status = response.status
    manager.host = value?.host ?? null
    manager.manager = value?.manager ?? null
    manager.components = Array.isArray(value?.components)
      ? value.components.map(item => ({ component: item.component ?? item.key, version: item.version, status: item.status }))
      : value?.components ?? null
    manager.warnings = value?.warnings ?? null
    manager.cache = value?.cache ?? null
    manager.distribution = value?.distribution ?? null
  } else manager.status = 'no-entry-url'
} catch (error) {
  manager.status = `error:${String(error?.message ?? error)}`
}
writeFileSync(join(out, 'manager-state.json'), `${JSON.stringify(manager, null, 2)}\n`)
child.kill('SIGTERM')
await Promise.race([new Promise(resolve => child.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 3000))])
if (child.exitCode === null) child.kill('SIGKILL')
writeFileSync(join(out, 'host.log'), logs.join('').replace(/([?&]token=)[^\s"'<>]+/g, '$1[redacted]'))
if (!existsSync(probeOut)) {
  console.error(`probe report missing; host log tail:\n${logs.join('').slice(-3000)}`)
  process.exitCode = 1
} else {
  console.log(readFileSync(probeOut, 'utf8'))
}
