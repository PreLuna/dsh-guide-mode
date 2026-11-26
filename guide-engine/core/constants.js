/** Closed unions shared by the pure core and its callers. */

export const STATE_SCHEMA = 1

export const WORK_ITEM_STATUSES = ['todo', 'doing', 'done', 'verified', 'blocked', 'deferred']
export const VERIFICATION_STATUSES = ['none', 'pending', 'passed', 'failed', 'stale', 'needs-review']
export const EVIDENCE_KINDS = ['file', 'command', 'session', 'user', 'url', 'confirmation']
export const DECIDED_BY = ['user', 'ai', 'shared']
export const UNKNOWN_STATUSES = ['open', 'resolved', 'deferred']
export const SKILL_MODES = ['auto', 'consent', 'user', 'none']
export const SKILL_STATES = ['none', 'recommended', 'prepared', 'loaded', 'unavailable']
export const COVERAGE = ['current', 'state-behind-thread', 'thread-behind-state', 'unknown']
export const WRITER_KINDS = ['guide', 'main', 'manual']

export const GOAL_RELEVANCE = ['current', 'future', 'out-of-scope']
export const PRECONDITION_STATUSES = ['met', 'unmet', 'unknown']
export const UNKNOWN_RELEVANCE = ['current', 'future']
export const SKILL_PHASES = ['recommended', 'prepared', 'requested', 'loaded', 'executed', 'verified', 'failed']
export const AUTHORIZATION_SCOPES = ['none', 'read', 'write', 'execute']
export const TASK_FIT = ['recommended', 'possible', 'poor', 'unknown']
export const CONFLICT_STATUSES = ['open', 'resolved']

export const WORK_ITEM_LABELS = {
  todo: '待开始',
  doing: '进行中',
  done: '完成（待验证）',
  verified: '已验证',
  blocked: '阻塞',
  deferred: '暂缓',
}

export const VERIFICATION_LABELS = {
  none: '未验证',
  pending: '待验证',
  passed: '已通过',
  failed: '未通过',
  stale: '证据已过期',
  'needs-review': '待核实',
}

export const DECISION_LABELS = {
  user: '用户',
  ai: 'AI 建议（待确认）',
  shared: '共同',
}

export const COVERAGE_LABELS = {
  current: '一致',
  'state-behind-thread': '文件比线程旧',
  'thread-behind-state': '文件比线程新',
  unknown: '未知',
}

export const GOAL_RELEVANCE_LABELS = {
  current: '当前目标',
  future: '以后',
  'out-of-scope': '范围外',
}

export const UNKNOWN_RELEVANCE_LABELS = {
  current: '影响当前决定',
  future: '以后才需要考虑',
}
