/** Read-only project views; setup and migration are human commands. */
import { defineTool } from '../define-tool.js'
import { validateState } from '../engine/index.js'
import { rememberState } from '../state-block.js'
import { briefRead, recordBriefRead } from '../runtime.js'
import { projectOverview, renderOverview } from '../project-view.js'
import { readReport, renderReadReport } from '../read-report.js'
export function createBriefTool({ store, cache, config, runtime }) {
  return defineTool({ name: 'guide_brief', description: '只读简报。优先 read：每次重读并计算文件证据及会话覆盖新鲜度；refresh 是相同操作的兼容别名。均不写文件、不更新保存的核查时间或观察覆盖、不运行测试。空索引不证明历史从未执行。overview 提供总览；无简报请用户 setup，旧 schema 需 migrate。',
    parameters: { action: { type: 'string', enum: ['read', 'refresh'], required: true }, view: { type: 'string', enum: ['full', 'overview'], description: 'overview 只读展示当前、候选下一步、待决定及依据；默认 full。' } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { status: { type: 'string', required: true }, path: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.message ?? (value.overview ? renderOverview(value.overview) : `${value.status}（v${value.version}）\n${renderReadReport(value.readReport)}\n${value.freshness?.stale ? `依据待核实：${value.freshness.staleReason}` : ''}\n${value.humanBrief ?? ''}`) }] },
    async execute(args, exec) {
      try {
        if (!['read', 'refresh'].includes(args.action) || args.view !== undefined && !['full', 'overview'].includes(args.view) || Object.keys(args).some(key => !['action', 'view'].includes(key))) throw new Error('GUIDE_SETUP_REQUIRED: 仅支持 read/refresh 与 full/overview；建档请用户 /guide-mode setup 项目目标')
        const record = await store.read(exec)
        if (!record.exists) { cache.delete(exec.agent.session); return { status: 'missing', path: config.statePath, message: 'status missing：还没有项目简报。先问用户项目目标和第一版范围（1–2 个真正影响判断的问题），不替用户编造目标，不声称已有简报，不要用 write/edit 或文件系统创建 .guide/PROJECT.md。推荐用户在指导面板点“一键创建项目简报”；也可由用户发送 /guide-mode setup 项目目标。setup 只是建档，不是 plan/execute 授权，用户回答也不是授权。' } }
        rememberState(cache, exec, record.state)
        const fresh = await store.freshness(record, exec)
        // Provenance is durable runtime data, never project data. A read does
        // not grant authority; it lets a later state claim name the snapshot
        // it was based on and detect a brief that moved underneath it.
        const brief = briefRead(record.state)
        await recordBriefRead(runtime, exec, record.state)
        const overview = args.view === 'overview' ? projectOverview(record.state, fresh) : null
        return { status: 'read', path: config.statePath, version: record.state.version, schema: record.state.schema,
          brief, migrationRequired: record.state.schema === 1, humanBrief: record.human, freshness: { ...fresh, evidenceCheckedAt: record.state.basis.evidenceCheckedAt },
          ...(overview ? { overview, projectReview: overview.projectReview } : {}),
          readReport: readReport(record.state, fresh), warnings: validateState(record.state).warnings, persisted: false }
      } catch (error) { cache.delete(exec.agent?.session); return { status: 'error', path: config.statePath, message: `${error.code ?? 'GUIDE_ERROR'}: ${error.message}` } }
    },
  })
}
