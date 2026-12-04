/** Small diagnostic surface: fixed metadata reads and hardened local Git queries. */
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { defineTool } from '../define-tool.js'
import { within } from '../guard.js'
import { runProgram } from '../integrations.js'

const MARKERS = ['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', 'pyproject.toml', 'requirements.txt', 'pom.xml', 'build.gradle', 'go.mod', 'Cargo.toml']
const OUTPUT_LIMIT = 24000
function localPath(cwd, raw, { missing = false } = {}) {
  if (typeof raw !== 'string' || !raw || isAbsolute(raw) || /[\x00-\x1f]/.test(raw)) throw new Error('GUIDE_PROBE_PATH: 仅接受工作区内的相对文件路径')
  const target = resolve(cwd, raw)
  if (!within(cwd, target)) throw new Error('GUIDE_PROBE_PATH: 路径越界')
  let part = cwd
  for (const segment of relative(cwd, target).split(sep).filter(Boolean)) {
    part = join(part, segment)
    let stat
    try { stat = lstatSync(part) } catch (error) { if (missing && error.code === 'ENOENT') break; throw error }
    if (stat.isSymbolicLink() || !within(cwd, realpathSync(part))) throw new Error('GUIDE_PROBE_LINK: 不读取链接目标')
  }
  return target
}

function projectFacts(cwd) {
  const markers = []
  for (const name of MARKERS) {
    const file = localPath(cwd, name, { missing: true })
    if (existsSync(file)) {
      if (!lstatSync(file).isFile()) throw new Error(`GUIDE_PROBE_FILE: ${name} 不是普通文件`)
      markers.push(name)
    }
  }
  let manifest = null
  if (markers.includes('package.json')) {
    const file = localPath(cwd, 'package.json')
    if (lstatSync(file).size > 256 * 1024) throw new Error('GUIDE_PROBE_LIMIT: package.json 超过 256 KiB')
    const data = JSON.parse(readFileSync(file, 'utf8'))
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('GUIDE_PROBE_MANIFEST: package.json 必须是对象')
    for (const key of ['scripts', 'engines']) if (data[key] != null && (typeof data[key] !== 'object' || Array.isArray(data[key]))) throw new Error(`GUIDE_PROBE_MANIFEST: ${key} 必须是对象，不能按错误声明推断项目能力`)
    const scripts = Object.entries(data.scripts ?? {}).filter(([key, value]) => typeof value === 'string').slice(0, 20)
    manifest = { name: typeof data.name === 'string' ? data.name.slice(0, 200) : null,
      version: typeof data.version === 'string' ? data.version.slice(0, 100) : null,
      packageManager: typeof data.packageManager === 'string' ? data.packageManager.slice(0, 200) : null,
      declaredEngines: Object.fromEntries(Object.entries(data.engines ?? {}).filter(([, value]) => typeof value === 'string').slice(0, 10).map(([key, value]) => [key.slice(0, 100), value.slice(0, 200)])),
      scripts: Object.fromEntries(scripts.map(([key, value]) => [key.slice(0, 100), value.slice(0, 500)])),
      omittedScripts: Math.max(0, Object.keys(data.scripts ?? {}).length - scripts.length) }
  }
  return { markers, manifest, hostRuntime: { nodeVersion: process.versions.node, executable: process.execPath,
    scope: 'DSH/plugin host runtime; not a measurement of the project command-line runtime' },
    limits: '仅读取清单声明；未检查依赖是否安装正确，未运行脚本、编译器或测试。其他语言仅识别清单文件。' }
}

function trustedGit(cwd) {
  const name = process.platform === 'win32' ? 'git.exe' : 'git'
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    const clean = directory.replace(/^"|"$/g, '')
    if (!isAbsolute(clean)) continue
    const file = join(clean, name)
    try {
      if (lstatSync(file).isFile() && !within(cwd, realpathSync(file))) return realpathSync(file)
    } catch { /* Search only existing trusted host executables outside this project. */ }
  }
  throw new Error('GUIDE_PROBE_GIT: 找不到工作区外的 Git 可执行文件，不自动安装')
}

const gitEnvironment = { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_SYSTEM: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_COUNT: '0',
  GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_LITERAL_PATHSPECS: '1',
  GIT_TERMINAL_PROMPT: '0', GIT_ATTR_NOSYSTEM: '1' }
const gitOptions = ['--no-pager', '--no-optional-locks', '--no-lazy-fetch', '--literal-pathspecs',
  '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'maintenance.auto=false',
  '-c', 'gc.auto=0', '-c', 'protocol.allow=never', '-c', 'log.showSignature=false', '-c', 'color.ui=false']

async function changes(ctx, exec, cwd, args) {
  const marker = join(cwd, '.git')
  if (!existsSync(marker)) return { status: 'not-git-root', message: '当前工作区不是 Git 根目录；不向父目录查找仓库，也不创建 .git。' }
  if (lstatSync(marker).isSymbolicLink()) throw new Error('GUIDE_PROBE_LINK: .git 不能是链接')
  const program = trustedGit(cwd)
  const query = async (argv, exits = [0]) => {
    const result = await runProgram(ctx, exec, program, argv, gitEnvironment, { timeoutMs: 10000, captureFailure: true, clearGitEnv: true })
    if (!exits.includes(result.exitCode) || result.timedOut || result.aborted || result.denied || result.signal || result.executionError || result.cleanupConfirmed === false) throw new Error(`GUIDE_PROBE_GIT: 查询未完成：${String(result.stderr || result.executionError || (result.timedOut ? '超时' : '非零退出/清理未确认')).slice(0, 1000)}`)
    return result
  }
  const version = await query(['--version']), match = /git version (\d+)\.(\d+)/.exec(version.stdout)
  if (!match || Number(match[1]) < 2 || Number(match[1]) === 2 && Number(match[2]) < 49) throw new Error('GUIDE_PROBE_GIT: 本版仅支持已加固检查的 Git 2.49 及以上版本')
  const root = await query([...gitOptions, 'rev-parse', '--show-toplevel'])
  const canonical = value => process.platform === 'win32' ? resolve(value).toLowerCase() : resolve(value)
  // Compare both sides through realpath: on Windows a CI temp directory can be
  // reported in its 8.3 short form (RUNNER~1) while Git prints the long form.
  let gitRoot = null
  try { gitRoot = realpathSync(root.stdout.trim()) } catch { gitRoot = null }
  if (root.truncated || gitRoot === null || canonical(gitRoot) !== canonical(realpathSync(cwd))) throw new Error(`GUIDE_PROBE_ROOT: Git 工作区根目录不匹配 [cwd=${cwd}; stdout=${JSON.stringify((root.stdout ?? '').slice(0, 300))}; truncated=${root.truncated}; realpath=${gitRoot === null ? 'null' : gitRoot}]`)
  // status/diff may invoke clean/process filters even with --no-ext-diff and
  // --no-textconv. Enumerating configuration keys does not run those filters.
  const filters = await query([...gitOptions, 'config', '--includes', '--null', '--name-only', '--get-regexp', '^filter\\.'], [0, 1])
  if (filters.truncated || filters.stdout.length > OUTPUT_LIMIT) throw new Error('GUIDE_PROBE_LIMIT: 无法完整核对 Git 内容过滤器')
  const drivers = new Set()
  for (const key of filters.stdout.split('\0').filter(Boolean)) {
    const parsed = /^filter\.([A-Za-z0-9_.-]{1,64})\.(?:clean|smudge|process|required)$/.exec(key)
    if (!parsed) throw new Error('GUIDE_PROBE_FILTER: 未支持的 Git 过滤器配置，不执行状态或差异查询')
    drivers.add(parsed[1])
  }
  if (drivers.size > 32) throw new Error('GUIDE_PROBE_LIMIT: Git 内容过滤器数量超出本版范围')
  const options = [...gitOptions]
  for (const driver of drivers) for (const [key, value] of [['clean', ''], ['smudge', ''], ['process', ''], ['required', 'false']]) options.push('-c', `filter.${driver}.${key}=${value}`)
  let result, rows
  if ((args.view ?? 'summary') === 'summary') {
    result = await query([...options, 'status', '--porcelain=v1', '-z', '--untracked-files=normal', '--ignore-submodules=all'])
    const parts = result.stdout.slice(0, OUTPUT_LIMIT).split('\0').filter(Boolean)
    rows = []
    for (let i = 0; i < parts.length && rows.length < 100; i++) {
      const status = parts[i].slice(0, 2), path = parts[i].slice(3)
      rows.push({ status, path, ...(/[RC]/.test(status) ? { from: parts[++i] ?? null } : {}) })
    }
  } else {
    const file = localPath(cwd, args.path, { missing: true })
    if (existsSync(file) && !lstatSync(file).isFile()) throw new Error('GUIDE_PROBE_PATH: diff 只接受单个文件')
    if (relative(cwd, file).split(sep).includes('.git')) throw new Error('GUIDE_PROBE_PATH: 不查询 Git 内部文件')
    result = await query([...options, 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--ignore-submodules=all',
      ...(args.stage === 'index' ? ['--cached'] : []), '--', relative(cwd, file).replaceAll('\\', '/')])
  }
  const partial = result.truncated || result.stdout.length > OUTPUT_LIMIT || (rows?.length ?? 0) >= 100
  return { status: partial ? 'partial' : 'observed', gitVersion: version.stdout.trim(), gitExecutable: program, view: args.view ?? 'summary',
    ...(rows ? { entries: rows } : { path: args.path, stage: args.stage ?? 'worktree', diff: result.stdout.slice(0, OUTPUT_LIMIT) }),
    incomplete: partial, disabledContentFilters: drivers.size,
    limits: '只查询本地当前工作区；禁用外部处理与内容过滤器，差异不使用其转换结果。未跟踪目录可汇总显示，无差异不代表测试或验收通过。' }
}

export function createProbeTool({ ctx }) {
  return defineTool({ name: 'guide_probe', description: '只读项目诊断。project 读取固定清单声明；changes 查看当前 Git 根目录状态或指定单文件差异。没有自由命令，不运行项目代码、编译器或测试，不写工作区，不签发验收回执。讨论模式可用。',
    parameters: { kind: { type: 'string', enum: ['project', 'changes'], required: true },
      view: { type: 'string', enum: ['summary', 'diff'] }, path: { type: 'string' }, stage: { type: 'string', enum: ['worktree', 'index'] } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true }, status: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
    async execute(args, exec) {
      try {
        if (Object.keys(args).some(key => !['kind', 'view', 'path', 'stage'].includes(key)) || !['project', 'changes'].includes(args.kind)) throw new Error('GUIDE_PROBE_ARGS: 只允许 project/changes，不接受命令或环境参数')
        if (args.kind === 'project' && Object.keys(args).some(key => key !== 'kind')
          || args.view !== undefined && !['summary', 'diff'].includes(args.view)
          || args.stage !== undefined && !['worktree', 'index'].includes(args.stage)
          || (args.view ?? 'summary') === 'summary' && (args.path !== undefined || args.stage !== undefined)
          || args.view === 'diff' && typeof args.path !== 'string') throw new Error('GUIDE_PROBE_ARGS: project 无附加参数；summary 不接受路径；diff 需要单个相对文件路径')
        if (!exec.agent?.session?.header?.cwd) throw new Error('GUIDE_PROBE_CWD: 缺少明确工作区')
        const cwd = realpathSync(exec.agent.session.header.cwd)
        const facts = args.kind === 'project' ? { status: 'observed', project: projectFacts(cwd) } : await changes(ctx, exec, cwd, args)
        return { ok: ['observed', 'partial'].includes(facts.status), ...facts, cwd, observedAt: new Date().toISOString(),
          evidenceRole: 'diagnostic-only', persisted: false, grantsAuthority: false }
      } catch (error) { return { ok: false, status: 'unavailable', message: error.message, persisted: false, evidenceRole: 'diagnostic-only', grantsAuthority: false } }
    } })
}
