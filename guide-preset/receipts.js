/** Read original host session records; project JSON is an index, never proof of issuance. */
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { RUNTIME_RECORD, taskDigest, digest } from './runtime.js'
import { workspaceDigest, safeFile } from './integrations.js'
const sameWorkspace = (a, b) => typeof a === 'string' && typeof b === 'string'
  && (process.platform === 'win32' ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b))

export function createReceiptReader({ ctx, runtime, readSession }) {
  return async (exec, reference, state, sources = new Map()) => {
    const active = exec.agent.session
    const sessionId = reference.sessionId ?? active.header.id
    let receipt
    if (sessionId === active.header.id) receipt = runtime.stateFor(active).receipts.find(entry => entry.id === reference.ref)
    if (!receipt) {
      const reader = readSession ?? (id => {
        const query = ctx.get?.('sessionQuery')
        if (!query?.readSession) throw new Error('GUIDE_RECEIPT_SOURCE_UNAVAILABLE: 无法读取原会话；请重新运行核查')
        return query.readSession(id)
      })
      if (!sources.has(sessionId)) sources.set(sessionId, await reader(sessionId))
      const loaded = sources.get(sessionId)
      const header = loaded.session ?? loaded.header
      if (header?.id !== sessionId || !sameWorkspace(header.cwd, active.header.cwd)) throw new Error('GUIDE_RECEIPT_WORKSPACE: 原回执不属于当前项目')
      for (const event of loaded.events ?? []) {
        if (event.seq < (loaded.inheritedEventCount ?? 0) || event.type !== RUNTIME_RECORD || event.ignorable !== true || event.data?.state?.sessionId !== sessionId) continue
        const found = event.data.state.receipts?.find(entry => entry.id === reference.ref)
        if (found) receipt = found
      }
    }
    const item = state.workItems.find(entry => entry.id === reference.workItemId)
    if (!receipt || !item || receipt.issuer !== 'guide-v2' || receipt.sessionId !== sessionId
      || receipt.workItemId !== item.id || typeof receipt.ok !== 'boolean' || receipt.invalidatedBy
      || receipt.taskDigest !== taskDigest(state, item.id) || receipt.evidenceEpoch !== (item.evidenceEpoch ?? 0)) throw new Error('GUIDE_EVIDENCE_REQUIRED: 回执不存在、已失效或不对应当前完成标准')
    if (['command', 'confirmation', 'verification'].includes(receipt.kind) && receipt.snapshot !== workspaceDigest(active.header.cwd)) throw new Error('GUIDE_EVIDENCE_STALE: 核查后源码已变化，请重新核查')
    if (receipt.kind === 'file' && digest(readFileSync(safeFile(active.header.cwd, receipt.ref))) !== receipt.hash) throw new Error('GUIDE_EVIDENCE_STALE: 文件内容已变化')
    return receipt
  }
}
