/** Read-only, derived facts for model-facing tool results; no new persisted state. */
import { rememberState } from './state-block.js'
import { renderIndexScope } from './read-report.js'

export function currentStatus({ record, run, blockedReason, config, workItemId }) {
  const state = record.state
  const id = workItemId ?? run.grant?.workItemId ?? run.lastCheck?.workItemId ?? state?.currentFocus
  const item = state?.workItems.find(value => value.id === id)
  return {
    available: true,
    project: { exists: record.exists, version: state?.version ?? null, updatedAt: state?.updatedAt ?? null,
      workItem: item ? { id: item.id, status: item.status, verification: item.verification.status,
        evidenceEpoch: item.evidenceEpoch ?? 0, indexedEvidenceCount: item.evidence.length } : null },
    execution: { mode: run.mode, phase: run.phase, paused: run.paused, reason: run.reason,
      authorizedWorkItemId: run.grant?.workItemId ?? null, grantSource: run.grant?.source ?? null, blockedReason },
    failureBudget: { workItemId: id ?? null, used: id ? run.failures[id] ?? 0 : 0, limit: config.failureThreshold,
      scope: 'human-authorization', resetOn: 'human-plan-or-execute' },
    lastCheck: run.lastCheck ?? null,
    recovery: run.lastCheck?.cleanupConfirmed === false ? 'restart-required'
      : blockedReason ? 'resolve-block-and-human-authorize' : 'not-required',
    // These are recorded facts, not a substitute for guide_verify's receipt validation.
    receiptCount: run.receipts.length,
    recentReceipts: run.receipts.slice(-6).map(receipt => ({ id: receipt.id, workItemId: receipt.workItemId,
      kind: receipt.kind, outcome: receipt.outcome ?? null, ok: receipt.ok, invalidatedBy: receipt.invalidatedBy ?? null,
      evidenceEpoch: receipt.evidenceEpoch ?? null,
      currentEvidenceEpoch: state?.workItems.find(value => value.id === receipt.workItemId)?.evidenceEpoch ?? null })),
  }
}

export async function readCurrentStatus(deps, exec, workItemId) {
  const session = exec.agent.session
  try {
    const record = await deps.store.read(exec)
    if (record.exists) rememberState(deps.cache, exec, record.state)
    else deps.cache.delete(session)
    const run = deps.runtime.stateFor(session)
    return currentStatus({ record, run, config: deps.config, workItemId,
      blockedReason: deps.runtime.blockedReason?.(exec, record.state) ?? null })
  } catch (error) {
    deps.cache.delete(session)
    return { available: false, message: `最新项目状态读取失败：${error.message}；不能沿用旧版本或推断当前验收状态。` }
  }
}

export function renderCurrentStatus(status, { receipts = false } = {}) {
  if (!status) return ''
  if (!status.available) return status.message
  const { project, execution, failureBudget, lastCheck } = status
  const item = project.workItem
  const lines = [
    `【最新状态】${project.exists ? `项目 v${project.version}${item ? `；${item.id} ${item.status}；验收 ${item.verification}；证据代次 ${item.evidenceEpoch}` : ''}` : '无项目简报'}`,
    `执行：${execution.mode} / ${execution.phase}；暂停 ${execution.paused}；授权 ${execution.grantSource ?? '无'}；限制 ${execution.blockedReason ?? '无'}${execution.reason ? `；原因 ${execution.reason.slice(0, 300)}` : ''}`,
    `失败预算：${failureBudget.workItemId ?? '无工作项'} ${failureBudget.used}/${failureBudget.limit}，按本轮真人授权累计；仅真人 plan/execute 重新授权归零，成功、验收和回执失效均不清零。`,
  ]
  if (item) lines.push(renderIndexScope(item.indexedEvidenceCount, item.id))
  if (lastCheck) lines.push(`最近检查：${lastCheck.workItemId} ${lastCheck.outcome}；请求/生效时限 ${lastCheck.requestedTimeoutMs ?? '未知'}/${lastCheck.timeoutMs ?? '未知'}ms；耗时 ${lastCheck.elapsedMs ?? '未知'}ms；进程清理 ${lastCheck.cleanupConfirmed === true ? '宿主已确认' : lastCheck.cleanupConfirmed === false ? '未确认' : '未知'}`)
  if (status.recovery === 'restart-required') lines.push('恢复：进程清理未确认，先检查残留进程、重启宿主并在新会话继续。')
  else if (status.recovery !== 'not-required') lines.push('恢复：先处理上述限制，再由真人授权；清理已确认的超时可在本会话恢复，不需要重启。')
  if (receipts) {
    lines.push(`近期回执（${status.recentReceipts.length}/${status.receiptCount}，仅记录摘要，完整有效性由 guide_verify 核验）：`)
    for (const receipt of status.recentReceipts) lines.push(`${receipt.id} ${receipt.workItemId} ${receipt.outcome ?? receipt.kind}；ok=${receipt.ok}；失效标记 ${receipt.invalidatedBy ?? '无'}；证据代次 ${receipt.evidenceEpoch ?? '未知'}/当前 ${receipt.currentEvidenceEpoch ?? '未知'}`)
  }
  return lines.join('\n')
}

export function renderEffects(effects) {
  if (!effects) return ''
  return `本工具写入：项目记录 ${effects.projectWrite === 'recorded' ? `已写入 v${effects.projectVersion}` : effects.projectWrite === 'unconfirmed' ? '写入未获确认，需重新读取' : '未尝试写入'}；会话运行记录 ${effects.runtimeWrite === 'recorded' ? '已追加' : effects.runtimeWrite === 'unconfirmed' ? '追加未获确认' : '未追加'}。`
}
