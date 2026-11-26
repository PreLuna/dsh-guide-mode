/** guide_next: eligibility-first next-step selection. */

import { defineTool } from '../define-tool.js'
import { selectNext } from '../engine/index.js'
import { rememberState } from '../state-block.js'

function candidateList(value) {
  return Array.isArray(value) ? value.map((entry) => ({
    kind: String(entry.kind ?? ''),
    id: String(entry.id ?? ''),
    workItemId: String(entry.workItemId ?? ''),
    reason: String(entry.reason ?? ''),
  })) : []
}

export function createNextTool(deps) {
  const { store, cache } = deps
  return defineTool({
    name: 'guide_next',
    description: [
      '从现有工作项/未决项中选一个现在能行动的下一步。先按目标关联、前置条件、可行动性、未知相关性过滤，',
      '阻塞/暂缓/未来未知进 waiting，前置未满足/范围外进 skipped；排序只是参考。',
      '没有 eligible 时区分 needsSetup（先澄清/拆解）、needsConditions（补条件/等待）、paused（用户暂缓）、conclude（本轮完成）。',
      '本工具不能扩大功能范围；已授权父工作项内的普通拆分用 guide_update(add_work_item, parentWorkItemId)。',
    ].join(''),
    parameters: {
      avoid: { type: 'array', items: { type: 'string' }, description: '可选：用户明确不想做的工作项 id。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          status: { type: 'string', required: true },
          next: { type: 'object', additionalProperties: true },
          alternatives: { type: 'array', items: { type: 'object', additionalProperties: true } },
          roadmap: { type: 'array', items: { type: 'string' } },
          waiting: { type: 'array', items: { type: 'object', additionalProperties: true } },
          skipped: { type: 'array', items: { type: 'object', additionalProperties: true } },
          needsSetup: { type: 'boolean' },
          needsConditions: { type: 'boolean' },
          paused: { type: 'boolean' },
          conclude: { type: 'boolean' },
          reason: { type: 'string' },
          message: { type: 'string' },
        },
      },
      render: (_args, value) => {
        if (value.status === 'error') {
          return [{ type: 'text', text: value.message ?? '下一步工具执行失败；把原始错误告诉用户，不要假装有下一步。' }]
        }
        if (value.status === 'needs-refresh' || value.status === 'needs-coverage') {
          return [{ type: 'text', text: value.message ?? '先更新依据，再推荐下一步。' }]
        }
        if (value.next === undefined) {
          const text = value.status === 'concluded'
            ? `${value.reason ?? '本轮范围已完成，没有可行动的下一步。'}\n这是完成结论，不是失败；不要为了继续而新增工作项或 current 未决问题。`
            : value.status === 'needs-conditions'
              ? `${value.reason ?? '有工作项，但前置条件未满足。'}\n补条件或等待；不要当作项目完成，也不要新造任务。`
              : value.status === 'paused'
                ? `${value.reason ?? '用户暂缓了当前工作。'}\n保持暂停；不要另造任务绕过。`
                : value.status === 'needs-setup'
                  ? `${value.reason ?? '还没有形成工作项。'}\n先澄清目标/范围并形成草案，不要声称项目完成。`
                  : `${value.reason ?? '没有当前可行动事项。'}\n按 ${value.status} 处理并如实告诉用户，不要遗留旧下一步。`
          return [{ type: 'text', text }]
        }
        const lines = [`建议下一步：${value.next.action}（工作项 ${value.next.workItemId}）`, `为什么：${value.next.why}`, `完成标准：${value.next.criteria}`]
        if (value.waiting?.length) lines.push(`现在不做：${value.waiting.map((entry) => `${entry.id}（${entry.reason}）`).join('；')}`)
        if (value.skipped?.length) lines.push(`跳过：${value.skipped.map((entry) => `${entry.id}（${entry.reason}）`).join('；')}`)
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    execute: async (args, exec) => {
      try {
        const record = await store.read(exec)
        if (!record.exists) {
          return { status: 'missing', message: '没有项目简报；先 guide_brief(init)。' }
        }
        const fresh = await store.freshness(record, exec)
        if (fresh.stale) {
          return { status: 'needs-refresh', message: `依据可能过期：${fresh.staleReason ?? '先 guide_brief(refresh)'}` }
        }
        if (fresh.coverage === 'state-behind-thread') {
          return {
            status: 'needs-coverage',
            message: '线程比项目文件的事实覆盖新。先从继承历史更新简报（guide_update），再调用 guide_next；不要用旧记录推荐。',
          }
        }
        const result = selectNext(record.state)
        const avoid = new Set(Array.isArray(args.avoid) ? args.avoid : [])
        if (result.next && avoid.has(result.next.workItemId)) {
          rememberState(cache, exec, record.state)
          return { status: 'avoided', reason: '用户明确不想做当前建议的工作项', alternatives: result.alternatives ?? [] }
        }
        if (result.next) {
          const updated = await store.update(exec, { action: 'set_next', payload: { next: result.next }, expectedVersion: record.state.version })
          rememberState(cache, exec, updated.state)
          return {
            status: 'ready',
            next: result.next,
            alternatives: result.alternatives ?? [],
            roadmap: result.roadmap ?? [],
            waiting: candidateList(result.waiting),
            skipped: candidateList(result.skipped),
            needsSetup: false,
            needsConditions: false,
            paused: false,
            conclude: false,
            reason: result.reason,
          }
        }
        const cleared = await store.update(exec, {
          action: 'set_next',
          payload: { next: null },
          expectedVersion: record.state.version,
        })
        rememberState(cache, exec, cleared.state)
        return {
          status: result.needsSetup ? 'needs-setup' : result.needsConditions ? 'needs-conditions' : result.paused ? 'paused' : result.conclude ? 'concluded' : 'waiting',
          alternatives: [],
          roadmap: [],
          waiting: candidateList(result.waiting),
          skipped: candidateList(result.skipped),
          needsSetup: result.needsSetup === true,
          needsConditions: result.needsConditions === true,
          paused: result.paused === true,
          conclude: result.conclude === true,
          reason: result.reason,
        }
      } catch (error) {
        return { status: 'error', message: `${error.code ?? 'GUIDE_ERROR'}: ${error.message}` }
      }
    },
  })
}
