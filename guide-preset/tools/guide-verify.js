import { randomUUID } from 'node:crypto'
import { defineTool } from '../define-tool.js'
import { taskDigest } from '../runtime.js'
import { evaluateAcceptance } from '../engine/index.js'
import { safeFile, workspaceDigest } from '../integrations.js'
import { rememberState } from '../state-block.js'
import { readCurrentStatus, renderCurrentStatus, renderEffects } from '../status-report.js'
export function createVerifyTool(deps) {
  const { store, cache, runtime, readReceipt } = deps
  return defineTool({ name: 'guide_verify', description: '逐条核验当前完成标准，不接收 result。通过时写入项目验收状态并追加会话验收回执，不能称为只读。返回 effects 和最新 currentState；缺证据则不通过。人工确认不能替代自动测试，成功验收不清零失败预算。',
    parameters: { workItemId: { type: 'string', required: true }, receiptIds: { type: 'array', items: { type: 'string' } }, change: { type: 'string' }, note: { type: 'string' } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true }, status: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: [value.message ?? `验收 ${value.status}：${value.note ?? ''}`,
        renderEffects(value.effects), renderCurrentStatus(value.currentState),
        value.evidenceScope ? `核验范围：${value.evidenceScope.mode === 'selected' ? '本次调用指定的部分回执' : '当前项目已索引的回执'}；missing 仅表示本次未取得可用证据，不能据此断言历史未执行。` : '',
        value.evidenceScope?.otherOmittedCount ? `范围外补充仅检查最近 32 条索引，另有 ${value.evidenceScope.otherOmittedCount} 条未展开；不能据此推断历史不存在。` : '',
        value.criterionEvidence?.map(row => `${row.id}：本次核验 ${row.verificationStatus}${row.otherReceiptId ? `；其他可核实当前记录 ${row.otherCurrentResult}（${row.otherReceiptId}）` : row.verificationStatus === 'missing' ? '；没有取得可核实的补充回执，历史执行情况未据此判断' : ''}`).join('\n') ?? '',
        value.criteria ? JSON.stringify({ criteria: value.criteria, unavailable: value.unavailable ?? [] }) : ''].filter(Boolean).join('\n') }] },
    async execute(args, exec) {
      const effects = { projectWrite: 'not-attempted', runtimeWrite: 'not-recorded' }
      let evidenceScope, criterionEvidence
      const finish = async value => ({ ...value, ...(evidenceScope ? { evidenceScope, criterionEvidence } : {}), effects, currentState: await readCurrentStatus(deps, exec, args.workItemId) })
      const save = async input => {
        effects.projectWrite = 'unconfirmed'
        const updated = await store.update(exec, input)
        Object.assign(effects, { projectWrite: 'recorded', projectVersion: updated.state.version })
        rememberState(cache, exec, updated.state)
        return updated
      }
      try {
        if (Object.keys(args).some(key => !['workItemId', 'receiptIds', 'change', 'note'].includes(key))) throw new Error('GUIDE_CONTRACT_CHANGED: 不再接受 result，验收结果由插件汇总')
        const record = await store.read(exec)
        if (!record.exists) throw new Error('请先建立项目简报')
        const run = runtime.requireMode(exec, record.state, args.workItemId, 'plan')
        const item = record.state.workItems.find(entry => entry.id === args.workItemId)
        if (['blocked', 'deferred'].includes(item.status) || item.preconditions?.some(condition => condition.status !== 'met') || item.goalRelevance && item.goalRelevance !== 'current') throw new Error('GUIDE_PRECONDITION: 先核实工作项的范围与前置条件，再验收')
        const basis = taskDigest(record.state, item.id), sources = new Map(), receipts = [], unavailable = []
        const refs = new Map((item.evidence ?? []).filter(entry => entry.sessionId).map(entry => [entry.ref, { ...entry, workItemId: item.id }]))
        for (const receipt of run.receipts) if (receipt.workItemId === item.id && ['command', 'confirmation'].includes(receipt.kind)) refs.set(receipt.id, { ref: receipt.id, sessionId: receipt.sessionId, workItemId: item.id })
        const candidates = args.receiptIds ? args.receiptIds.map(id => refs.get(id) ?? { ref: id, workItemId: item.id }) : [...refs.values()]
        evidenceScope = { mode: args.receiptIds ? 'selected' : 'indexed', candidateCount: candidates.length, indexedCount: refs.size }
        for (const ref of candidates) {
          try { receipts.push(await readReceipt(exec, ref, record.state, sources)) }
          catch (error) {
            if (args.receiptIds) throw error
            unavailable.push({ ref: ref.ref, reason: error.message })
          }
        }
        const acceptance = evaluateAcceptance(item, receipts)
        // Informational evidence outside the selection never contributes to this verdict.
        const selected = new Set(candidates.map(ref => ref.ref)), otherReceipts = []
        const outsideSelection = [...refs.values()].filter(ref => !selected.has(ref.ref))
        Object.assign(evidenceScope, { otherCandidateCount: Math.min(32, outsideSelection.length), otherOmittedCount: Math.max(0, outsideSelection.length - 32) })
        for (const ref of outsideSelection.slice(-32)) {
          try { otherReceipts.push(await readReceipt(exec, ref, record.state, sources)) }
          catch { /* An index or an unreadable/stale receipt cannot prove execution. */ }
        }
        const other = evaluateAcceptance(item, otherReceipts)
        criterionEvidence = acceptance.criteria.map(row => {
          const observed = other.criteria.find(value => value.id === row.id)
          return { id: row.id, verificationStatus: row.status, otherCurrentResult: observed?.receiptId ? observed.status : null,
            otherReceiptId: observed?.receiptId ?? null }
        })
        if (!acceptance.passed) return await finish({ ok: false, status: acceptance.reason ?? 'needs-evidence', criteria: acceptance.criteria, unavailable,
          message: acceptance.reason === 'needs-criteria' ? 'GUIDE_CRITERIA_REQUIRED: 先定义逐条验收标准及对应测试/人工确认，再请用户重新授权。' : 'GUIDE_EVIDENCE_REQUIRED: 尚有必需条目未覆盖；不能用文件存在、任务勾选或人工确认替代自动测试。' })
        const change = args.change ?? (item.changeRefs?.length === 1 ? item.changeRefs[0] : null)
        if (change && !item.changeRefs?.includes(change)) throw new Error('GUIDE_CHANGE_UNBOUND: 此变更没有绑定当前工作包')
        const cwd = record.cwd, snapshot = workspaceDigest(cwd)
        const changeDigest = change ? workspaceDigest(safeFile(cwd, `openspec/changes/${change}`)) : null
        const usedIds = [...new Set(acceptance.criteria.filter(criterion => criterion.status === 'passed').map(criterion => criterion.receiptId))]
        // Evidence from another session must be indexed before the core accepts its references.
        for (const receipt of receipts.filter(receipt => usedIds.includes(receipt.id))) {
          const current = await store.read(exec)
          if (taskDigest(current.state, item.id) !== basis || (current.state.workItems.find(entry => entry.id === item.id).evidenceEpoch ?? 0) !== (item.evidenceEpoch ?? 0)) throw new Error('GUIDE_EVIDENCE_STALE: 验收期间标准或证据代次变化')
          if (!current.state.workItems.find(entry => entry.id === item.id).evidence.some(entry => entry.ref === receipt.id)) await save({ action: 'add_evidence', expectedVersion: current.state.version,
            payload: { id: item.id, evidence: { kind: receipt.kind, ref: receipt.id, at: receipt.at, sessionId: receipt.sessionId, criterionIds: receipt.criterionIds, evidenceEpoch: receipt.evidenceEpoch } } })
        }
        const latest = await store.read(exec)
        if (taskDigest(latest.state, item.id) !== basis || latest.state.workItems.find(entry => entry.id === item.id).evidenceEpoch !== item.evidenceEpoch || workspaceDigest(cwd) !== snapshot) throw new Error('GUIDE_EVIDENCE_STALE: 验收期间项目变化')
        effects.runtimeWrite = 'unconfirmed'
        await runtime.record(exec, state => ({ ...state, phase: 'checking' }))
        effects.runtimeWrite = 'recorded'
        const verificationId = `verify:${randomUUID()}`
        await save({ action: 'verify', expectedVersion: latest.state.version,
          payload: { id: item.id, result: 'passed', method: 'all required criteria', evidenceRefs: usedIds, note: args.note, criteria: acceptance.criteria, snapshot,
            sourceRef: { sessionId: exec.agent.session.header.id, ref: verificationId } } })
        effects.runtimeWrite = 'unconfirmed'
        await runtime.record(exec, state => ({ ...state, phase: 'ready', receipts: [...state.receipts.slice(-63), {
          id: verificationId, issuer: 'guide-v2', sessionId: exec.agent.session.header.id, kind: 'verification', workItemId: item.id,
          taskDigest: basis, evidenceEpoch: item.evidenceEpoch ?? 0, ok: true, change, snapshot, changeDigest, criterionIds: acceptance.criteria.map(criterion => criterion.id), at: new Date().toISOString(),
        }] }))
        effects.runtimeWrite = 'recorded'
        return await finish({ ok: true, status: 'passed', criteria: acceptance.criteria, note: args.note ?? '已覆盖声明的必需条目；测试质量与业务完整性仍需审查。' })
      } catch (error) { return await finish({ ok: false, status: 'rejected', message: error.message }) }
    },
  })
}
