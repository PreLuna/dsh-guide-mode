/** Computed recommendation. No project writes in any mode. */
import { defineTool } from '../define-tool.js'
import { selectNext } from '../engine/index.js'
import { rememberState } from '../state-block.js'
import { briefRead, recordBriefRead } from '../runtime.js'

const requiredCriteria = item => (item.acceptanceCriteria ?? []).filter(criterion => criterion.required !== false)

/** Only missing standards require planning. Tooling is a separate recommendation. */
export function planFirstOf(state, next) {
  if (next === null || next === undefined) return null
  if (next.kind !== 'start' && next.kind !== 'continue') return null
  const item = (state.workItems ?? []).find(entry => entry.id === next.workItemId)
  if (item === undefined) return null
  const reasons = []
  if (typeof item.completionCriteria !== 'string' || item.completionCriteria.trim() === '') reasons.push('缺少完成标准')
  if (!Array.isArray(item.acceptanceCriteria) || requiredCriteria(item).length === 0) {
    reasons.push('缺少验收条目')
  }
  return reasons.length === 0 ? null : { required: true, workItemId: item.id, reasons }
}

// The route is a suggestion. An existing change remains the source of its tasks.
function routeFor(item, checks) {
  if (item.changeRefs?.length) return {
    route: 'spec',
    reason: `工作项已关联 OpenSpec 变更 ${item.changeRefs[0]}，要避免两份任务清单互相矛盾。`,
    action: '先对照变更里的任务和验收条目，找出还没覆盖的第一项。',
    alternative: '如果只想了解影响，可以先只读查看变更状态。',
  }
  const hasTest = checks.some(criterion => criterion.method === 'test')
  if (hasTest || /开发|重构|修复.{0,12}(?:错误|故障|缺陷)|代码|脚本|数据库|接口|编程|\b(?:api|bug|refactor|implement|debug)\b/iu.test(item.title)) return {
    route: 'development',
    reason: hasTest ? '已有必需测试，可以用它对照修改前后的行为。' : '任务可能涉及程序改动，先确定怎样复现和验证，方便发现回归。',
    action: hasTest ? '核对测试绑定和预期结果，再提出最小改动。' : '先找一个可复现的输入，写明目前结果与预期结果。',
    alternative: '如果跨多个模块或涉及兼容性，先讨论是否采用变更规范。',
  }
  return {
    route: 'light',
    reason: '当前没有关联变更或必需的自动测试，可以先用一个实例核对目标。',
    action: '先在对话里给一个最小示例，请用户对照实际使用场景检查。',
    alternative: '如果示例不能覆盖关键情况，再拆出需要单独核对的步骤。',
  }
}

/** Explain a single eligible action, without changing the engine ranking or granting permission. */
export function guidanceFor(state, next, planFirst = planFirstOf(state, next)) {
  if (!next) return null
  if (next.kind === 'unknown') return {
    route: 'light', reason: next.why, action: '先查已有记录，只问仍影响选择的那一个问题。',
    question: state.unknowns.find(entry => entry.id === next.unknownId)?.question ?? null,
    alternative: '暂时没有答案时，说明哪些工作可以独立推进。',
    verification: '确认这个决定解决了原来的分歧，再按已有权限记录结论。',
  }
  const item = state.workItems.find(entry => entry.id === next.workItemId)
  if (!item) return null
  const checks = requiredCriteria(item)
  const route = routeFor(item, checks)
  if (planFirst) {
    const missingGoal = !item.completionCriteria?.trim()
    return {
      ...route, reason: `${planFirst.reasons.join('、')}，现在还不能判断怎样才算做完。`,
      action: '先根据已知目标提出一条可观察的标准。由用户在面板确认，或在已有规划权限内按用户意见写入。',
      question: missingGoal ? '做完以后，希望使用者能独立完成什么事？' : '做哪个实际操作，能证明达到了这条标准？',
      verification: '检查完成标准和至少一条必需验收条目是否都已写清。',
    }
  }
  const methods = { user: '请用户亲自试用', review: '逐条审查', test: '核对绑定测试的回执' }
  const first = checks[0]
  const verification = first
    ? `先${methods[first.method]}，核对「${first.text}」。${checks.length > 1 ? `共 ${checks.length} 条必需要求，逐条查证后再汇总。` : '最后在授权范围内用 guide_verify 汇总。'}`
    : '先核对验收要求是否齐全，不能仅凭已完成状态宣告通过。'
  if (next.kind === 'verify') return {
    route: route.route, reason: next.why, action: '核对现有回执是否对应最新版本，只补缺失或失效的证据。',
    alternative: '若实际结果不符，先记录差异，暂缓确认。', verification, question: null,
  }
  return { ...route, verification, question: null }
}

function renderGuidance(guide) {
  if (!guide) return ''
  return [guide.reason, guide.action, guide.question, guide.verification, guide.alternative].filter(Boolean).join('\n')
}

export function createNextTool({ store, cache, runtime }) {
  return defineTool({ name: 'guide_next', description: '只读计算可行动的下一步和建议流程，给出理由、替代方案与验收方式。阻塞、暂缓及未来项进入等待。不创建任务，不改变用户焦点，不持久化 next。',
    parameters: { avoid: { type: 'array', items: { type: 'string' } } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { status: { type: 'string', required: true } } },
      render: (_args, value) => {
        const base = value.status === 'needs-coverage' && value.next
          ? [value.message, `待核对候选：${value.next.action}`, value.next.why, value.next.criteria].filter(Boolean).join('\n')
          : value.message ?? value.next?.action ?? value.reason ?? value.status
        return [{ type: 'text', text: [base, renderGuidance(value.guidance)].filter(Boolean).join('\n') }]
      } },
    async execute(args, exec) {
      try {
        const record = await store.read(exec)
        if (!record.exists) return { status: 'missing', message: '还没有项目简报。目标或范围不清时先问一个关键问题，不替用户编造。在指导面板输入目标后，推荐“预览首项草案”再确认，也可点“一键创建项目简报”或由用户发送 /guide-mode setup 项目目标。模型不创建 .guide/PROJECT.md，建档不会授予规划或执行权限。' }
        const fresh = await store.freshness(record, exec)
        if (fresh.stale) return { status: 'needs-refresh', message: `依据待核实：${fresh.staleReason}。请只读核对相关来源；guide_brief(read) 会重算新鲜度，但不会写回观察覆盖，不能据此声称事实已更新。` }
        const result = selectNext(record.state)
        rememberState(cache, exec, record.state)
        const brief = briefRead(record.state)
        await recordBriefRead(runtime, exec, record.state)
        if (result.next && args.avoid?.includes(result.next.workItemId)) return { status: 'avoided', reason: '用户明确不想做当前建议的工作项', alternatives: result.alternatives ?? [], persisted: false, brief }
        const planFirst = planFirstOf(record.state, result.next)
        const recommendation = { ...result, planFirst, guidance: guidanceFor(record.state, result.next, planFirst), persisted: false, brief }
        if (fresh.coverage === 'state-behind-thread') return { status: 'needs-coverage', ...recommendation,
          message: '简报的观察记录尚未覆盖本会话。下列候选仅依据已保存的项目记录；先只读核对影响当前问题的文件和消息，再说明事实与暂定建议。不必为了回答问题先写回观察或索要权限；不能把候选当作已核实结论、执行授权或通过证明。' }
        return { status: result.next ? 'ready' : result.needsSetup ? 'needs-setup' : result.needsConditions ? 'needs-conditions' : result.paused ? 'paused' : result.conclude ? 'concluded' : 'waiting',
          ...recommendation }
      } catch (error) { return { status: 'error', message: `${error.code ?? 'GUIDE_ERROR'}: ${error.message}` } }
    },
  })
}
