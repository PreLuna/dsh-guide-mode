import { randomUUID } from 'node:crypto'
import { defineTool } from '../define-tool.js'
import { taskDigest } from '../runtime.js'

const ACTIONS = new Set(['discuss', 'plan', 'execute'])

/** Whether one action may target this work item, using the command gates as data. */
export function proposalVerdict(item, action) {
  if (!item) return 'GUIDE_PROPOSE_UNKNOWN_ITEM'
  if (item.status === 'deferred') return 'GUIDE_PROPOSE_DEFERRED'
  if (action === 'execute') {
    if (item.status === 'blocked') return 'GUIDE_PROPOSE_BLOCKED'
    if (item.goalRelevance !== undefined && item.goalRelevance !== 'current') return 'GUIDE_PROPOSE_OUT_OF_SCOPE'
    if (Array.isArray(item.preconditions) && item.preconditions.some(entry => entry.status !== 'met')) {
      return 'GUIDE_PROPOSE_PRECONDITION'
    }
  }
  if (action !== 'discuss' && item.status === 'verified') return 'GUIDE_PROPOSE_VERIFIED'
  return null
}

/**
 * W5-PROPOSE: record a structured recommendation the panel can turn into the
 * existing command with one click. This tool creates no authority; the command
 * the user sends remains the only grant source.
 */
export function createProposeTool({ store, runtime }) {
  return defineTool({
    name: 'guide_propose',
    description: '把“建议的下一步”写成面板可一键发送的提案（action + 工作项 + 理由）。提案不是授权：用户点击后仍发送原 /guide-mode 命令，命令才产生 grant。只在读完简报、需要用户确认动作时使用。',
    parameters: {
      action: { type: 'string', enum: ['discuss', 'plan', 'execute'], required: true },
      workItemId: { type: 'string', required: true },
      reason: { type: 'string', required: true, description: '给用户看的一句话理由' },
      task: { type: 'string', description: '可选：随命令附带的后续任务' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { status: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.message
        ?? (value.status === 'proposed'
          ? `已建议：${value.proposal.action} ${value.proposal.workItemId}。等待用户点击或自行发送命令；提案不产生授权。`
          : `提案状态：${value.status}`) }],
    },
    async execute(args, exec) {
      try {
        if (!ACTIONS.has(args.action)) return { ok: false, status: 'rejected', message: 'GUIDE_PROPOSE_INVALID: action 必须是 discuss/plan/execute' }
        const itemId = typeof args.workItemId === 'string' ? args.workItemId.trim() : ''
        const reason = typeof args.reason === 'string' ? args.reason.trim() : ''
        if (itemId === '' || reason === '') return { ok: false, status: 'rejected', message: 'GUIDE_PROPOSE_INVALID: workItemId 和 reason 必填' }
        const record = await store.read(exec)
        if (!record.exists) return { ok: false, status: 'rejected', message: 'GUIDE_STATE_MISSING: 没有项目简报，无法提出动作提案' }
        const item = record.state.workItems.find(entry => entry.id === itemId)
        const verdict = proposalVerdict(item, args.action)
        if (verdict !== null) {
          return { ok: false, status: 'rejected', message: `${verdict}: 该工作项当前不适合提议 ${args.action}` }
        }
        const proposal = {
          id: randomUUID(),
          action: args.action,
          workItemId: itemId,
          reason,
          task: typeof args.task === 'string' && args.task.trim() !== '' ? args.task.trim() : null,
          digest: taskDigest(record.state, itemId),
          at: new Date().toISOString(),
        }
        await runtime.record(exec, state => ({ ...state, proposal }))
        return { ok: true, status: 'proposed', proposal }
      } catch (error) {
        return { ok: false, status: 'rejected', message: `${error.code ?? 'GUIDE_PROPOSE_ERROR'}: ${error.message}` }
      }
    },
  })
}
