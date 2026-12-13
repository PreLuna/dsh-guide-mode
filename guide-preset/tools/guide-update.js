/** Business edits only; authority and proof belong to host commands/checks. */
import { defineTool } from '../define-tool.js'
import { rememberState } from '../state-block.js'
import { CRITERION_SCHEMA } from './schemas.js'
const str = (required = false) => ({ type: 'string', ...(required ? { required: true } : {}) })
const strings = { type: 'array', items: str() }
const criteria = { type: 'array', items: CRITERION_SCHEMA }
const status = { type: 'string', enum: ['todo', 'doing', 'done', 'blocked', 'deferred'], required: true }
const shapes = {
  revise_work_item: { id: str(true), title: str(), why: str(), completionCriteria: str(), outcome: str(), acceptanceCriteria: criteria,
    goalRelevance: { type: 'string', enum: ['current', 'future', 'out-of-scope'] },
    preconditions: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { text: str(true), status: { type: 'string', enum: ['met', 'unmet', 'unknown'], required: true } } } } },
  document_work_item: { id: str(true), why: str(true), completionCriteria: str(true), outcome: str(),
    acceptanceCriteria: { type: 'array', items: CRITERION_SCHEMA, required: true } },
  set_project: { goal: str(), name: str(), nonGoals: strings, constraints: strings },
  set_status: { id: str(true), status, note: str() },
  add_decision: { question: str(true), choice: str(true), rationale: str(true), decidedBy: { type: 'string', enum: ['user', 'ai', 'shared'], required: true } },
  add_unknown: { question: str(true), affects: str(true), relevance: { type: 'string', enum: ['current', 'future'] } },
  resolve_unknown: { id: str(true), resolution: str(true) },
  set_focus: { id: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true } },
  record_observation: { sources: { ...strings, required: true } },
  add_work_item: { title: str(true), why: str(true), completionCriteria: str(), acceptanceCriteria: criteria,
    outcome: str(), parentWorkItemId: str(true), goalRelevance: { type: 'string', enum: ['current', 'future', 'out-of-scope'] },
    preconditions: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { text: str(true), status: { type: 'string', enum: ['met', 'unmet', 'unknown'], required: true } } } } },
}
// The host supports exact-one unions only. A flat payload plus action-specific
// runtime validation avoids overlapping unions such as {id} for focus/revision.
const payloadProperties = Object.fromEntries(Object.values(shapes).flatMap(shape => Object.entries(shape)).map(([key, value]) => {
  const field = { ...value }; delete field.required; return [key, field]
}))
export function createUpdateTool({ store, cache, runtime, readReceipt }) {
  return defineTool({ name: 'guide_update',
    description: '修改业务事实：目标、工作包、完成标准、决定、未决、焦点、观察来源。document_work_item 是元数据批量写：一次写全 why/完成标准/验收条目，避免多次标准变更各自失效一次授权；写完 plan 授权即因 digest 变化失效。权限只由真人命令产生，证据由 guide_check 签发，验收由 guide_verify 汇总。修改标准会使旧授权失效。OpenSpec 具体任务不要复制为工作项。',
    parameters: { action: { type: 'string', enum: Object.keys(shapes), required: true }, expectedVersion: { type: 'integer' },
      payload: { type: 'object', additionalProperties: false, required: true, properties: payloadProperties,
        description: Object.entries(shapes).map(([action, fields]) => `${action}: ${Object.keys(fields).join(', ')}`).join('; ') } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true }, status: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.message ?? `项目简报已更新至 v${value.version}。${value.conflicts?.length ? '有冲突待核实。' : ''}` }] },
    async execute(args, exec) {
      try {
        if (Object.keys(args).some(key => !['action', 'payload', 'expectedVersion'].includes(key))) throw new Error('GUIDE_CONTRACT_CHANGED: 已删除模型授权参数')
        const shape = shapes[args.action], payload = args.payload ?? {}
        if (!shape || Object.keys(payload).some(key => !Object.hasOwn(shape, key))) throw new Error('GUIDE_PAYLOAD_INVALID: action 或 payload 字段不属于当前业务接口')
        for (const [key, field] of Object.entries(shape)) if (field.required && !Object.hasOwn(payload, key)) throw new Error(`GUIDE_PAYLOAD_INVALID: 缺少 ${key}`)
        if (args.action === 'set_status' && !status.enum.includes(payload.status)) throw new Error('GUIDE_VERIFY_REQUIRED: verified 由验收结果产生')
        if (args.action === 'add_unknown' && typeof payload.affects !== 'string') throw new Error('GUIDE_PAYLOAD_INVALID: affects 必须是字符串')
        const before = await store.read(exec), run = runtime.stateFor(exec.agent.session)
        if (!before.exists) throw new Error('还没有项目简报：先问用户项目目标和第一版范围（1–2 个问题），再推荐用户点指导面板“一键创建项目简报”或发送 /guide-mode setup 项目目标；模型不写 .guide/PROJECT.md')
        runtime.requireMode(exec, before.state, run.grant?.workItemId ?? run.delegation?.workItemId ?? '', 'plan')
        if (args.action === 'add_work_item' && run.grant === null) throw new Error('GUIDE_AUTHORITY_REQUIRED: 新增工作包不属于 plan 委托；请用户发送 /guide-mode add')
        const grantedId = run.grant?.workItemId ?? run.delegation?.workItemId ?? ''
        if (['revise_work_item', 'set_status', 'document_work_item'].includes(args.action) && payload.id !== grantedId) throw new Error('GUIDE_TASK_SCOPE: 当前授权只覆盖当前工作项')
        if (args.action === 'add_work_item' && payload.parentWorkItemId !== run.grant.workItemId) throw new Error('GUIDE_SCOPE: 只能拆分当前授权工作包')
        if (args.action === 'add_work_item' && before.state.workItems.find(item => item.id === payload.parentWorkItemId)?.changeRefs?.length) throw new Error('GUIDE_TASK_SOURCE: 具体任务在 OpenSpec 中维护；独立工作包请用户 /guide-mode add 标题')
        if (args.action === 'set_status' && payload.status === 'done') {
          let proved = false
          const sources = new Map()
          for (const entry of before.state.workItems.find(item => item.id === payload.id).evidence.filter(entry => entry.sessionId)) {
            try { if ((await readReceipt(exec, { ...entry, workItemId: payload.id }, before.state, sources)).ok) { proved = true; break } } catch { /* Try another original proof. */ }
          }
          if (!proved) throw new Error('GUIDE_EVIDENCE_REQUIRED: done 需要当前有效的插件证据')
        }
        if (args.action === 'document_work_item') {
          for (const field of ['why', 'completionCriteria']) {
            if (typeof payload[field] !== 'string' || payload[field].trim() === '') throw new Error(`GUIDE_DOCUMENT_INCOMPLETE: ${field} 必须一次写全`)
          }
          if (!Array.isArray(payload.acceptanceCriteria) || payload.acceptanceCriteria.length === 0) {
            throw new Error('GUIDE_DOCUMENT_INCOMPLETE: acceptanceCriteria 必须一次写全')
          }
        }
        const result = await store.update(exec, {
          action: args.action === 'document_work_item' ? 'revise_work_item' : args.action,
          payload: args.action === 'document_work_item'
            ? { id: payload.id, why: payload.why, completionCriteria: payload.completionCriteria,
              ...payload.outcome === undefined ? {} : { outcome: payload.outcome },
              acceptanceCriteria: payload.acceptanceCriteria }
            : payload,
          expectedVersion: args.expectedVersion,
          userApproved: args.action === 'add_work_item' && payload.parentWorkItemId === run.grant.workItemId,
        })
        rememberState(cache, exec, result.state)
        // A project change can invalidate the digest a proposal was computed
        // from; drop the stale card instead of showing a recommendation for an
        // older standard.
        try { await runtime.record(exec, state => ({ ...state, proposal: null })) } catch { /* best-effort */ }
        if (args.action === 'document_work_item') {
          return { ok: true, status: 'documented', version: result.state.version, merged: result.merged === true,
            message: `${payload.id} 的 why、完成标准和 ${payload.acceptanceCriteria.length} 条验收条目已一次写入 v${result.state.version}；plan 授权已因标准变化失效，后续操作需要用户重新授权。` }
        }
        return { ok: true, status: 'updated', version: result.state.version, merged: result.merged === true, conflicts: result.conflicts ?? [] }
      } catch (error) { return { ok: false, status: 'rejected', message: `${error.code ?? 'GUIDE_ERROR'}: ${error.message}` } }
    },
  })
}
