/** Ephemeral read facts; an index count is never a claim about complete execution history. */
export function readReport(state, freshness, workItemId) {
  const items = workItemId ? state.workItems.filter(item => item.id === workItemId) : state.workItems
  return { computedAt: freshness.computedAt ?? null, recordedEvidenceCheckedAt: state.basis.evidenceCheckedAt,
    fileEvidence: freshness.fileEvidence ?? null, workItemId: workItemId ?? null,
    indexedCount: items.reduce((count, item) => count + item.evidence.length, 0),
    receiptHistoryChecked: false, persisted: false }
}

export function renderIndexScope(indexedCount, workItemId) {
  return `项目证据索引${workItemId ? `（${workItemId}）` : ''}：${Number.isInteger(indexedCount) ? indexedCount : '数量未提供'} 条；索引为空或时间未登记不证明从未执行，历史执行须追溯原始回执。`
}

export function renderReadReport(report) {
  const files = report.fileEvidence
  return [`本次只读计算：${report.computedAt ?? '时间未提供'}；${files && !files.indexedCount && !files.unavailableCount ? '没有绑定可比对的文件，以实际验收记录为准。' : files ? `可比较文件证据 ${files.checkedCount}/${files.indexedCount}${files.unavailableCount ? `，另有 ${files.unavailableCount} 项未能核对` : ''}；` : ''}未追溯完整原始回执历史。`,
    `项目保存的证据检查时间：${report.recordedEvidenceCheckedAt ?? '未登记'}；本次未写回核查时间或观察覆盖。`,
    renderIndexScope(report.indexedCount, report.workItemId)].join('\n')
}
