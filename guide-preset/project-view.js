/** Bounded read-only projections; never grant authority or persist another task list. */
import { selectNext } from './engine/index.js'
import { readReport, renderReadReport } from './read-report.js'
import { projectReview, renderProjectReview } from './tools/project-review.js'

const short = (value, max = 300) => String(value ?? '').length > max ? `${String(value).slice(0, max)}…` : String(value ?? '')
export function projectOverview(state, freshness) {
  const selection = selectNext(state), focus = state.workItems.find(item => item.id === state.currentFocus)
  const active = state.workItems.filter(item => !['done', 'verified'].includes(item.status))
  const uncertain = freshness.stale || freshness.coverage !== 'current'
  const review = projectReview(state, freshness, selection)
  return { version: state.version, goal: state.project.goal, projectReview: review,
    current: focus ? { id: focus.id, title: focus.title, status: focus.status, verification: focus.verification.status } : null,
    active: active.slice(0, 8).map(item => ({ id: item.id, title: item.title, status: item.status, verification: item.verification.status })),
    omittedActive: Math.max(0, active.length - 8),
    next: selection.next ? { workItemId: selection.next.workItemId, action: selection.next.action, why: selection.next.why,
      criteria: selection.next.criteria, provisional: uncertain } : null,
    decision: selection.next?.decision?.needed ? selection.next.decision.question : null,
    waiting: selection.waiting.slice(0, 8), omittedWaiting: Math.max(0, selection.waiting.length - 8),
    conclusion: selection.conclude ? uncertain || review.findings.length ? 'stored-scope-concluded-needs-review' : 'scope-concluded' : null,
    basis: { observedThrough: state.basis.observedThrough.at, evidenceCheckedAt: state.basis.evidenceCheckedAt,
      coverage: freshness.coverage, stale: freshness.stale, staleReason: freshness.staleReason },
    readReport: readReport(state, freshness, focus?.id), persisted: false, grantsAuthority: false }
}

export function renderOverview(view) {
  const lines = [`项目总览（v${view.version}，只读）`, `目标：${short(view.goal, 500)}`,
    `当前：${view.current ? `${view.current.id} ${short(view.current.title)}；${view.current.status}；验收 ${view.current.verification}` : '未设置'}`]
  if (view.next) lines.push(`${view.next.provisional ? '待核对候选' : '建议下一步'}：${short(view.next.action)}；理由：${short(view.next.why)}；完成条件：${short(view.next.criteria)}`)
  else if (view.conclusion) lines.push(view.conclusion === 'scope-concluded' ? '当前记录范围已完成，无需自动创建新任务。' : '已保存范围显示完成，但依据仍需核对，不能概括为当前全部完成。')
  if (view.decision) lines.push(`待决定：${short(view.decision)}`)
  for (const item of view.active) lines.push(`工作项：${item.id} ${short(item.title, 150)}；${item.status}；验收 ${item.verification}`)
  if (view.omittedActive) lines.push(`另有 ${view.omittedActive} 个工作项未展开。`)
  for (const item of view.waiting) lines.push(`等待：${item.id} ${short(item.reason, 180)}`)
  if (view.omittedWaiting) lines.push(`另有 ${view.omittedWaiting} 项等待未展开。`)
  lines.push(`依据：保存的事实覆盖 ${view.basis.observedThrough}；覆盖关系 ${view.basis.coverage}${view.basis.stale ? `；待核实 ${short(view.basis.staleReason)}` : ''}`)
  lines.push(renderReadReport(view.readReport), renderProjectReview(view.projectReview))
  lines.push('总览不写回、不签发验收或权限；记录中的已验证不等于掌握全部历史。')
  return lines.join('\n')
}

export function handoffMessage(state, item, freshness, statePath, context = '') {
  const view = projectOverview(state, freshness)
  const rows = ['交接消息（只读生成，不保存新文件）', '接收会话需重新核对文件、证据与权限；本消息不转移授权，也不代表历史已完整核实。',
    `项目目标：${short(state.project.goal, 500)}`, `工作项：${item.id} ${short(item.title)}`,
    `原因：${short(item.why)}`, `当前记录：${item.status}；验收 ${item.verification.status}`,
    `完成标准：${short(item.completionCriteria ?? '尚未明确', 600)}`]
  for (const criterion of (item.acceptanceCriteria ?? []).slice(0, 12)) rows.push(`标准 ${criterion.id}：${short(criterion.text)}（${criterion.method}，${criterion.required === false ? '可选' : '必需'}）`)
  if ((item.acceptanceCriteria?.length ?? 0) > 12) rows.push('更多标准请读取下列原始项目记录。')
  for (const constraint of state.project.constraints.slice(0, 8)) rows.push(`项目约束：${short(constraint)}`)
  if (state.project.constraints.length > 8) rows.push('更多约束请读取原始项目记录。')
  rows.push(`来源：${statePath}，v${state.version}，保存于 ${state.updatedAt}`)
  for (const nonGoal of state.project.nonGoals.slice(0, 8)) rows.push(`范围外：${short(nonGoal)}`)
  if (state.project.nonGoals.length > 8) rows.push('更多范围限制请读取原始项目记录。')
  for (const change of (item.changeRefs ?? []).slice(0, 12)) rows.push(`具体任务来源：openspec/changes/${change}/（读取原文，不复制另一份任务清单）`)
  if ((item.changeRefs?.length ?? 0) > 12) rows.push('更多变更来源请读取原始项目记录。')
  const report = readReport(state, freshness, item.id)
  rows.push(renderReadReport(report))
  rows.push('接收者须追溯原始回执，索引本身不是执行证明。')
  if (view.next) rows.push(`候选下一步：${short(view.next.action)}（${view.next.workItemId}；${view.next.provisional ? '依据待核对' : '基于当前记录'}）`)
  for (const unknown of state.unknowns.filter(value => value.status === 'open').slice(0, 6)) rows.push(`未决：${short(unknown.question)}`)
  if (state.unknowns.filter(value => value.status === 'open').length > 6) rows.push('更多未决事项请读取原始项目记录。')
  rows.push(`覆盖：${view.basis.observedThrough}；${view.basis.coverage}${view.basis.stale ? `；待核实 ${short(view.basis.staleReason)}` : ''}`)
  if (context) rows.push(`调用者补充（未独立核实）：${short(context, 1000)}`)
  rows.push(renderProjectReview(view.projectReview))
  return { status: 'handoff', task: rows.join('\n'), projectReview: view.projectReview, sourceVersion: state.version, readReport: report, persisted: false, authorizationTransferred: false }
}
