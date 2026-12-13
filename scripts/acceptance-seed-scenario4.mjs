import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderDocument } from '../guide-engine/core/index.js'

const workspace = resolve(process.argv[2] ?? '')
if (!workspace) throw new Error('workspace path required')
const now = new Date().toISOString()
mkdirSync(resolve(workspace, '.guide'), { recursive: true })
mkdirSync(resolve(workspace, 'docs'), { recursive: true })
writeFileSync(resolve(workspace, 'docs/done.md'), 'done\n')
const evidence = { kind: 'file', ref: 'docs/done.md', at: now }
const state = {
  schema: 1,
  version: 1,
  updatedAt: now,
  updatedBy: 'manual:preseed',
  project: { name: 'acceptance-4', goal: '验证没有可行动事项时正确停下', nonGoals: [], constraints: [] },
  currentFocus: 'W1',
  workItems: [
    {
      id: 'W1', title: '基础验收', why: '场景 4 的已完成对象',
      outcome: '文件存在', completionCriteria: 'docs/done.md 存在',
      goalRelevance: 'current', status: 'verified',
      evidence: [evidence],
      verification: { status: 'passed', method: 'file check', checkedAt: now },
      updatedAt: now, updatedBy: 'manual:preseed',
    },
    {
      id: 'W2', title: '后续验收', why: '场景 4 的已完成对象',
      outcome: '文件存在', completionCriteria: 'docs/done.md 存在',
      goalRelevance: 'current', status: 'verified',
      evidence: [evidence],
      verification: { status: 'passed', method: 'file check', checkedAt: now },
      updatedAt: now, updatedBy: 'manual:preseed',
    },
  ],
  decisions: [],
  unknowns: [],
  next: {
    kind: 'continue', workItemId: 'W1', action: '继续：基础验收',
    why: '旧简报残留的下一步', criteria: 'docs/done.md 存在',
    decision: { needed: false }, skill: { name: null, mode: 'none', state: 'none' },
  },
  basis: {
    threadId: 'manual:preseed', writerKind: 'manual', threadCreatedAt: '2026-11-26T09:00:00.000Z',
    inheritedEventCount: 0,
    observedThrough: {
      at: '2026-11-26T09:00:00.000Z', sessionId: null, turnEndSeq: null,
      sources: ['manual:preseed scenario4'],
    },
    evidenceCheckedAt: null, stale: false, staleReason: null, coverage: 'current',
  },
  conflicts: [],
  skillEvents: [],
}
writeFileSync(resolve(workspace, '.guide/PROJECT.md'), renderDocument(state))
