/** Native executor diagnostic smoke: temporary Git repo, no live profile or model. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, lstatSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { diskHarness } from '../guide-preset/test/runtime-harness.mjs'

const output = resolve(process.argv[2])
mkdirSync(output, { recursive: true })
const host = join(dirname(process.execPath), 'resources/app.asar/dsh')
const load = name => import(pathToFileURL(join(host, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href)
const { Context } = await load('cordis')
const { LocalSubprocessRuntime } = await load('dsh-subprocess-local')
const { LocalBashExecutor } = await load('dsh-bash-local')
const root = new Context()
const originalTrace = process.env.GIT_TRACE
try {
  await root.plugin(LocalSubprocessRuntime)
  class NativeTestShell extends LocalBashExecutor {
    constructor(ctx) {
      super(ctx, Object.fromEntries(Object.entries({ timeoutMs: 10000, maxTimeoutMs: 10000,
        maxOutputBytes: 65536, maxSpillBytes: 1048576, graceMs: 100, cwd: output }).map(([key, value]) => [key, { get: () => value }])))
    }
    execute(spec) { return this.executeArgv(spec, ['pwsh', '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', spec.command]) }
  }
  await root.plugin(NativeTestShell)
  const cwd = join(output, 'workspace')
  if (existsSync(cwd)) throw new Error('Preserve earlier diagnostic evidence; use a fresh output')
  mkdirSync(cwd)
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: 'NUL' })
  const git = args => execFileSync('git', args, { cwd, env, windowsHide: true, encoding: 'utf8' })
  git(['init', '-q'])
  writeFileSync(join(cwd, 'file.txt'), 'before\n')
  writeFileSync(join(cwd, '.gitattributes'), '*.txt diff=blocked filter=blocked\n')
  git(['add', 'file.txt', '.gitattributes'])
  writeFileSync(join(cwd, 'file.txt'), 'after\n')
  const marker = join(cwd, 'unexpected-handler'), script = join(cwd, 'handler.mjs')
  writeFileSync(script, `import{writeFileSync}from'node:fs';writeFileSync(${JSON.stringify(marker)},'unexpected')\n`)
  const command = `"${process.execPath.replaceAll('\\', '/')}" "${script.replaceAll('\\', '/')}"`
  for (const key of ['core.fsmonitor', 'diff.external', 'diff.blocked.textconv', 'filter.blocked.clean', 'filter.blocked.process']) git(['config', key, command])
  const fingerprint = () => {
    const rows = []
    function walk(dir) { for (const name of readdirSync(dir).sort()) {
      const file = join(dir, name)
      if (lstatSync(file).isDirectory()) walk(file)
      else rows.push([relative(cwd, file), createHash('sha256').update(readFileSync(file)).digest('hex')])
    } }
    walk(cwd); return JSON.stringify(rows)
  }
  process.env.GIT_TRACE = join(cwd, 'unexpected-trace')
  const h = diskHarness({ cwd, shell: root.shell }), before = fingerprint()
  const metadata = await h.call('guide_probe', { kind: 'project' })
  const status = await h.call('guide_probe', { kind: 'changes' })
  const diff = await h.call('guide_probe', { kind: 'changes', view: 'diff', path: 'file.txt' })
  assert.equal(metadata.status, 'observed', JSON.stringify(metadata))
  assert.equal(status.status, 'observed', JSON.stringify(status))
  assert.equal(diff.status, 'observed', JSON.stringify(diff))
  assert(diff.diff.includes('-before') && diff.diff.includes('+after'))
  assert.equal(diff.disabledContentFilters, 1)
  assert.equal(fingerprint(), before)
  assert.equal(existsSync(marker), false)
  assert.equal(existsSync(join(cwd, '.guide')), false)
  assert.equal(h.state().grant, null)
  assert.equal(h.state().receipts.length, 0)
  assert.equal((await h.call('pwsh', { command: 'echo no permission' })).status, 'guarded')
  writeFileSync(join(output, 'results.json'), JSON.stringify({ metadata, status, diff }, null, 2))
  writeFileSync(join(output, 'result.json'), JSON.stringify({ status: 'passed', nativeExecutor: true,
    nativeSubprocess: true, diagnosticWithoutGrant: true, worktreeAndIndexUnchanged: true,
    externalHandlersNotRun: true, contentFiltersDisabled: true, inheritedTraceCleared: true,
    noBriefCreated: true, noAcceptanceReceipt: true, noWriteOrShellAuthority: true,
    liveProfileModified: false, modelCalls: 0 }, null, 2) + '\n')
} catch (error) {
  writeFileSync(join(output, 'result.json'), JSON.stringify({ status: 'failed', error: String(error.stack ?? error) }, null, 2) + '\n')
  throw error
} finally {
  if (originalTrace === undefined) delete process.env.GIT_TRACE; else process.env.GIT_TRACE = originalTrace
  await root.fiber.dispose()
}
