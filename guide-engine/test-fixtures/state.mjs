/** Shared fixture for the pure-core tests. */

export const NOW = '2026-11-25T18:00:00+08:00'

export function baseState() {
  return {
    schema: 1,
    version: 1,
    updatedAt: NOW,
    updatedBy: 'guide:test',
    project: {
      name: 'demo',
      goal: '帮助用户看懂项目并决定下一步',
      nonGoals: ['替代主会话'],
      constraints: ['一个项目一份'],
    },
    currentFocus: 'W1',
    workItems: [
      {
        id: 'W1',
        title: '基础工作',
        why: '验证核心',
        status: 'doing',
        evidence: [
          { kind: 'file', ref: 'docs/a.md', hash: 'sha256:aaa', at: NOW },
        ],
        verification: { status: 'none' },
        updatedAt: NOW,
        updatedBy: 'guide:test',
      },
      {
        id: 'W2',
        title: '第二项',
        why: '后续',
        status: 'todo',
        evidence: [],
        verification: { status: 'none' },
        updatedAt: NOW,
        updatedBy: 'guide:test',
      },
    ],
    decisions: [],
    unknowns: [],
    next: {
      workItemId: 'W1',
      action: '继续基础工作',
      why: '当前焦点',
      criteria: '有完成证据并通过验证',
      decision: { needed: false },
      skill: { name: null, mode: 'none', state: 'none' },
    },
    basis: {
      threadId: 'session-test',
      writerKind: 'guide',
      threadCreatedAt: NOW,
      inheritedEventCount: 10,
      observedThrough: {
        at: NOW,
        sessionId: 'session-parent',
        turnEndSeq: 42,
        sources: ['test'],
      },
      evidenceCheckedAt: null,
      stale: false,
      staleReason: null,
      coverage: 'current',
    },
    conflicts: [],
  }
}

export function withItem(state, id, patch) {
  const next = structuredClone(state)
  const item = next.workItems.find((entry) => entry.id === id)
  if (!item) throw new Error(`missing work item ${id}`)
  Object.assign(item, patch)
  return next
}

export function withFocus(state, id) {
  const next = structuredClone(state)
  next.currentFocus = id
  return next
}
