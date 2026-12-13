/** Computed recommendation. No project writes in any mode. */
import { defineTool } from '../define-tool.js'
import { selectNext } from '../engine/index.js'
import { rememberState } from '../state-block.js'
import { briefRead, recordBriefRead } from '../runtime.js'
/** W5-PLAN: planning is required before starting work whose standard is missing. */
export function planFirstOf(state, next) {
  if (next === null || next === undefined) return null
  if (next.kind !== 'start' && next.kind !== 'continue') return null
  const item = (state.workItems ?? []).find(entry => entry.id === next.workItemId)
  if (item === undefined) return null
  const reasons = []
  if (typeof item.completionCriteria !== 'string' || item.completionCriteria.trim() === '') reasons.push('缺少完成标准')
  if (!Array.isArray(item.acceptanceCriteria)
    || item.acceptanceCriteria.filter(criterion => criterion?.required !== false).length === 0) {
    reasons.push('缺少验收条目')
  }
  if (!Array.isArray(item.changeRefs) || item.changeRefs.length === 0) reasons.push('没有 OpenSpec 变更引用')
  return reasons.length === 0 ? null : { required: true, workItemId: item.id, reasons }
}

export function createNextTool({ store, cache, runtime }) {
  return defineTool({ name: 'guide_next', description: '只读计算现在能行动的下一步；阻塞、暂缓及未来项进入等待。不创建任务，不改变用户焦点，不持久化 next。',
    parameters: { avoid: { type: 'array', items: { type: 'string' } } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { status: { type: 'string', required: true } } },
      render: (_args, value) => {
        const base = value.status === 'needs-coverage' && value.next
          ? `${value.message}\n待核对候选：${value.next.action}\n理由：${value.next.why}\n完成条件：${value.next.criteria}`
          : value.message ?? value.next?.action ?? value.reason ?? value.status
        const plan = value.planFirst?.required
          ? `\nplan-first：${value.planFirst.reasons.join('；')}。先补齐计划与标准，再提议执行。`
          : ''
        return [{ type: 'text', text: base + plan }]
      } },
    async execute(args, exec) {
      try {
        const record = await store.read(exec)
        if (!record.exists) return { status: 'missing', message: 'status missing：没有项目简报。先问用户项目目标和第一版范围（1–2 个影响判断的问题），不替用户编造；推荐用户在指导面板点“一键创建项目简报”，或由用户发送 /guide-mode setup 项目目标。模型不创建 .guide/PROJECT.md，setup 也不是 plan/execute 授权。' }
        const fresh = await store.freshness(record, exec)
        if (fresh.stale) return { status: 'needs-refresh', message: `依据待核实：${fresh.staleReason}。请只读核对相关来源；guide_brief(read) 会重算新鲜度，但不会写回观察覆盖，不能据此声称事实已更新。` }
        const result = selectNext(record.state)
        rememberState(cache, exec, record.state)
        const brief = briefRead(record.state)
        await recordBriefRead(runtime, exec, record.state)
        if (result.next && args.avoid?.includes(result.next.workItemId)) return { status: 'avoided', reason: '用户明确不想做当前建议的工作项', alternatives: result.alternatives ?? [], persisted: false, brief }
        if (fresh.coverage === 'state-behind-thread') return { status: 'needs-coverage', ...result, planFirst: planFirstOf(record.state, result.next), persisted: false, brief,
          message: '简报的观察记录尚未覆盖本会话。下列候选仅依据已保存的项目记录；先只读核对影响当前问题的文件和消息，再说明事实与暂定建议。不必为了回答问题先写回观察或索要权限；不能把候选当作已核实结论、执行授权或通过证明。' }
        return { status: result.next ? 'ready' : result.needsSetup ? 'needs-setup' : result.needsConditions ? 'needs-conditions' : result.paused ? 'paused' : result.conclude ? 'concluded' : 'waiting',
          ...result, planFirst: planFirstOf(record.state, result.next), persisted: false, brief }
      } catch (error) { return { status: 'error', message: `${error.code ?? 'GUIDE_ERROR'}: ${error.message}` } }
    },
  })
}
