/** guide_update: the only write path for project state. */

import { defineTool } from '../define-tool.js'
import { rememberState } from '../state-block.js'

const ACTIONS = [
  'set_status',
  'add_evidence',
  'verify',
  'add_decision',
  'add_unknown',
  'resolve_unknown',
  'set_focus',
  'record_observation',
  'add_work_item',
  'set_authorization',
  'record_skill',
]

/** Exact payload fields; aliases are rejected with this list in the error. */
const ALLOWED = {
  set_status: ['id', 'status', 'note'],
  add_evidence: ['id', 'evidence'],
  verify: ['id', 'result', 'method', 'evidenceRefs', 'note'],
  add_decision: ['question', 'choice', 'rationale', 'decidedBy'],
  add_unknown: ['question', 'affects', 'relevance', 'at'],
  resolve_unknown: ['id', 'resolution'],
  set_focus: ['id'],
  record_observation: ['sources', 'evidenceChecked'],
  add_work_item: ['title', 'why', 'completionCriteria', 'outcome', 'parentWorkItemId', 'goalRelevance', 'preconditions', 'authorization'],
  set_authorization: ['id', 'granted', 'scope', 'grantedBy', 'at', 'note'],
  record_skill: ['workItemId', 'skill', 'phase', 'ref', 'note', 'at'],
}

const CONTRACT_TEXT = [
  'payload 必须严格使用下列字段（不接受 text/summary/source/doneCriteria/solves/why/status 等别名）：',
  'set_status {id, status, note?}；',
  'add_evidence {id, evidence:{kind, ref, hash?, at?, note?}}；',
  'verify {id, result:"passed|failed|stale", method?, evidenceRefs?, note?}；',
  'add_decision {question, choice, rationale, decidedBy:"user|ai|shared"}；',
  'add_unknown {question, affects:"string", relevance?:"current|future", at?}；',
  'resolve_unknown {id, resolution}；set_focus {id|string|null}；',
  'record_observation {sources:string[], evidenceChecked?:boolean}；sources 必填且非空，记录本轮实际读取的会话/文件/证据；不得用它只推进时间。',
  'add_work_item {title, why, completionCriteria?, outcome?, parentWorkItemId?, goalRelevance?, preconditions?, authorization?}（userApproved 在顶层）；',
  'set_authorization {id, granted:boolean, scope:"none|read|write|execute", grantedBy:"user|ai|shared", at?, note?}；',
  'record_skill {workItemId, skill, phase:"recommended|prepared|requested|loaded|executed|verified|failed", ref?, note?, at?}。',
].join('')

const STRING = (description, required = false) => ({ type: 'string', description, ...required ? { required: true } : {} })
const BOOLEAN = (description, required = false) => ({ type: 'boolean', description, ...required ? { required: true } : {} })
const ENUM = (values, description, required = false) => ({ type: 'string', enum: values, description, ...required ? { required: true } : {} })
const STRING_OR_NULL = (description) => ({
  description,
  oneOf: [{ type: 'string' }, { type: 'null' }],
  required: true,
})

const EVIDENCE = {
  type: 'object',
  additionalProperties: false,
  required: true,
  description: '证据对象：kind + ref；at 由适配层补当前时间，也可显式传。',
  properties: {
    kind: ENUM(['file', 'command', 'session', 'user', 'url', 'confirmation'], '证据类型', true),
    ref: STRING('证据引用：文件路径、命令、会话 id、用户原话摘要。', true),
    hash: STRING('可选：sha256:...'),
    at: STRING('可选 ISO 时间；省略由适配层补当前时间。'),
    note: STRING('可选备注。'),
  },
}

const PRECONDITION = {
  type: 'object',
  additionalProperties: false,
  properties: {
    text: STRING('前置条件描述。', true),
    status: ENUM(['met', 'unmet', 'unknown'], '前置状态。', true),
  },
}

const AUTHORIZATION = {
  type: 'object',
  additionalProperties: false,
  description: '任务授权；不是技能级同意。',
  properties: {
    granted: BOOLEAN('是否已授权。', true),
    scope: ENUM(['none', 'read', 'write', 'execute'], '授权范围。', true),
    grantedBy: ENUM(['user', 'ai', 'shared'], '授权人。', true),
    at: STRING('授权时间 ISO。'),
    note: STRING('可选备注。'),
  },
}

function branch(description, properties) {
  return { description, type: 'object', additionalProperties: false, properties }
}

const PAYLOAD_SCHEMA = {
  description: CONTRACT_TEXT,
  oneOf: [
    branch('set_status：改工作项状态。', {
      id: STRING('工作项 id。', true),
      status: ENUM(['todo', 'doing', 'done', 'verified', 'blocked', 'deferred'], '目标状态。', true),
      note: STRING('阻塞/暂缓必填说明。'),
    }),
    branch('add_evidence：给工作项加一条证据。', {
      id: STRING('工作项 id。', true),
      evidence: EVIDENCE,
    }),
    branch('verify：记录验证结果。', {
      id: STRING('工作项 id。', true),
      result: ENUM(['passed', 'failed', 'stale'], '验证结果。', true),
      method: STRING('验证方法；用用户确认时写 "user confirmation"。'),
      evidenceRefs: { type: 'array', items: { type: 'string' }, description: '匹配本工作项证据的 ref 列表；passed 必填。' },
      note: STRING('可选说明。'),
    }),
    branch('add_decision：记录决策。', {
      question: STRING('决策问题。', true),
      choice: STRING('选择。', true),
      rationale: STRING('理由。', true),
      decidedBy: ENUM(['user', 'ai', 'shared'], '谁决定的；AI 建议用 ai，不能写成 user。', true),
    }),
    branch('add_unknown：记录未决问题。', {
      question: STRING('未决问题。', true),
      affects: STRING('影响什么（字符串，不是数组）。', true),
      relevance: ENUM(['current', 'future'], '是否影响当前决定。'),
      at: STRING('可选 ISO 时间；省略由适配层补当前时间。'),
    }),
    branch('resolve_unknown：解决未决问题。', {
      id: STRING('未决 id，例如 U1。', true),
      resolution: STRING('结论。', true),
    }),
    branch('set_focus：设置当前工作项，null 表示清空。', {
      id: STRING_OR_NULL('工作项 id 或 null。'),
    }),
    branch('record_observation：记录本轮实际读取的依据，推进事实覆盖。', {
      sources: {
        type: 'array',
        items: { type: 'string' },
        required: true,
        description: '本轮实际读取的会话/文件/命令/证据来源，至少一项；不能用它只推进时间。',
      },
      evidenceChecked: BOOLEAN('是否实际核对了文件/命令证据；true 时把 evidenceCheckedAt 记为本次观察时间。'),
    }),
    branch('add_work_item：新增工作项。', {
      title: STRING('标题。', true),
      why: STRING('为什么需要它。', true),
      completionCriteria: STRING('完成标准；建议必填，否则验证没有依据。'),
      outcome: STRING('做完能解决什么问题。'),
      parentWorkItemId: STRING('已授权父工作项 id；普通拆分用它，不必逐项确认。'),
      goalRelevance: ENUM(['current', 'future', 'out-of-scope'], '与当前目标的关系。'),
      preconditions: { type: 'array', items: PRECONDITION, description: '前置条件列表。' },
      authorization: AUTHORIZATION,
    }),
    branch('set_authorization：记录任务级授权。', {
      id: STRING('工作项 id。', true),
      granted: BOOLEAN('是否授权。', true),
      scope: ENUM(['none', 'read', 'write', 'execute'], '授权范围；副作用需要 write 或 execute。', true),
      grantedBy: ENUM(['user', 'ai', 'shared'], '授权人。', true),
      at: STRING('可选 ISO 时间。'),
      note: STRING('可选备注。'),
    }),
    branch('record_skill：记录技能事件。', {
      workItemId: STRING('工作项 id。', true),
      skill: STRING('技能名。', true),
      phase: ENUM(['recommended', 'prepared', 'requested', 'loaded', 'executed', 'verified', 'failed'], '阶段；requested 不等于 loaded。', true),
      ref: STRING('可选引用。'),
      note: STRING('可选备注。'),
      at: STRING('可选 ISO 时间。'),
    }),
  ],
}

function payloadError(message) {
  return Object.assign(new Error(message), { code: 'GUIDE_PAYLOAD_INVALID' })
}

function validatePayload(action, payload) {
  const allowed = ALLOWED[action]
  if (allowed === undefined) throw payloadError(`未知 action：${action}`)
  const keys = Object.keys(payload)
  const unexpected = keys.filter((key) => !allowed.includes(key))
  if (unexpected.length > 0) {
    throw payloadError(`payload 字段不匹配：${unexpected.join(', ')}。action=${action} 期望字段：${allowed.join(', ')}`)
  }
  if (action === 'add_evidence') {
    const evidence = payload.evidence
    if (evidence === null || typeof evidence !== 'object' || Array.isArray(evidence)) {
      throw payloadError('add_evidence 的 evidence 必须是对象：{kind, ref, hash?, at?, note?}')
    }
    const evidenceKeys = ['kind', 'ref', 'hash', 'at', 'note']
    const extra = Object.keys(evidence).filter((key) => !evidenceKeys.includes(key))
    if (extra.length > 0) {
      throw payloadError(`evidence 字段不匹配：${extra.join(', ')}。期望字段：kind, ref, hash?, at?, note?`)
    }
  }
  if (action === 'add_decision' && !['user', 'ai', 'shared'].includes(payload.decidedBy)) {
    throw payloadError('add_decision 的 decidedBy 只能是 user、ai 或 shared；AI 建议用 ai，不能冒充 user')
  }
  if (action === 'add_unknown' && typeof payload.affects !== 'string') {
    throw payloadError('add_unknown 的 affects 必须是字符串，不是数组')
  }
  if (action === 'record_observation') {
    if (!Array.isArray(payload.sources) || payload.sources.length === 0
      || payload.sources.some((source) => typeof source !== 'string' || source.trim() === '')) {
      throw payloadError('record_observation 的 sources 必须是非空字符串数组，记录实际读取的来源')
    }
    if (payload.evidenceChecked !== undefined && typeof payload.evidenceChecked !== 'boolean') {
      throw payloadError('record_observation 的 evidenceChecked 必须是布尔值')
    }
  }
}

export function createUpdateTool(deps) {
  const { store, cache } = deps
  return defineTool({
    name: 'guide_update',
    description: [
      '更新 .guide/PROJECT.md：状态、证据、验证、决策、未决、焦点、授权、技能事件。',
      '所有写操作走版本号 + 三向合并；expectedVersion 建议传，冲突会保留在 conflicts[]。',
      '合并成功不等于内容正确：done/verified 的工作项发生冲突或完成标准变化时会标 needs-review。',
      'record_observation 只记录本轮实际读取的 sources；需要声称核对过证据时再传 evidenceChecked=true。',
      'payload 的字段按 action 严格区分，不能使用同义字段；详见参数 schema 和 description。',
      'add_work_item：扩大范围必须 userApproved=true；已授权父工作项内的普通拆分用 parentWorkItemId，不必逐项确认。',
    ].join(''),
    parameters: {
      action: { type: 'string', enum: ACTIONS, required: true, description: '更新动作；payload 字段必须匹配该 action。' },
      expectedVersion: { type: 'integer', description: '可选：期望的项目简报版本；不一致会拒绝，要求重读。' },
      userApproved: { type: 'boolean', description: 'add_work_item 扩大范围时必须为 true。' },
      payload: PAYLOAD_SCHEMA,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          ok: { type: 'boolean', required: true },
          status: { type: 'string', required: true },
          version: { type: 'integer' },
          changed: { type: 'array', items: { type: 'string' } },
          merged: { type: 'boolean' },
          conflicts: { type: 'array', items: { type: 'object', additionalProperties: true } },
          message: { type: 'string' },
        },
      },
      render: (_args, value) => {
        if (value.ok !== true) return [{ type: 'text', text: value.message ?? '更新被拒绝。' }]
        return [{
          type: 'text',
          text: `已更新项目简报，版本 ${value.version}${value.merged ? '（检测到并发写，已三向合并）' : ''}。`
            + `${value.conflicts?.length ? `\n未关闭冲突：${value.conflicts.length} 条；受影响的工作项请按 needs-review 处理。` : ''}`,
        }]
      },
    },
    execute: async (args, exec) => {
      try {
        validatePayload(args.action, args.payload ?? {})
        const result = await store.update(exec, {
          action: args.action,
          payload: args.payload ?? {},
          expectedVersion: args.expectedVersion,
          userApproved: args.userApproved === true,
        })
        rememberState(cache, exec, result.state)
        const changed = []
        if (typeof args.payload?.id === 'string') changed.push(args.payload.id)
        if (typeof args.payload?.workItemId === 'string') changed.push(args.payload.workItemId)
        return {
          ok: true,
          status: 'updated',
          version: result.state.version,
          changed: [...new Set(changed)],
          merged: result.merged === true,
          conflicts: result.conflicts ?? [],
        }
      } catch (error) {
        return {
          ok: false,
          status: 'rejected',
          message: `${error.code ?? 'GUIDE_ERROR'}: ${error.message}`,
        }
      }
    },
  })
}
