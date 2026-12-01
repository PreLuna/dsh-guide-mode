/** Finite supported tool surface. Unknown capabilities fail closed in guide scope. */
import { relative, resolve, isAbsolute } from 'node:path'
import { existsSync, realpathSync } from 'node:fs'
import { USER_SKILLS, CONSENT_SKILLS } from './engine/skill-policy.js'
import { SELECTED_BMAD } from './runtime.js'

const READ_TOOLS = new Set(['read', 'read_image', 'glob', 'grep', 'ls', 'list_directory', 'web_search', 'web_fetch', 'web', 'search', 'fetch', 'ask_user_question'])
const GUIDE_TOOLS = new Set(['guide_brief', 'guide_next', 'guide_prepare', 'guide_update', 'guide_openspec', 'guide_check', 'guide_verify', 'guide_control', 'guide_probe'])
const WRITES = new Set(['write', 'edit', 'apply_patch'])
const SHELLS = new Set(['pwsh', 'bash'])
const PLANNING_SKILLS = new Set([...SELECTED_BMAD, 'openspec-propose', 'openspec-update-change', 'openspec-sync-specs', 'openspec-archive-change'])

export function within(root, target) {
  const path = relative(resolve(root), resolve(target))
  return path === '' || path !== '..' && !path.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) && !isAbsolute(path)
}

export function createGuideGuard({ cache, runtime }) {
  return exec => {
    const name = exec.name
    if (GUIDE_TOOLS.has(name) || READ_TOOLS.has(name)) return undefined
    const session = exec.agent?.session
    if (!session) return 'GUIDE_RUNTIME_UNAVAILABLE: 指导工具必须在会话内执行'
    const run = runtime.stateFor(session)
    if (name === 'skill') {
      const skill = exec.arguments?.name ?? ''
      if (/^(bmad-|gds-)/.test(skill) && !SELECTED_BMAD.includes(skill)) return 'GUIDE_SKILL_BLOCKED: 本版仅开放精选 BMAD 专业技能；自主构建和模块管理不属于指导试点'
      if (USER_SKILLS.includes(skill) && !run.userSkills.includes(skill)) return `GUIDE_USER_SKILL: 请由用户发送 /${skill}，工具参数不能代替用户启动`
      if (CONSENT_SKILLS.includes(skill) && !run.userSkills.includes(skill)) return `GUIDE_SKILL_CONSENT: 请用户发送 /${skill} 以确认本次加载`
      if (!PLANNING_SKILLS.has(skill)) return undefined
    } else if (!WRITES.has(name) && !SHELLS.has(name)) {
      return `GUIDE_UNSUPPORTED_TOOL: ${name} 尚未纳入指导模式的受控工具集合；请使用已有指导工具或交接给主会话`
    }
    const state = cache.get(session)
    if (!state) return 'GUIDE_BRIEF_REQUIRED: 先读取项目简报'
    try { runtime.requireMode(exec, state, run.grant?.workItemId ?? '', SHELLS.has(name) ? 'execute' : 'plan') }
    catch (error) { return error.message }
    if (name === 'skill') return undefined
    if (SHELLS.has(name)) return undefined // An explicit execute grant permits shell; host sandbox/approval still applies.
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
    if (run.mode === 'plan' && !path.startsWith('openspec/') && !path.startsWith('_bmad-output/')) return 'GUIDE_PLAN_ONLY: 规划授权只允许写 openspec/ 和 _bmad-output/，不能修改代码'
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
