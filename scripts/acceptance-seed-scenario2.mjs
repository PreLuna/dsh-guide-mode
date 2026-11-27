import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { renderDocument } from '../guide-engine/core/index.js'

const workspace = resolve(process.argv[2] ?? '')
if (!workspace) throw new Error('workspace path required')
const now = new Date().toISOString()
mkdirSync(resolve(workspace, '.guide'), { recursive: true })
mkdirSync(resolve(workspace, 'docs'), { recursive: true })
writeFileSync(resolve(workspace, 'docs/scenario2.md'), 'scenario2 验收说明：这是一项真实完成的文件。\n')
const state = {
  schema: 1,
  version: 1,
  updatedAt: now,
  updatedBy: 'manual:preseed',
  project: { name: 'acceptance-2', goal: '让下一步建议更贴实际', nonGoals: [], constraints: [] },
  currentFocus: 'W1',
  workItems: [
    {
      id: 'W1', title: '写验收说明', why: '验证阶段完成与证据核对', outcome: '有一份可核对的文件',
      completionCriteria: 'docs/scenario2.md 存在且包含 scenario2', goalRelevance: 'current',
      status: 'doing', evidence: [], verification: { status: 'none' }, updatedAt: now, updatedBy: 'manual:preseed',
    },
    {
      id: 'W2', title: '复核下一步选择', why: '完成后继续推进', outcome: '下一步建议经过复核',
      completionCriteria: 'docs/scenario2-next.md 存在且包含 next', goalRelevance: 'current',
      status: 'todo', evidence: [], verification: { status: 'none' }, updatedAt: now, updatedBy: 'manual:preseed',
    },
  ],
  decisions: [],
  unknowns: [],
  next: {
    kind: 'continue', workItemId: 'W1', action: '继续：写验收说明', why: '当前正在做',
    criteria: 'docs/scenario2.md 存在且包含 scenario2',
    decision: { needed: false }, skill: { name: null, mode: 'none', state: 'none' },
  },
  basis: {
    threadId: 'manual:preseed', writerKind: 'manual', threadCreatedAt: now, inheritedEventCount: 0,
    observedThrough: { at: now, sessionId: null, turnEndSeq: null, sources: ['preseed'] },
    evidenceCheckedAt: null, stale: false, staleReason: null, coverage: 'current',
  },
  conflicts: [],
  skillEvents: [],
}
writeFileSync(resolve(workspace, '.guide/PROJECT.md'), renderDocument(state))
