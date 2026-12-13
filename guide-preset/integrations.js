/** Fixed OpenSpec/BMAD entry points through the host shell (including its sandbox). */
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { existsSync, readFileSync, realpathSync, readdirSync, lstatSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { digest } from './runtime.js'
import { within } from './guard.js'

const requireHere = createRequire(import.meta.url)
const psQuote = value => `'${String(value).replaceAll("'", "''")}'`
const shQuote = value => `'${String(value).replaceAll("'", "'\\''")}'`
export function packageRoot(name) {
  const entry = requireHere.resolve(name)
  let current = dirname(entry)
  while (true) {
    const manifest = join(current, 'package.json')
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).name === name) return current
    const parent = dirname(current)
    if (parent === current) throw new Error(`找不到依赖 ${name}`)
    current = parent
  }
}

export function nodeExecutable() {
  const bundled = join(dirname(process.execPath), 'resources/runtime/primary-runtime/dependencies/node/bin/node.exe')
  return existsSync(bundled) ? bundled : process.execPath
}

export async function runProgram(ctx, exec, program, args, environment = {}, options = {}) {
  const quote = process.platform === 'win32' ? psQuote : shQuote
  const text = stream => typeof stream === 'string' ? stream : stream?.text ?? ''
  const requestedTimeoutMs = options.timeoutMs ?? 120000
  const start = Date.now()
  let spec, handle, executionStarted = false
  try {
  const shellEnvironment = ctx.shellEnv?.collect(exec) ?? {}
  // Internal diagnostic callers can remove inherited Git routing/config/trace variables.
  // This affects only the child shell process, never user or machine environment settings.
  const clearNames = options.clearGitEnv ? [...new Set([...Object.keys(process.env), ...Object.keys(shellEnvironment)]
    .filter(key => /^GIT_/i.test(key)).map(key => key.toUpperCase()))] : []
  for (const key of clearNames) if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error('Invalid environment key')
  const cleared = clearNames.map(key => process.platform === 'win32' ? `$env:${key}=$null; ` : `unset ${key}; `).join('')
  const assignments = Object.entries(environment).map(([key, value]) => {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error('Invalid environment key')
    return process.platform === 'win32' ? `$env:${key}=${quote(value)}; ` : `export ${key}=${quote(value)}; `
  }).join('')
  const command = `${cleared}${assignments}${process.platform === 'win32' ? '& ' : ''}${quote(program)} ${args.map(quote).join(' ')}`
  const policy = ctx.get?.('sandboxPolicy')?.resolve?.({ session: exec.agent.session })
    if (!ctx.shell?.resolve || !ctx.shell?.execute) throw new Error('GUIDE_SHELL_UNAVAILABLE: 宿主 shell 未加载，不能绕过沙箱直接运行')
    spec = ctx.shell.resolve({ command, workdir: exec.agent.session.header.cwd, timeoutMs: requestedTimeoutMs, onExpiry: 'kill',
      signal: exec.signal, dshEnv: shellEnvironment, ...(policy ? { sandboxPolicy: policy } : {}) })
    if (!Number.isFinite(spec.timeoutMs) || spec.timeoutMs <= 0 || spec.timeoutMs > requestedTimeoutMs || spec.onExpiry !== 'kill') {
      throw new Error('GUIDE_SHELL_TIMEOUT: 宿主未返回有效的有界超时设置')
    }
    executionStarted = true
    handle = await ctx.shell.execute(spec)
    const outcome = await handle.result()
    return { exitCode: outcome.exitCode, signal: outcome.signal ?? null, timedOut: outcome.timedOut === true, aborted: outcome.aborted === true,
      denied: outcome.sandbox?.denied === true || outcome.sandbox?.runnerFailed === true,
      stdout: text(outcome.stdout), stderr: text(outcome.stderr),
      truncated: outcome.stdout?.truncated === true || outcome.stderr?.truncated === true,
      requestedTimeoutMs, timeoutMs: spec.timeoutMs, elapsedMs: Date.now() - start, cleanupConfirmed: true }
  } catch (error) {
    if (!options.captureFailure) throw error
    let cleanupConfirmed = !executionStarted
    if (handle) {
      try {
        if (typeof handle.kill === 'function') await handle.kill()
        if (handle.done) { await handle.done; cleanupConfirmed = true }
      } catch { cleanupConfirmed = false }
    }
    return { exitCode: null, signal: null, timedOut: false, aborted: exec.signal?.aborted === true, denied: false,
      stdout: '', stderr: error.message ?? String(error), truncated: false, executionError: error.code ?? 'GUIDE_EXECUTION_ERROR',
      requestedTimeoutMs, timeoutMs: spec?.timeoutMs ?? null, elapsedMs: Date.now() - start, cleanupConfirmed }
  }
}

export async function runOpenSpec(ctx, exec, args) {
  const cwd = exec.agent.session.header.cwd
  return runProgram(ctx, exec, nodeExecutable(), [join(packageRoot('@fission-ai/openspec'), 'bin/openspec.js'), ...args], {
    OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1', CI: '1',
    XDG_CONFIG_HOME: join(cwd, '.guide/openspec-config'), XDG_DATA_HOME: join(cwd, '.guide/openspec-data'),
  })
}

/** Content snapshot, excluding generated/admin folders; refuse unsupported size or links. */
export function workspaceDigest(cwd) {
  const omitted = new Set(['.git', '.guide', 'node_modules', 'openspec', '_bmad-output', 'dist', 'build', 'coverage', '.venv', '__pycache__'])
  const rows = []
  let bytes = 0
  const add = file => {
    if (!existsSync(file)) { rows.push([file.slice(cwd.length), 'missing']); return }
    const stat = lstatSync(file)
    if (stat.isSymbolicLink()) throw new Error('GUIDE_SNAPSHOT_LINK: 核查目录含链接，请使用独立测试工作区')
    if (!stat.isFile()) return
    bytes += stat.size
    if (bytes > 64 * 1024 * 1024 || rows.length >= 4000) throw new Error('GUIDE_SNAPSHOT_LIMIT: 工作区超出试点核查容量，请缩小工作区')
    rows.push([file.slice(cwd.length).replaceAll('\\', '/'), digest(readFileSync(file))])
  }
  let gitFiles
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (resolve(top).toLowerCase() === resolve(cwd).toLowerCase()) gitFiles = execFileSync('git', ['ls-files', '-c', '-o', '--exclude-standard', '-z'], { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 }).split('\0').filter(Boolean)
  } catch { /* A non-Git workspace is supported through the bounded walk below. */ }
  if (gitFiles) {
    for (const name of [...new Set(gitFiles)].sort()) if (!name.replaceAll('\\', '/').split('/').some(part => omitted.has(part))) add(join(cwd, name))
    return digest(rows)
  }
  function walk(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (omitted.has(entry.name)) continue
      const file = join(directory, entry.name)
      const stat = lstatSync(file)
      if (stat.isSymbolicLink()) throw new Error('GUIDE_SNAPSHOT_LINK: 核查目录含链接，请使用独立测试工作区')
      if (stat.isDirectory()) walk(file)
      else if (stat.isFile()) add(file)
    }
  }
  walk(cwd)
  return digest(rows)
}

export function safeFile(cwd, raw) {
  const file = resolve(cwd, raw)
  if (!within(cwd, file) || !within(realpathSync(cwd), realpathSync(file))) throw new Error('GUIDE_PATH: 文件必须位于当前工作区，不能通过链接越界')
  return file
}
