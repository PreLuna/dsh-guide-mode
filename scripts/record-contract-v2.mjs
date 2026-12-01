/** Authorized workspace bookkeeping. External test reports are not native DSH receipts. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertValidState, migrateProject, parseDocument, renderDocument } from '../guide-engine/core/index.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const evidenceRoot = join(root, 'evidence/contract-v2-2026-11-28')
const reportFile = join(evidenceRoot, 'test-results-final.json')
const reports = JSON.parse(readFileSync(reportFile, 'utf8'))
const nativeFile = join(evidenceRoot, 'native-smoke/result.json')
const native = JSON.parse(readFileSync(nativeFile, 'utf8'))
const installation = JSON.parse(readFileSync(join(evidenceRoot, 'live-install/result.json'), 'utf8'))
if (!reports.length || reports.some(report => !report.passed) || native.status !== 'passed' || installation.preset !== '1.4.0' || installation.status !== 'installed-awaiting-restart') throw new Error('Actual passing tests and completed cold installation are required')
const projectFile = join(root, '.guide/PROJECT.md'), original = readFileSync(projectFile, 'utf8')
const parsed = parseDocument(original).state, state = migrateProject(parsed), now = new Date().toISOString()
let backup = null
if (parsed.schema === 1) {
  const sha = createHash('sha256').update(original).digest('hex').slice(0, 16)
  backup = join(root, `.guide/migrations/schema-1-v${parsed.version}-${sha}.md`)
  mkdirSync(dirname(backup), { recursive: true })
  if (existsSync(backup)) { if (readFileSync(backup, 'utf8') !== original) throw new Error('Backup differs') }
  else writeFileSync(backup, original, { flag: 'wx' })
}
const allocate = (items, prefix) => `${prefix}${1 + Math.max(0, ...items.map(item => Number(item.id.match(new RegExp(`^${prefix}(\\d+)$`))?.[1] ?? 0)))}`
const proof = (relative, note) => ({ kind: 'file', ref: relative, at: now,
  hash: `sha256:${createHash('sha256').update(readFileSync(join(root, relative))).digest('hex')}`, note })
const milestones = [
  { title: '授权与证据受控试点（1.3.1）', why: '把纸面授权与自述证据接到实际宿主执行',
    completionCriteria: '授权守卫、真实检查与失效规则已实现；本地安装及基础入口已核对。此项不代替 W5 体验确认。',
    evidence: [proof('evidence/feedback-903dda02/live-audit.json', '真实 1.3.1 安装及源码核对'), proof('evidence/feedback-903dda02/native-smoke-131/result.json', '原生 SDK 与真实 CLI；不是完整 GUI 体验验收')] },
  { title: '字段、工具和验收契约收口（1.4.0）', why: '消除重复权限和无效入口，明确标准及证据归属',
    completionCriteria: '八工具收口；schema 1 备份迁移；逐条验收；跨会话证据与失效；完整回归及原生 SDK 检查通过；冷安装完成。真实重启与体验反馈独立记录。',
    evidence: [proof('evidence/contract-v2-2026-11-28/test-results-final.json', `${reports.length} 组程序回归通过`), proof('evidence/contract-v2-2026-11-28/native-smoke/result.json', '原生服务注入、逐条验收和跨会话查询通过'), proof('evidence/contract-v2-2026-11-28/live-install/result.json', '冷安装完成，等待用户重启')] },
]
for (const milestone of milestones) {
  const existing = state.workItems.find(item => item.title === milestone.title)
  const entry = { ...milestone, id: existing?.id ?? allocate(state.workItems, 'W'), status: 'verified', goalRelevance: 'current',
    acceptanceCriteria: [], changeRefs: [], evidenceEpoch: 0, scopeRevision: 0, updatedAt: now, updatedBy: 'main:codex',
    verification: { status: 'passed', checkedAt: now, method: '外部程序回归与安装核对；不是 DSH v2 回执', legacy: true },
    note: '本会话的外部实测结论。未伪造原生会话回执，不授予任何 DSH 权限；不能凭此直接授权新变更归档。' }
  if (existing) Object.assign(existing, entry)
  else state.workItems.push(entry)
}
const experience = state.workItems.find(item => item.id === 'W5')
if (experience && !(experience.status === 'verified' && experience.verification.status === 'passed')) {
  experience.status = 'doing'
  experience.note = `${experience.note ?? ''}；2026-11-28 按用户确认的推进顺序恢复，等待本人体验反馈，不因技术回归而标通过。`
  experience.acceptanceCriteria = [
    ['C1', '用户能用自己的话说清现在在做什么及哪些技术工作已完成'],
    ['C2', '用户能说明为什么建议当前下一步'],
    ['C3', '用户能说明下一步具体做什么、何时算完成'],
    ['C4', '用户能区分需要自己决定的取舍与 AI 自行处理的实现细节'],
  ].map(([id, text]) => ({ id, text, method: 'user', required: true }))
  experience.scopeRevision = (experience.scopeRevision ?? 0) + 1
  experience.updatedAt = now; experience.updatedBy = 'main:codex'
  state.currentFocus = 'W5'
}
const question = '本轮契约收口的事实源与推进顺序'
if (!state.decisions.some(decision => decision.question === question)) state.decisions.push({ id: allocate(state.decisions, 'D'), question,
  choice: '项目事实、宿主权限与回执、OpenSpec 具体任务、BMAD 专业方法分别负责；先成果回填与契约，再接口瘦身和证据对应，最后独立进行 W5 体验确认。',
  rationale: '用户明确同意建议和顺序并要求直接推进；实现细节由代理处理，不把程序测试当作用户理解确认。', decidedBy: 'user', at: now })
state.schema = 2; state.next = null; state.version = parsed.version + 1; state.updatedAt = now; state.updatedBy = 'main:codex'
state.basis.writerKind = 'main'; state.basis.coverage = 'unknown'
state.basis.observedThrough = { at: now, sessionId: null, turnEndSeq: null,
  sources: ['用户本会话确认推进顺序', 'file docs/GUIDE-STATE.md', 'file docs/W5-EXPERIENCE-TEST.md', 'command node scripts/test.mjs', 'file evidence/contract-v2-2026-11-28/native-smoke/result.json', 'file evidence/contract-v2-2026-11-28/live-install/result.json'] }
state.basis.evidenceCheckedAt = now; state.basis.stale = false; state.basis.staleReason = null
assertValidState(state)
if (readFileSync(projectFile, 'utf8') !== original) throw new Error('Project changed during bookkeeping; retry from latest')
writeFileSync(projectFile, renderDocument(state))
const readmeFile = join(root, '.guide/README.md')
const readme = readFileSync(readmeFile, 'utf8')
if (!readme.includes('当前契约：preset 1.4.0')) writeFileSync(readmeFile, readme.replace(/^(#.*\r?\n)/, '$1\n> 当前契约：preset 1.4.0，项目 schema 2、八工具，见 [当前规则](../docs/GUIDE-STATE.md)。下面的四工具/旧授权说明保留为历史，不覆盖当前行为。迁移原文保存在本地 migrations/；W5 已恢复但未验收通过。\n'))
writeFileSync(join(evidenceRoot, 'project-update.json'), JSON.stringify({ status: 'recorded', schema: 2, version: state.version, backup,
  milestones: state.workItems.filter(item => milestones.some(milestone => milestone.title === item.title)).map(item => ({ id: item.id, title: item.title, status: item.status })),
  focus: state.currentFocus, experienceStatus: experience?.status, nativeReceiptsInvented: false, applicationRestarted: false }, null, 2) + '\n')
