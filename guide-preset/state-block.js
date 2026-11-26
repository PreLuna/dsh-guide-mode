/** Per-request guidance state block. Uses a tool-updated cache because fs is async. */

import { selectNext } from './engine/index.js'

export const STATE_CONTEXT_NAME = 'guide:state'
export const STATE_CONTEXT_ORDER = 130

function clip(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

function renderState(state, maxChars) {
  const result = selectNext(state)
  const lines = []
  lines.push('【指导模式】')
  lines.push(`目标：${state.project.goal}`)
  const focus = state.workItems.find((item) => item.id === state.currentFocus)
  lines.push(`当前：${focus ? `${focus.id} ${focus.title}（${focus.status}）` : '未设置'}`)
  if (result.next) {
    lines.push(`建议下一步：${result.next.action}（工作项 ${result.next.workItemId}）`)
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
  lines.push(`依据：事实覆盖 ${state.basis.observedThrough.at}；证据检查 ${state.basis.evidenceCheckedAt ?? '未检查'}；覆盖 ${state.basis.coverage}${state.basis.stale ? `；过期：${state.basis.staleReason}` : ''}`)
  if (state.conflicts.length > 0) lines.push(`待核实：${state.conflicts.filter((item) => item.status !== 'resolved').length} 条冲突未关闭`)
  lines.push('简报是待核对的记录；结合当前用户要求、继承结论、相关代码和证据判断，发现差异先修正记录。')
  lines.push('流程：对齐事实 → 人话说明 → 一个下一步 → 技能/输入 → 执行/交接 → 检查 → 更新；不要凭记忆。')
  lines.push('规则：guide_next 不扩大范围；没有可行动事项时明确完成/等待/暂缓，不自动造任务；done ≠ verified；文件没变 ≠ 已验证。')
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
  const { config, cache } = deps
  return ctx.effect(() => ctx.systemPrompt.context({
    name: STATE_CONTEXT_NAME,
    order: STATE_CONTEXT_ORDER,
    text: (assemble) => {
      const session = assemble?.agent?.session
      if (session === null || session === undefined) return ''
      const state = cache.get(session)
      if (state === undefined) {
        return '【指导模式】尚未读取项目简报。先调用 guide_brief（read 或 init），再给下一步；不要凭记忆推荐。'
      }
      return renderState(state, config.maxStateBlockChars)
    },
  }), 'guide.systemPrompt.context()')
}
