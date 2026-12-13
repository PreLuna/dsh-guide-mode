/** Per-request guidance state block. Uses a tool-updated cache because fs is async. */

import { selectNext } from './engine/index.js'
import { renderIndexScope } from './read-report.js'

export const STATE_CONTEXT_NAME = 'guide:state'
export const STATE_CONTEXT_ORDER = 130

function clip(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

function renderState(state, maxChars, run) {
  const result = selectNext(state)
  const lines = []
  lines.push('【指导模式】')
  lines.push(`项目记录：v${state.version}；这是工具最近读取的缓存，后续工具的 currentState 更新时以新结果为准。`)
  const readVersion = Number.isSafeInteger(run?.briefVersion) ? run.briefVersion : null
  lines.push(readVersion === null
    ? '简报新鲜度：本会话尚未 guide_brief(read)；不要声称当前工作项状态。'
    : readVersion === state.version
      ? `简报新鲜度：最近读取 v${readVersion}（${run.briefReadAt ?? '时间未知'}）；这是缓存，文件可能已变化，状态结论前必须重新 guide_brief(read)。`
      : `简报新鲜度：本会话只读到 v${readVersion}，当前缓存已是 v${state.version}；状态结论前必须重新 guide_brief(read)。`)
  lines.push(`目标：${state.project.goal}`)
  const focus = state.workItems.find((item) => item.id === state.currentFocus)
  lines.push(`当前：${focus ? `${focus.id} ${focus.title}（${focus.status}）` : '未设置'}`)
  if (focus) lines.push(`验收：${focus.verification.status}；证据代次 ${focus.evidenceEpoch ?? 0}。测试通过不自动等于工作项已验收。`)
  if (result.next) {
    lines.push(`${state.basis.stale || state.basis.coverage !== 'current' ? '待核对候选' : '建议下一步'}：${result.next.action}（工作项 ${result.next.workItemId}）`)
    if (result.next.decision?.needed) lines.push(`需要用户决定：${result.next.decision.question}`)
  } else if (result.needsSetup) {
    lines.push('建议下一步：先澄清目标/范围，形成工作项草案')
  } else if (result.needsConditions) {
    lines.push('建议下一步：补前置条件或等待；不是结束')
  } else if (result.paused) {
    lines.push('当前：用户暂缓，暂停推进')
  } else if (result.conclude) {
    lines.push('当前：本轮范围已完成，没有当前可推进项；不要继续造任务')
  }
  if (result.waiting.length > 0) lines.push(`等待：${result.waiting.map((entry) => `${entry.id} ${entry.reason}`).join('；')}`)
  if (result.skipped.length > 0) lines.push(`跳过：${result.skipped.map((entry) => `${entry.id} ${entry.reason}`).join('；')}`)
  lines.push(`保存的依据：事实覆盖 ${state.basis.observedThrough.at}；证据检查时间 ${state.basis.evidenceCheckedAt ?? '未登记'}；覆盖 ${state.basis.coverage}${state.basis.stale ? `；待核实：${state.basis.staleReason}` : ''}`)
  if (focus) lines.push(renderIndexScope(focus.evidence.length, focus.id))
  if (state.conflicts.length > 0) lines.push(`待核实：${state.conflicts.filter((item) => item.status !== 'resolved').length} 条冲突未关闭`)
  lines.push('缓存不代表已核对最新文件或完整历史；按问题只读核对必要来源即可解释，写回另需已有权限。')
  return clip(lines.join('\n'), maxChars)
}

export function createStateCache() {
  return new WeakMap()
}

export function rememberState(cache, exec, state) {
  const session = exec?.agent?.session
  if (session !== null && session !== undefined) cache.set(session, state)
}

/**
 * Register the state block.
 * @param {object} ctx preset context.
 * @param {{config: object, cache: WeakMap}} deps
 */
export function registerStateBlock(ctx, deps) {
  const { config, cache, runtime } = deps
  return ctx.effect(() => ctx.systemPrompt.context({
    name: STATE_CONTEXT_NAME,
    order: STATE_CONTEXT_ORDER,
    text: (assemble) => {
      const session = assemble?.agent?.session
      if (session === null || session === undefined) return ''
      const run = runtime.stateFor(session)
      const state = cache.get(session)
      const blocked = state ? runtime.blockedReason?.({ agent: assemble.agent }, state) : run.grant ? 'authorization-unchecked' : 'authorization-required'
      const authorityId = run.grant?.workItemId ?? run.delegation?.workItemId ?? ''
      const delegation = run.delegation ? `；委托 ${run.delegation.scope}（standing）` : ''
      const authority = `【执行边界】模式 ${run.mode}；阶段 ${run.phase}；授权工作项 ${authorityId || '无'}${delegation}；${blocked ? `限制 ${blocked}；` : ''}${run.paused ? `已暂停：${run.reason.slice(0, 300)}；` : ''}本轮真人授权失败预算 ${run.failures[authorityId || run.lastCheck?.workItemId] ?? 0}/${config.failureThreshold}；仅真人 plan/execute 重新授权归零，模型不能授权或清零。${run.lastCheck?.cleanupConfirmed === false ? '进程清理未确认，先检查残留进程并重启宿主，在新会话继续。' : run.paused && run.lastCheck?.cleanupConfirmed === true ? '进程清理已确认，可在本会话由真人重新授权恢复。' : ''}\n`
      if (state === undefined) {
        return authority + '【指导模式】先 guide_brief(read)。没有 .guide/PROJECT.md：先问用户项目目标与第一版范围（1–2 个影响判断的问题），不替用户编造，不声称已有简报，不要用 write/edit 或文件系统创建它。推荐用户点面板“一键创建项目简报”；也可由用户发送 /guide-mode setup 目标。setup 只是建档，不是 plan/execute 授权；用户回答不是授权。建档前只讨论，不写文件。'
      }
      return authority + renderState(state, Math.max(300, config.maxStateBlockChars - authority.length), run)
    },
  }), 'guide.systemPrompt.context()')
}
