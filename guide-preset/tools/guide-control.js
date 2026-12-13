import { defineTool } from '../define-tool.js'
import { matrixSummary, renderMatrixSummary } from '../permissions.js'
import { renderLastUndo } from '../snapshot.js'
import { readCurrentStatus, renderCurrentStatus } from '../status-report.js'
export function createControlTool(deps) {
  const { runtime } = deps
  return defineTool({ name: 'guide_control', description: '重新读取当前项目版本、工作项/验收状态及真实权限、失败预算、近期回执摘要和紧凑权限分层表，或主动暂停。status 只读，权限摘要只是策略数据，不是新的授权来源。最近撤销只描述用户已做的文件撤销，不改变模式或授权。失败预算按真人授权累计，只有真人 plan/execute 重新授权归零。此工具不能自授权限或恢复暂停。',
    parameters: { action: { type: 'string', enum: ['status', 'pause'], required: true } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true }, status: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.message ?? [renderCurrentStatus(value.currentState, { receipts: true }),
        renderMatrixSummary(value.permissions), renderLastUndo(value.runtime?.lastUndo)].filter(Boolean).join('\n') }] },
    async execute(args, exec) {
      try {
        if (args.action === 'pause') await runtime.record(exec, state => ({ ...state, paused: true, mode: 'discuss', grant: null, delegation: null, proposal: null, reason: '指导主动暂停' }))
        const currentState = await readCurrentStatus(deps, exec)
        const currentRun = runtime.stateFor(exec.agent.session)
        return { ok: currentState.available, status: currentState.available ? 'runtime' : 'rejected', currentState,
          runtime: currentRun, blockedReason: currentState.execution?.blockedReason ?? null,
          permissions: matrixSummary(), lastUndo: currentRun.lastUndo ?? null }
      } catch (error) { return { ok: false, status: 'rejected', message: error.message, permissions: matrixSummary() } }
    } })
}
