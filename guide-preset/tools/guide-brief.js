/** guide_brief: read / refresh / initialize `.guide/PROJECT.md`. */

import { defineTool } from '../define-tool.js'
import { validateState } from '../engine/index.js'
import { rememberState } from '../state-block.js'

function freshnessValue(value) {
  return {
    stale: value.stale === true,
    staleReason: typeof value.staleReason === 'string' ? value.staleReason : null,
    coverage: value.coverage,
    warnings: Array.isArray(value.warnings) ? value.warnings.map(String) : [],
  }
}

export function createBriefTool(deps) {
  const { store, cache, config } = deps
  return defineTool({
    name: 'guide_brief',
    description: [
      '读取、刷新或初始化 .guide/PROJECT.md。指导会话每轮先调用一次：',
      'read 读取现有简报并返回事实覆盖/证据状态；refresh 重读文件并重算证据 hash；',
      'init 只在文件不存在时创建初始草案（目标/第一版范围/工作项由用户确认后再改）。',
      '不要把文件保存时间当成掌握最新进展；看 observedThrough 和 evidenceCheckedAt。',
    ].join(''),
    parameters: {
      action: { type: 'string', enum: ['read', 'refresh', 'init'], required: true, description: 'read / refresh / init。' },
      goal: { type: 'string', description: 'init 时可选的一句话目标；省略则写待明确。' },
      name: { type: 'string', description: 'init 时可选的项目名；省略取工作目录名。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: { type: 'string', required: true },
          path: { type: 'string', required: true },
          version: { type: 'integer' },
          humanBrief: { type: 'string' },
          freshness: { type: 'object', additionalProperties: true },
          warnings: { type: 'array', items: { type: 'string' } },
          message: { type: 'string' },
        },
      },
      render: (_args, value) => {
        if (value.status === 'error') {
          return [{ type: 'text', text: value.message ?? '读取项目简报失败；把原始错误告诉用户，不要编造状态。' }]
        }
        if (value.status === 'missing') {
          return [{ type: 'text', text: `${value.message ?? '没有项目简报。'} 先调用 guide_brief(init) 建草案，再让用户确认目标/范围/工作项。` }]
        }
        const fresh = value.freshness ?? {}
        const note = fresh.stale
          ? `证据可能过期：${fresh.staleReason ?? '需要 refresh'}`
          : `覆盖：${fresh.coverage ?? 'unknown'}；证据检查：${value.freshness?.evidenceCheckedAt ?? '未检查'}`
        return [{ type: 'text', text: `${value.status}（v${value.version ?? '?'}）\n${note}\n\n${value.humanBrief ?? ''}` }]
      },
    },
    execute: async (args, exec) => {
      const cwdPath = config.statePath
      try {
        if (args.action === 'init') {
          const result = await store.create(exec, { goal: args.goal, name: args.name })
          if (!result.created) {
            const fresh = await store.freshness(result.record, exec)
            rememberState(cache, exec, result.state)
            return { status: 'exists', path: cwdPath, version: result.state.version, humanBrief: result.human, freshness: { ...freshnessValue(fresh), evidenceCheckedAt: result.state.basis.evidenceCheckedAt }, warnings: validateState(result.state).warnings }
          }
          rememberState(cache, exec, result.state)
          return {
            status: 'created',
            path: cwdPath,
            version: result.state.version,
            humanBrief: result.human,
            freshness: { stale: false, staleReason: null, coverage: 'current', warnings: [] },
            warnings: validateState(result.state).warnings,
          }
        }
        if (args.action === 'refresh') {
          const result = await store.refresh(exec)
          rememberState(cache, exec, result.state)
          return {
            status: 'refreshed',
            path: cwdPath,
            version: result.state.version,
            humanBrief: store.humanPart(result.state),
            freshness: { ...freshnessValue(result.freshness), evidenceCheckedAt: result.state.basis.evidenceCheckedAt },
            warnings: validateState(result.state).warnings,
          }
        }
        const record = await store.read(exec)
        if (!record.exists) {
          return {
            status: 'missing',
            path: cwdPath,
            message: `没有找到 ${cwdPath}。`,
            freshness: { stale: false, staleReason: null, coverage: 'unknown', warnings: [] },
            warnings: [],
          }
        }
        const fresh = await store.freshness(record, exec)
        rememberState(cache, exec, record.state)
        return {
          status: 'read',
          path: cwdPath,
          version: record.state.version,
          humanBrief: record.human,
          freshness: { ...freshnessValue(fresh), evidenceCheckedAt: record.state.basis.evidenceCheckedAt },
          warnings: validateState(record.state).warnings,
        }
      } catch (error) {
        return {
          status: 'error',
          path: cwdPath,
          message: `${error.code ?? 'GUIDE_ERROR'}: ${error.message}`,
          freshness: { stale: false, staleReason: null, coverage: 'unknown', warnings: [] },
          warnings: [],
        }
      }
    },
  })
}
