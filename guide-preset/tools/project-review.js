/** A bounded audit of saved facts. Never issues evidence or infers a new requirement. */
const compact = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, '')
const excerpt = value => String(value ?? '').replace(/\s+/gu, ' ').slice(0, 96)
const current = item => (item.goalRelevance ?? 'current') === 'current'

export function projectReview(state, freshness, selection) {
  const items = state.workItems.filter(current)
  const findings = []
  let count = 0
  const flag = (code, item, message) => {
    count++
    if (findings.length < 10) findings.push({ code, workItemId: item?.id ?? null, message })
  }
  const uncertain = freshness.stale || freshness.coverage !== 'current'
  if (uncertain) flag('basis', null, '先补读最近的对话和文件，再决定要不要改计划。')
  const conflicts = (state.conflicts ?? []).filter(row => row.status === 'open')
  if (conflicts.length) flag('conflict', null, '有 ' + conflicts.length + ' 条未处理的并发修改，请对照原记录。')
  if (!items.length) flag('no-current-item', null, '目标还没有对应的当前工作项。请确认范围，必要时再建首项。')
  const names = new Map()
  const offline = [state.project.goal, ...state.project.constraints, ...state.decisions.map(d => d.choice)]
    .some(line => /完全离线|禁止联网|不得联网|不允许联网|仅限本地|offline.only/iu.test(line))
  const excluded = state.project.nonGoals.map(compact).filter(key => key.length >= 2).slice(0, 32)
  const coverage = []
  for (const item of items) {
    const text = [item.title, item.completionCriteria, item.outcome].join(' ')
    const checks = (item.acceptanceCriteria ?? []).filter(row => row.required !== false)
    coverage.push(compact(text + ' ' + checks.map(row => row.text).join(' ')))
    const name = compact(item.title)
    if (names.has(name)) flag('duplicate', item, '与 ' + names.get(name) + ' 同名，请确认交付内容是否重复。')
    else names.set(name, item.id)
    if (excluded.some(key => name.includes(key))) flag('scope', item, '标题提到了明确排除的内容。请核对是否仍在首版范围内。')
    if (offline && /依赖联网|必须联网|强制联网|接入云端|必须在线|require[sd]? internet/iu.test(text))
      flag('constraint', item, '项目有离线要求，这一项提到了联网依赖。请确认是否冲突。')
    if (!item.completionCriteria?.trim() || checks.length === 0)
      flag('coverage', item, '缺完成标准或必需验收项。请写明用户能做什么，以及怎样证明。')
    if (['stale', 'needs-review', 'failed'].includes(item.verification?.status))
      flag('recheck', item, '先核对变动和上次失败原因，再复查受影响的条目。')
    if (item.status === 'blocked' || item.preconditions?.some(p => p.status !== 'met'))
      flag('blocked', item, '核对阻塞原因或未满足的前置条件，暂不执行。')
  }
  // Only split explicitly enumerated goals. Literal mismatch is a question, not a defect.
  const parts = state.project.goal.split(/[；;\n]/u).map(excerpt).filter(x => compact(x).length >= 2)
  if (parts.length > 1 && items.length) {
    for (const part of parts.slice(0, 12)) {
      if (!coverage.some(line => line.includes(compact(part))))
        flag('goal-trace', null, '未找到原文“' + part + '”。是否由其他措辞的工作项或验收标准覆盖？')
    }
    if (parts.length > 12) flag('goal-limit', null, '仅对照了前 12 段目标，其余请另行核对。')
  }
  const verified = items.filter(item => item.status === 'verified' && item.verification?.status === 'passed').length
  const complete = items.length > 0 && verified === items.length && selection.conclude && !count
  const nextAction = findings[0]?.message ?? (complete ? '先试用成果。没有新的需求就可以结束，不自动增加任务。'
    : selection.next?.action ?? selection.reason)
  const reviewQuestions = complete
    ? ['初次使用的人能独立完成原来的目标吗？', '还有必须修复的偏差吗？如果没有，可以到此结束。']
    : ['每项首版目标由哪条验收覆盖？', '实际交付与已经确认的限制是否一致？']
  if (items.some(item => item.changeRefs?.length || item.acceptanceCriteria?.some(row => row.method === 'test')))
    reviewQuestions.push('涉及接口、数据或兼容性时，是否需要独立复核变更和回归测试？')
  return {
    summary: '当前范围 ' + items.length + ' 项，记录已验证 ' + verified + ' 项，待核对 ' + count + ' 处。',
    findings, omitted: count - findings.length, nextAction, reviewQuestions,
    recovery: findings.filter(row => ['basis', 'conflict', 'recheck', 'blocked'].includes(row.code)),
    scope: '只核对简报结构与部分关键词，语义、原始回执和实际效果仍需核实。', persisted: false,
  }
}

export function renderProjectReview(review) {
  const rows = review.findings.slice(0, 4).map(row => (row.workItemId ? row.workItemId + ' ' : '') + row.message)
  return [review.summary, ...(rows.length ? rows : [review.nextAction]), review.reviewQuestions.join(' '), review.scope].join('\n')
}
