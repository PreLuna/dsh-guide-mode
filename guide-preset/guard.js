/** Finite supported tool surface. Unknown capabilities fail closed in guide scope. */
import { relative, resolve, isAbsolute } from 'node:path'
import { existsSync, realpathSync } from 'node:fs'
import { USER_SKILLS, CONSENT_SKILLS } from './engine/skill-policy.js'
import { SELECTED_BMAD, taskDigest } from './runtime.js'
import { capture as captureSnapshot } from './snapshot.js'
import { matchesScope } from './tools/checkpoint-scope.js'
import { isProtectedSearchRoot, isSkillPath, loadedSkillCovers } from './skill-access.js'

const READ_TOOLS = new Set(['read', 'read_image', 'glob', 'grep', 'ls', 'list_directory', 'web_search', 'web_fetch', 'web', 'search', 'fetch', 'ask_user_question'])
const NETWORK_TOOLS = new Set(['web_search', 'web_fetch', 'web', 'search', 'fetch'])
const GUIDE_TOOLS = new Set(['guide_brief', 'guide_next', 'guide_prepare', 'guide_update', 'guide_openspec', 'guide_check', 'guide_verify', 'guide_control', 'guide_probe', 'guide_ask', 'guide_propose', 'guide_mode',
  // guide_repo is the 13th read-only tool (auto). Read-only enforcement stays
  // inside the tool; it is not treated as an unknown capability here.
  'guide_repo'])
const WRITES = new Set(['write', 'edit', 'apply_patch'])
const SHELLS = new Set(['pwsh', 'bash'])

export function within(root, target) {
  const path = relative(resolve(root), resolve(target))
  return path === '' || path !== '..' && !path.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) && !isAbsolute(path)
}

/**
 * Resolve a read/search target for the guard. Glob patterns are reduced to the
 * literal prefix before the first wildcard so a broad pattern cannot hide an
 * ancestor skill root.
 */
function readTarget(session, value) {
  if (typeof value !== 'string' || value.trim() === '') return value
  const cwd = session.header.cwd
  const absolute = isAbsolute(value) ? value : resolve(cwd, value)
  return absolute
}

function searchTarget(session, name, value) {
  if (name !== 'glob' || typeof value !== 'string' || value.trim() === '') return readTarget(session, value)
  const absolute = readTarget(session, value)
  const wildcard = absolute.search(/[*?[{]/)
  return wildcard < 0 ? absolute : absolute.slice(0, wildcard)
}

export function createGuideGuard({ cache, runtime, config }) {
  return exec => {
    const name = exec.name
    // --- W2 networkRead gate: kept self-contained so later guard.js work does not merge into it. ---
    if (config?.networkRead === 'off' && NETWORK_TOOLS.has(name)) {
      return 'GUIDE_NETWORK_DISABLED: 当前配置 networkRead=off，网络读取工具已关闭；请用户确认并修改配置后重试'
    }
    // --- end W2 networkRead gate ---
    if (GUIDE_TOOLS.has(name)) return undefined
    const session = exec.agent?.session
    if (READ_TOOLS.has(name)) {
      // W3: the effect table gates loading, so an unreviewed skill body must
      // not be obtainable through a plain file read either. Resources under a
      // skill loaded in this session stay readable.
      if (session) {
        const targets = []
        const args = exec.arguments ?? {}
        if (typeof args.file_path === 'string') targets.push(readTarget(session, args.file_path))
        if (typeof args.path === 'string') targets.push(searchTarget(session, name, args.path))
        if (name === 'glob' && typeof args.pattern === 'string') {
          targets.push(searchTarget(session, 'glob', args.pattern))
          // A relative pattern without `path` searches the session cwd.
          if (typeof args.path !== 'string' && !isAbsolute(args.pattern)) targets.push(resolve(session.header.cwd))
        }
        if (name === 'grep' && typeof args.path !== 'string') {
          // A pathless grep searches the session cwd; check that default root too.
          targets.push(resolve(session.header.cwd))
        }
        for (const target of targets) {
          const protectedTarget = name === 'glob' || name === 'grep'
            ? isProtectedSearchRoot(target)
            : isSkillPath(target)
          if (!protectedTarget) continue
          if (!loadedSkillCovers(session, target)) return 'GUIDE_SKILL_READ_BLOCKED: 技能正文/资源只能通过 guide_prepare 按效果与授权级别加载；请先准备技能，或由用户发送 /技能名；搜索请显式指定范围更窄的 path'
        }
      }
      return undefined
    }
    if (!session) return 'GUIDE_RUNTIME_UNAVAILABLE: 指导工具必须在会话内执行'
    const run = runtime.stateFor(session)
    if (name === 'skill') {
      const skill = exec.arguments?.name ?? ''
      if (/^(bmad-|gds-)/.test(skill) && !SELECTED_BMAD.includes(skill)) return 'GUIDE_SKILL_BLOCKED: 本版仅开放精选 BMAD 专业技能；自主构建和模块管理不属于指导试点'
      if (USER_SKILLS.includes(skill) && !run.userSkills.includes(skill)) return `GUIDE_USER_SKILL: 请由用户发送 /${skill}，工具参数不能代替用户启动`
      if (CONSENT_SKILLS.includes(skill) && !run.userSkills.includes(skill)) return `GUIDE_SKILL_CONSENT: 请用户发送 /${skill} 以确认本次加载`
      // W3: the reviewed effect table and authorization gate live in
      // guide_prepare. The raw `skill` tool cannot see source/provider, so it
      // must not become a second, unreviewed load path; user `/name` injection
      // is unaffected and remains the escape hatch.
      return 'GUIDE_SKILL_USE_PREPARE: 指导会话里模型加载技能统一走 guide_prepare（效果审查 + 授权级别）；用户 /技能名 仍由宿主直接注入'
    }
    if (!WRITES.has(name) && !SHELLS.has(name)) {
      return `GUIDE_UNSUPPORTED_TOOL: ${name} 尚未纳入指导模式的受控工具集合；请使用已有指导工具或交接给主会话`
    }
    const state = cache.get(session)
    if (!state) return 'GUIDE_BRIEF_REQUIRED: 先读取项目简报'
    const shell = SHELLS.has(name)
    const workItemId = run.grant?.workItemId ?? run.delegation?.workItemId ?? ''
    // verify is below execute, so its shell check runs at plan level first (which
    // still enforces pause/digest/budget) and is refused explicitly below. The
    // bound tests themselves are admitted via GUIDE_TOOLS and gated inside
    // guide_check with the verify level.
    try { runtime.requireMode(exec, state, workItemId, shell && run.mode !== 'verify' ? 'execute' : 'plan') }
    catch (error) { return error.message }
    if (shell && run.mode === 'verify') {
      return `GUIDE_AUTH_REQUIRED: verify 授权只允许通过 guide_check 运行已绑定验收测试，不允许任意 shell（${name}）；需要用户重新发送 /guide-mode execute ${workItemId || '<工作项>'}`
    }
    // --- W6 per-turn checkpoint: only a standing execute delegation needs one. ---
    // A user `/guide-mode execute` grant keeps the W2/W5 behavior and needs no
    // per-turn checkpoint, so existing grant-path tests and ordinary execution
    // do not change. In a standing execute delegation every write/edit/pwsh/bash
    // needs a continue checkpoint from the current turn, the same work item and
    // the current taskDigest. guide_check tests are deliberately exempt.
    if (run.mode === 'execute' && run.delegation?.scope === 'execute'
      && (name === 'write' || name === 'edit' || SHELLS.has(name))) {
      const checkpoint = run.checkpoint
      let valid = false
      if (checkpoint?.workItemId === workItemId && checkpoint?.turnSeq === run.turnSeq) {
        try { valid = checkpoint.digest === taskDigest(state, workItemId) } catch { valid = false }
      }
      if (!valid) return 'GUIDE_CHECKPOINT_REQUIRED: 请用 guide_ask(kind=checkpoint) 列出 actions 并取得用户继续确认'
      if (!matchesScope(checkpoint, session.header.cwd, name, exec.arguments)) {
        return 'GUIDE_CHECKPOINT_SCOPE: 工具、目标文件或命令不在本轮确认范围内。请用 guide_ask(kind=checkpoint) 更新 actions 后重新确认'
      }
    }
    // --- end W6 per-turn checkpoint ---
    if (shell) return undefined // An explicit execute grant permits shell; host sandbox/approval still applies.
    if (name === 'apply_patch') return 'GUIDE_PATCH_UNSUPPORTED: 请使用 write/edit；本版不解析多文件补丁授权范围'
    const raw = exec.arguments?.file_path ?? exec.arguments?.path
    const cwd = session.header.cwd
    if (typeof raw !== 'string' || !within(cwd, resolve(cwd, raw))) return 'GUIDE_PATH: 写入目标必须位于当前工作区'
    if (exec.arguments?.file_path && exec.arguments?.path && exec.arguments.file_path !== exec.arguments.path) return 'GUIDE_PATH: 文件参数指向不同目标'
    let ancestor = resolve(cwd, raw)
    while (!existsSync(ancestor)) { const parent = resolve(ancestor, '..'); if (parent === ancestor) break; ancestor = parent }
    try { if (!within(realpathSync(cwd), realpathSync(ancestor))) return 'GUIDE_PATH: 写入路径通过链接越过工作区' } catch { return 'GUIDE_PATH: 无法核实目标路径' }
    const path = relative(cwd, resolve(cwd, raw)).replaceAll('\\', '/').toLowerCase()
    if (path === '.guide' || path.startsWith('.guide/') || path === '.git' || path.startsWith('.git/')) return 'GUIDE_PROTECTED_STATE: 指导记录只能通过 guide_* 工具修改'
    if ((run.mode === 'plan' || run.mode === 'verify') && !path.startsWith('openspec/') && !path.startsWith('_bmad-output/')) {
      return run.mode === 'verify'
        ? 'GUIDE_AUTH_REQUIRED: verify 授权只允许写 openspec/ 和 _bmad-output/；写代码或任意文件需要 execute 授权'
        : 'GUIDE_PLAN_ONLY: 规划授权只允许写 openspec/ 和 _bmad-output/，不能修改代码'
    }
    // --- W2 snapshot compensation: after every mode/path/grant check passed; a failed
    // snapshot denies the write because the compensation is what makes the grant safe. ---
    try {
      captureSnapshot(exec, { path: raw, workItemId: run.grant?.workItemId ?? '', mode: run.mode, tool: name })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return message.startsWith('GUIDE_SNAPSHOT_') ? message
        : `GUIDE_SNAPSHOT_FAILED: 写前快照失败，已拒绝本次写入：${message}`
    }
    // --- end W2 snapshot compensation ---
    return undefined
  }
}

export function registerGuideGuard(ctx, deps) {
  // The asynchronous preflight refreshes external edits before the synchronous monotonic guard.
  ctx.on?.('tools/pre-execute', async (exec, next) => {
    if (!GUIDE_TOOLS.has(exec.name) && !READ_TOOLS.has(exec.name)) {
      try {
        const record = await deps.store.read(exec)
        if (record.exists) deps.cache.set(exec.agent.session, record.state)
        else deps.cache.delete(exec.agent.session)
      } catch { deps.cache.delete(exec.agent?.session) }
    }
    return next()
  })
  ctx.tools.guard(createGuideGuard(deps))
}
