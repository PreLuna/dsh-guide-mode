import { defineTool } from '../define-tool.js'
import { delegationSelfRebased, taskDigest } from '../runtime.js'

const MODES = ['discuss', 'plan', 'verify', 'execute']
const SCOPES = ['plan', 'verify', 'execute']

/**
 * W6-STANDING: consume a user `/guide-mode delegate plan|verify|execute <item>`
 * command.
 *
 * The command is the only place a delegation is created. This tool may switch
 * discuss↔the delegation's original scope inside it and nothing else: it never
 * writes a grant, never enters another scope, and a changed item digest or a
 * user pause ends the delegation. Plan/verify delegations follow this session's
 * document-only edits (self-rebase); an execute delegation ends on any brief
 * change.
 */
export function createModeTool({ store, runtime }) {
  return defineTool({
    name: 'guide_mode',
    description: '在用户 /guide-mode delegate plan|verify|execute <工作项> 的 standing 委托内切换 discuss↔原 scope；不能升级到其他 scope，不能创建或新增授权。换项、范围变化、execute 委托的标准变化或用户 pause 后委托失效，必须重新由用户发送命令。',
    parameters: { to: { type: 'string', enum: MODES, required: true } },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { status: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.message
        ?? (value.status === 'mode' ? `已切换为 ${value.mode}（standing 委托内，不产生新授权）` : `模式切换失败：${value.status}`) }],
    },
    async execute(args, exec) {
      try {
        if (!MODES.includes(args.to)) {
          return { ok: false, status: 'rejected', message: 'GUIDE_MODE_INVALID: to 只能是 discuss、plan、verify 或 execute' }
        }
        const target = args.to
        const run = runtime.stateFor(exec.agent.session)
        if (run.paused) {
          return { ok: false, status: 'rejected', message: 'GUIDE_MODE_PAUSED: 当前已暂停；模型不能自行恢复，请用户重新发送命令' }
        }
        const delegation = run.delegation
        if (delegation === null || delegation === undefined || !SCOPES.includes(delegation.scope)) {
          return { ok: false, status: 'rejected', message: 'GUIDE_DELEGATION_REQUIRED: 没有 standing 委托；请用户先发送 /guide-mode delegate plan|verify|execute <工作项>' }
        }
        if (run.grant !== null) {
          return { ok: false, status: 'rejected', message: 'GUIDE_DELEGATION_GRANT: 当前已有独立授权；standing 委托只允许 discuss↔原 scope，请用户重新发送命令' }
        }
        if (target !== 'discuss' && target !== delegation.scope) {
          return { ok: false, status: 'rejected', message: target === 'execute'
            ? `GUIDE_MODE_UPGRADE: ${delegation.scope} 委托不能升级到 execute；execute 必须由用户单独发送 /guide-mode delegate execute ${delegation.workItemId}`
            : `GUIDE_MODE_UPGRADE: ${delegation.scope} 委托只能回到 ${delegation.scope} 或 discuss，不能切换到 ${target}` }
        }
        const record = await store.read(exec)
        if (!record.exists) return { ok: false, status: 'rejected', message: 'GUIDE_STATE_MISSING: 没有项目简报' }
        const item = record.state.workItems.find(entry => entry.id === delegation.workItemId)
        if (item === undefined) return { ok: false, status: 'rejected', message: 'GUIDE_DELEGATION_EXPIRED: 委托的工作项已不存在' }
        const matches = taskDigest(record.state, item.id) === delegation.digest
          || delegationSelfRebased(delegation, record.state, item.id, run.sessionId)
        if (!matches) {
          return { ok: false, status: 'rejected', message: delegation.scope === 'execute'
            ? 'GUIDE_DELEGATION_EXPIRED: execute 委托不回基；工作项标准或范围已变化，请用户重新委托'
            : 'GUIDE_DELEGATION_EXPIRED: 工作项的范围已变化；文档字段之外的改动或其它会话的写入会使委托失效，请用户重新委托' }
        }
        if (item.status === 'deferred' || item.status === 'verified'
          || (item.goalRelevance !== undefined && item.goalRelevance !== 'current')) {
          return { ok: false, status: 'rejected', message: 'GUIDE_DELEGATION_INELIGIBLE: 该工作项当前不能进入此模式' }
        }
        if (delegation.scope !== 'plan' && (item.status === 'blocked'
          || item.preconditions?.some(entry => entry.status !== 'met'))) {
          return { ok: false, status: 'rejected', message: 'GUIDE_DELEGATION_INELIGIBLE: verify/execute 委托要求工作项未阻塞且前置条件已满足' }
        }
        const mode = target
        await runtime.record(exec, state => ({
          ...state,
          mode,
          phase: mode === 'discuss' ? 'aligning' : 'ready',
          grant: null,
          paused: false,
          proposal: null,
          checkpoint: null,
          reason: mode === 'discuss' ? '委托内回到讨论' : `委托内进入${mode === 'plan' ? '规划' : mode === 'verify' ? '验证' : '执行'}`,
        }))
        return { ok: true, status: 'mode', mode }
      } catch (error) {
        return { ok: false, status: 'rejected', message: `${error.code ?? 'GUIDE_MODE_ERROR'}: ${error.message}` }
      }
    },
  })
}
