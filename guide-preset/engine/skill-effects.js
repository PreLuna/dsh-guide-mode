/**
 * Small reviewed effect table for automatic skill loading. Pure data + helpers.
 *
 * Scope: only the current auto candidates. Manual/consent skills are not tabled,
 * because a user `/name` invocation is the authorization for those. Effects are
 * what the skill's method may do once followed; `mode` is the reviewed minimum
 * task authorization needed before the guide may load it automatically.
 */

/** Ordered authorization levels. A higher level covers all lower ones. */
export const MODE_LEVELS = Object.freeze(['discuss', 'plan', 'verify', 'execute'])

/** Effect categories a reviewed skill may carry. */
export const SKILL_EFFECTS = Object.freeze([
  'read-only',
  'plan-write',
  'code-write',
  'execute',
  'delegate',
  'network',
])

/** Task-fit labels used for candidate preselection. */
export const SKILL_FIT_TAGS = Object.freeze(['explain', 'research', 'review', 'plan', 'test', 'implement', 'verify'])

const USER_SOURCES = Object.freeze(['user-dsh', 'user-agents'])
// User skills may be served by the optional skills-manager provider or by the
// built-in filesystem provider; anything else is an unreviewed provider.
const USER_PROVIDERS = Object.freeze(['dsh-skills-manager-external', 'filesystem'])
const OPENSPEC_HASH = Object.freeze({
  'openspec-explore': 'sha256:4060a6591daa35c9763cc8ed5920d4cbeebe5b822aa6bc9b0196d20b4aa58928',
  'openspec-propose': 'sha256:152f0a7de7d87c5246636641149731d6b0d9bf9ac8663b9852b6e36b387aa0e8',
  'openspec-update-change': 'sha256:f9d7ca88134a2eabe4ab786f079b671b4880567986f81d198f858516d0a1ec59',
})

const REVIEWED_AT = '2026-12-08'
const REVIEWED_BY = 'lead'

function entry(name, effects, mode, fit, extra = {}) {
  return Object.freeze({
    name,
    effects: Object.freeze(effects),
    mode,
    fit: Object.freeze(fit),
    sources: Object.freeze(extra.sources ?? USER_SOURCES),
    providers: Object.freeze(extra.providers ?? (extra.provider === undefined ? USER_PROVIDERS : [extra.provider])),
    ...extra.contentHash === undefined ? {} : { contentHash: extra.contentHash },
    ...extra.note === undefined ? {} : { note: extra.note },
    reviewedAt: REVIEWED_AT,
    reviewedBy: REVIEWED_BY,
  })
}

/**
 * Reviewed entries for the current AUTO_SKILLS.
 *
 * `mode` is a review conclusion, not a mechanical maximum of `effects`: a skill
 * whose outputs stay in planning paths or whose shell reads can be replaced by
 * `guide_probe` stays at `plan`; only methods that edit source/tests, run
 * commands or rewrite repository instructions require `execute`.
 */
export const SKILL_EFFECT_TABLE = Object.freeze([
  entry('code-review', ['execute', 'delegate'], 'plan', ['review', 'verify'], {
    note: '并行子代理在指导会话不可用；git diff 改用 guide_probe(changes)',
  }),
  entry('codebase-design', ['read-only'], 'discuss', ['explain', 'plan'], {
    note: '词汇/原则参考，无写入或命令',
  }),
  entry('diagnosing-bugs', ['code-write', 'execute'], 'execute', ['implement', 'test', 'verify'], {
    note: '写回归测试并驱动构建/命令',
  }),
  entry('domain-modeling', ['plan-write'], 'plan', ['plan', 'explain'], {
    note: '写 GLOSSARY/ADR 等术语产物',
  }),
  entry('grilling', ['delegate'], 'plan', ['plan', 'explain'], {
    note: '访谈式追问；委派在指导会话不可用，保留只读访谈',
  }),
  entry('research', ['plan-write', 'delegate', 'network'], 'plan', ['research', 'explain'], {
    note: '写研究笔记并联网；后台代理在指导会话不可用',
  }),
  entry('tdd', ['code-write', 'execute'], 'execute', ['test', 'implement'], {
    note: '写测试与源码并跑循环',
  }),
  entry('verification-before-completion', ['execute'], 'execute', ['verify'], {
    note: '要求运行完整命令后才宣称完成',
  }),
  entry('openspec-explore', ['plan-write', 'execute'], 'plan', ['plan', 'research'], {
    provider: 'guide-openspec', sources: ['bundled'], contentHash: OPENSPEC_HASH['openspec-explore'],
    note: '插件自带字节；写入限定 openspec/',
  }),
  entry('openspec-propose', ['plan-write', 'execute'], 'plan', ['plan'], {
    provider: 'guide-openspec', sources: ['bundled'], contentHash: OPENSPEC_HASH['openspec-propose'],
    note: '插件自带字节；规划边界明确',
  }),
  entry('openspec-update-change', ['plan-write', 'execute'], 'plan', ['plan', 'review'], {
    provider: 'guide-openspec', sources: ['bundled'], contentHash: OPENSPEC_HASH['openspec-update-change'],
    note: '插件自带字节；只改规划工件',
  }),
  entry('bmad-product-brief', ['plan-write', 'execute', 'delegate', 'network'], 'plan', ['plan', 'research'], {
    provider: 'bmad', sources: ['bundled'], note: '产物在 _bmad-output/；uv 脚本为辅助',
  }),
  entry('bmad-prd', ['plan-write', 'execute', 'delegate', 'network'], 'plan', ['plan'], {
    provider: 'bmad', sources: ['bundled'], note: '产物在 _bmad-output/；uv 脚本为辅助',
  }),
  entry('bmad-architecture', ['plan-write', 'execute', 'delegate', 'network'], 'plan', ['plan'], {
    provider: 'bmad', sources: ['bundled'], note: '产物在 _bmad-output/；uv 脚本为辅助',
  }),
  entry('bmad-create-epics-and-stories', ['plan-write', 'execute'], 'plan', ['plan'], {
    provider: 'bmad', sources: ['bundled'], note: '产物在 _bmad-output/',
  }),
  entry('bmad-correct-course', ['plan-write', 'execute'], 'plan', ['plan', 'review'], {
    provider: 'bmad', sources: ['bundled'], note: '产物在 _bmad-output/',
  }),
  entry('bmad-code-review', ['execute', 'delegate', 'plan-write'], 'plan', ['review'], {
    provider: 'bmad', sources: ['bundled'], note: '评审材料；git/子代理在指导会话受限',
  }),
  entry('bmad-qa-generate-e2e-tests', ['code-write', 'execute', 'network'], 'execute', ['test', 'implement'], {
    provider: 'bmad', sources: ['bundled'], note: '写真实测试源码并运行',
  }),
  entry('bmad-project-context', ['plan-write', 'code-write', 'delegate'], 'execute', ['plan', 'explain'], {
    provider: 'bmad', sources: ['bundled'], note: '改写仓库 AGENTS.md，需要 execute',
  }),
])

const TABLE = new Map(SKILL_EFFECT_TABLE.map(entry => [entry.name, entry]))

/** @returns {Readonly<object>|undefined} the reviewed entry for a skill name. */
export function effectEntryFor(name) {
  return typeof name === 'string' ? TABLE.get(name) : undefined
}

export function modeAtLeast(current, required) {
  const currentIndex = MODE_LEVELS.indexOf(current)
  const requiredIndex = MODE_LEVELS.indexOf(required)
  return (currentIndex < 0 ? 0 : currentIndex) >= (requiredIndex < 0 ? 0 : requiredIndex)
}

/**
 * Compare one catalog summary with the reviewed identity.
 * Missing/other-source/other-provider skills fail closed instead of auto-loading.
 * @returns {{reviewed: boolean, identity: 'reviewed'|'override'|'unknown'|'missing', entry: object|null, reasons: string[]}}
 */
export function reviewSkill(summary) {
  if (!summary || typeof summary.name !== 'string' || summary.name === '') {
    return { reviewed: false, identity: 'missing', entry: null, reasons: ['技能不存在或未启用'] }
  }
  const entry = effectEntryFor(summary.name)
  if (!entry) {
    return { reviewed: false, identity: 'unknown', entry: null, reasons: ['技能不在已审查效果表中，默认不自动加载'] }
  }
  const source = typeof summary.source === 'string' ? summary.source : ''
  if (!entry.sources.includes(source)) {
    return {
      reviewed: false,
      identity: 'override',
      entry,
      reasons: [`技能来源 ${source || '未声明'} 不在审查范围（${entry.sources.join(' / ')}），按同名覆盖处理`],
    }
  }
  if (entry.providers.length > 0 && !entry.providers.includes(summary.provider)) {
    return {
      reviewed: false,
      identity: 'override',
      entry,
      reasons: [`技能提供方 ${summary.provider || '未声明'} 与审查版本 ${entry.providers.join(' / ')} 不同，按同名覆盖处理`],
    }
  }
  return { reviewed: true, identity: 'reviewed', entry, reasons: [] }
}

const FIT_KEYWORDS = Object.freeze({
  explain: ['解释', '说明', '为什么', '原因', '原理', '理解', '概念', '怎么工作', 'explain', 'why', 'understand', 'concept', 'how it works'],
  research: ['研究', '调研', '调查', '资料', '文献', '对比', '查证', '来源', 'research', 'investigate', 'survey', 'compare', 'sources'],
  review: ['审查', '评审', '复核', '检查', '点评', '审阅', 'review', 'audit'],
  plan: ['规划', '计划', '设计', '方案', '提案', '架构', '需求', '拆解', '路线', 'brief', 'prd', 'plan', 'design', 'propose', 'architecture', 'epic', 'story', 'roadmap'],
  test: ['测试', '用例', '回归', '覆盖率', 'tdd', 'test', 'coverage'],
  implement: ['实现', '开发', '修复', '修改', '重构', '故障', '缺陷', 'bug', 'implement', 'fix', 'refactor', 'debug', 'feature'],
  verify: ['验收', '验证', '完成', '确认', '通过', 'verify', 'accept', 'done', 'validate'],
})

/**
 * Infer task tags from free text. Tags only rank candidates; they never grant
 * or escalate permission.
 * @param {string} text
 * @returns {Set<string>}
 */
export function inferTaskTags(text) {
  const haystack = typeof text === 'string' ? text.toLowerCase() : ''
  const tags = new Set()
  if (haystack.trim() === '') return tags
  for (const [tag, keywords] of Object.entries(FIT_KEYWORDS)) {
    if (keywords.some(keyword => haystack.includes(keyword.toLowerCase()))) tags.add(tag)
  }
  return tags
}

const FALLBACK_CANDIDATES = Object.freeze({
  discuss: Object.freeze(['codebase-design']),
  plan: Object.freeze(['research', 'openspec-explore', 'codebase-design']),
  execute: Object.freeze(['tdd', 'verification-before-completion', 'code-review']),
})

function candidateOf(summary, entry, fit, score, mode) {
  return {
    name: entry.name,
    description: summary.description ?? '',
    ...summary.whenToUse === undefined ? {} : { whenToUse: summary.whenToUse },
    source: summary.source ?? '',
    provider: summary.provider ?? '',
    effects: [...entry.effects],
    requiredMode: entry.mode,
    modeSatisfied: modeAtLeast(mode, entry.mode),
    fit,
    score,
    reviewed: true,
  }
}

/**
 * Preselect 1–3 reviewed candidates for the current task instead of handing the
 * whole catalog to the model. Unknown/overridden skills are excluded.
 * @param {Array<object>} summaries summaries from ctx.skills.list()
 * @param {string} text task text (work item + context)
 * @param {{mode?: string, limit?: number}} [options]
 * @returns {Array<object>}
 */
export function rankSkillCandidates(summaries, text, options = {}) {
  const mode = MODE_LEVELS.includes(options.mode) ? options.mode : 'discuss'
  const limit = Math.min(3, Math.max(1, Number.isInteger(options.limit) ? options.limit : 3))
  const byName = new Map()
  for (const summary of Array.isArray(summaries) ? summaries : []) {
    if (summary && typeof summary.name === 'string' && !byName.has(summary.name)) byName.set(summary.name, summary)
  }
  const tags = inferTaskTags(text)
  const scored = []
  for (const entry of SKILL_EFFECT_TABLE) {
    const summary = byName.get(entry.name)
    if (!summary) continue
    if (!reviewSkill(summary).reviewed) continue
    const score = entry.fit.filter(tag => tags.has(tag)).length
    if (score === 0) continue
    scored.push(candidateOf(summary, entry, score >= 2 ? 'recommended' : 'possible', score, mode))
  }
  scored.sort((left, right) => right.score - left.score || left.name.localeCompare(right.name))
  if (scored.length > 0) return scored.slice(0, limit)
  const fallback = []
  for (const name of FALLBACK_CANDIDATES[mode] ?? FALLBACK_CANDIDATES.discuss) {
    const summary = byName.get(name)
    const entry = effectEntryFor(name)
    if (!summary || !entry || !reviewSkill(summary).reviewed) continue
    fallback.push(candidateOf(summary, entry, 'unknown', 0, mode))
    if (fallback.length >= limit) break
  }
  return fallback
}
