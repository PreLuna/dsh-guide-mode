import { defineTool } from '../define-tool.js'
import { readCurrentStatus, renderCurrentStatus } from '../status-report.js'
export function createControlTool(deps) {
  const { runtime } = deps
  return defineTool({ name: 'guide_control', description: '重新读取当前项目版本、工作项/验收状态及真实权限、失败预算和近期回执摘要，或主动暂停。status 只读。失败预算按真人授权累计，只有真人 plan/execute 重新授权归零。此工具不能自授权限或恢复暂停。',
    parameters: { action: { type: 'string', enum: ['status', 'pause'], required: true } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true }, status: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.message ?? renderCurrentStatus(value.currentState, { receipts: true }) }] },
    async execute(args, exec) {
      try {
        if (args.action === 'pause') await runtime.record(exec, state => ({ ...state, paused: true, mode: 'discuss', grant: null, reason: '指导主动暂停' }))
        const currentState = await readCurrentStatus(deps, exec)
        return { ok: currentState.available, status: currentState.available ? 'runtime' : 'rejected', currentState,
          runtime: runtime.stateFor(exec.agent.session), blockedReason: currentState.execution?.blockedReason ?? null }
      } catch (error) { return { ok: false, status: 'rejected', message: error.message } }
    } })
}
