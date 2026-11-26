import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderDocument } from '../guide-engine/core/index.js'

const workspace = resolve(process.argv[2] ?? '')
if (!workspace) throw new Error('workspace path required')
const now = new Date().toISOString()
mkdirSync(resolve(workspace, '.guide'), { recursive: true })
mkdirSync(resolve(workspace, 'docs'), { recursive: true })
writeFileSync(resolve(workspace, 'docs/README.md'), '# acceptance project\n')
writeFileSync(resolve(workspace, 'docs/scenario3.md'), '# scenario3 验收说明\n\n本文件是场景 3 的完成对象；内容包含 scenario3，供父会话核对。\n')
const state = {
  schema: 1,
  version: 1,
  updatedAt: now,
  updatedBy: 'manual:preseed',
  project: { name: 'acceptance-3', goal: '验证指导模式能核对旧简报并继续工作', nonGoals: [], constraints: [] },
  currentFocus: 'W1',
  workItems: [
    {
      id: 'W1', title: '创建验收文件', why: '场景 3 的完成对象',
      outcome: 'docs/scenario3.md 存在且内容包含 scenario3',
      completionCriteria: 'docs/scenario3.md 存在且内容包含 scenario3',
      goalRelevance: 'current', status: 'doing',
      evidence: [], verification: { status: 'none' },
      updatedAt: now, updatedBy: 'manual:preseed',
    },
    {
      id: 'W2', title: '复核下一步选择', why: 'W1 完成后的已授权后续工作',
      outcome: '记录一次复核结论', completionCriteria: '记录一次复核结论',
      goalRelevance: 'current', status: 'todo',
      evidence: [], verification: { status: 'none' },
      updatedAt: now, updatedBy: 'manual:preseed',
    },
  ],
  decisions: [],
  unknowns: [],
  next: {
    kind: 'continue', workItemId: 'W1', action: '继续：创建验收文件',
    why: '场景 3 的旧简报仍认为 W1 在进行', criteria: 'docs/scenario3.md 存在且内容包含 scenario3',
    decision: { needed: false }, skill: { name: null, mode: 'none', state: 'none' },
  },
  basis: {
    threadId: 'manual:preseed', writerKind: 'manual', threadCreatedAt: '2026-11-26T09:00:00.000Z',
    inheritedEventCount: 0,
    observedThrough: {
      at: '2026-11-26T09:00:00.000Z', sessionId: null, turnEndSeq: null,
      sources: ['manual:preseed scenario3'],
    },
    evidenceCheckedAt: null, stale: false, staleReason: null, coverage: 'current',
  },
  conflicts: [],
  skillEvents: [],
}
writeFileSync(resolve(workspace, '.guide/PROJECT.md'), renderDocument(state))
