import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyUpdate, mergeStates, validateState } from '../core/index.js'
import { NOW, baseState, withFocus, withItem } from '../test-fixtures/state.mjs'

const LATER = '2026-11-25T19:00:00+08:00'
const OPTIONS = { now: LATER, writerId: 'guide:test' }

function addWorkItem(state, id, status = 'todo') {
  const next = structuredClone(state)
  next.workItems.push({
    id,
    title: `工作项 ${id}`,
    why: '测试',
    status,
    evidence: [],
    verification: { status: 'none' },
    updatedAt: NOW,
    updatedBy: 'guide:test',
  })
  return next
}

test('applyUpdate requires a clock and writer', () => {
  assert.throws(() => applyUpdate(baseState(), { action: 'set_focus', payload: { id: null } }, {}), (error) => error.code === 'GUIDE_CLOCK_REQUIRED')
})

test('set_status done requires evidence first', () => {
  assert.throws(
    () => applyUpdate(baseState(), { action: 'set_status', payload: { id: 'W2', status: 'done' } }, OPTIONS),
    (error) => error.code === 'GUIDE_INVALID_TRANSITION',
  )
})

test('add_evidence then set_status done increments the version', () => {
  const withEvidence = applyUpdate(baseState(), {
    action: 'add_evidence',
    payload: { id: 'W2', evidence: { kind: 'command', ref: 'npm test', at: LATER } },
  }, OPTIONS)
  assert.equal(withEvidence.version, 2)
  const done = applyUpdate(withEvidence, { action: 'set_status', payload: { id: 'W2', status: 'done' } }, OPTIONS)
  assert.equal(done.version, 3)
  assert.equal(done.workItems[1].status, 'done')
  assert.equal(validateState(done).ok, true)
})

test('verify with user confirmation requires and accepts a confirmation entry', () => {
  const withConfirmation = applyUpdate(baseState(), {
    action: 'add_evidence',
    payload: { id: 'W1', evidence: { kind: 'confirmation', ref: '用户确认基础工作', at: LATER } },
  }, OPTIONS)
  const verified = applyUpdate(withConfirmation, {
    action: 'verify',
    payload: {
      id: 'W1',
      result: 'passed',
      method: 'user confirmation',
      evidenceRefs: ['docs/a.md', '用户确认基础工作'],
    },
  }, OPTIONS)
  assert.equal(verified.workItems[0].status, 'verified')
  assert.equal(verified.workItems[0].verification.status, 'passed')
  assert.equal(verified.workItems[0].verification.method, 'user confirmation')
  assert.equal(validateState(verified).ok, true)
})

test('add_decision and add_unknown allocate ids', () => {
  const withDecision = applyUpdate(baseState(), {
    action: 'add_decision',
    payload: { question: '选哪个', choice: 'A', decidedBy: 'user', rationale: '更稳' },
  }, OPTIONS)
  assert.equal(withDecision.decisions[0].id, 'D1')
  const withUnknown = applyUpdate(withDecision, {
    action: 'add_unknown',
    payload: { question: '还缺什么', affects: '下一步', relevance: 'future', at: LATER },
  }, OPTIONS)
  assert.equal(withUnknown.unknowns[0].id, 'U1')
  assert.equal(withUnknown.unknowns[0].relevance, 'future')
  assert.equal(withUnknown.unknowns[0].at, LATER)
  const resolved = applyUpdate(withUnknown, {
    action: 'resolve_unknown',
    payload: { id: 'U1', resolution: '已查清' },
  }, OPTIONS)
  assert.equal(resolved.unknowns[0].status, 'resolved')
  assert.equal(resolved.unknowns[0].resolution, '已查清')
})

test('add_work_item requires user approval', () => {
  assert.throws(
    () => applyUpdate(baseState(), { action: 'add_work_item', payload: { title: '新功能', why: '测试' } }, OPTIONS),
    (error) => error.code === 'GUIDE_USER_APPROVAL_REQUIRED',
  )
  const added = applyUpdate(baseState(), {
    action: 'add_work_item',
    userApproved: true,
    payload: { title: '新功能', why: '测试' },
  }, OPTIONS)
  assert.equal(added.workItems.at(-1).id, 'W3')
})

test('add_work_item stores completion criteria and outcome', () => {
  const added = applyUpdate(baseState(), {
    action: 'add_work_item',
    userApproved: true,
    payload: {
      title: '真实验收',
      why: '纸面完成不算',
      completionCriteria: '在真实环境走通并留下证据',
      outcome: '确认功能真的可用',
    },
  }, OPTIONS)
  const item = added.workItems.at(-1)
  assert.equal(item.completionCriteria, '在真实环境走通并留下证据')
  assert.equal(item.outcome, '确认功能真的可用')
  assert.equal(validateState(added).ok, true)
})

test('task decomposition inside an authorized parent does not need approval', () => {
  const authorized = applyUpdate(baseState(), {
    action: 'set_authorization',
    payload: { id: 'W1', granted: true, scope: 'write', grantedBy: 'user' },
  }, OPTIONS)
  const added = applyUpdate(authorized, {
    action: 'add_work_item',
    payload: { title: '拆分任务', why: '在已授权范围内', parentWorkItemId: 'W1' },
  }, OPTIONS)
  assert.equal(added.workItems.at(-1).parentWorkItemId, 'W1')
  assert.throws(() => applyUpdate(authorized, {
    action: 'add_work_item',
    payload: { title: '扩大范围', why: '新功能', parentWorkItemId: 'W1', scopeExpansion: true },
  }, OPTIONS), (error) => error.code === 'GUIDE_USER_APPROVAL_REQUIRED')
})

test('mergeStates keeps a change made by only one side', () => {
  const base = baseState()
  const mine = withItem(base, 'W1', { title: '我的标题', updatedAt: LATER })
  const merged = mergeStates(base, mine, base, OPTIONS)
  assert.equal(merged.workItems[0].title, '我的标题')
  assert.equal(merged.version, 2)
  assert.equal(validateState(merged).ok, true)
})

test('mergeStates prefers the newer record when both sides changed it', () => {
  const base = baseState()
  const mine = withItem(base, 'W1', { title: '我的标题', updatedAt: LATER })
  const theirs = withItem(base, 'W1', { title: '对方标题', updatedAt: '2026-11-25T20:00:00+08:00' })
  const merged = mergeStates(base, mine, theirs, OPTIONS)
  assert.equal(merged.workItems[0].title, '对方标题')
  assert.ok(merged.conflicts.some((entry) => entry.field === 'workItems'))
})

test('mergeStates records a currentFocus conflict and keeps mine', () => {
  let base = addWorkItem(baseState(), 'W3')
  base = withFocus(base, 'W1')
  const mine = withFocus(base, 'W2')
  const theirs = withFocus(base, 'W3')
  const merged = mergeStates(base, mine, theirs, OPTIONS)
  assert.equal(merged.currentFocus, 'W2')
  assert.ok(merged.conflicts.some((entry) => entry.field === 'currentFocus'))
  assert.equal(merged.version, 2)
})

test('mergeStates unions observed sources and takes the newer observed time', () => {
  const base = baseState()
  const mine = structuredClone(base)
  mine.basis.observedThrough.sources = ['mine']
  const theirs = structuredClone(base)
  theirs.basis.observedThrough.sources = ['theirs']
  theirs.basis.observedThrough.at = LATER
  const merged = mergeStates(base, mine, theirs, OPTIONS)
  assert.deepEqual([...merged.basis.observedThrough.sources].sort(), ['mine', 'theirs'])
  assert.equal(merged.basis.observedThrough.at, LATER)
})

test('a work-item conflict leaves a completed item as needs-review', () => {
  const base = baseState()
  const mine = withItem(base, 'W1', {
    status: 'verified',
    completionCriteria: '标准 A',
    verification: { status: 'passed', checkedAt: LATER, method: 'command' },
    updatedAt: LATER,
  })
  const theirs = withItem(base, 'W1', {
    status: 'verified',
    completionCriteria: '标准 A',
    verification: { status: 'passed', checkedAt: '2026-11-25T20:00:00+08:00', method: 'command' },
    updatedAt: '2026-11-25T20:00:00+08:00',
  })
  const merged = mergeStates(base, mine, theirs, OPTIONS)
  assert.equal(merged.workItems[0].status, 'done')
  assert.equal(merged.workItems[0].verification.status, 'needs-review')
  assert.ok(merged.conflicts.some((entry) => entry.field === 'workItems' && entry.status === 'open'))
})

test('changing the completion standard invalidates an old verification', () => {
  let base = baseState()
  base = withItem(base, 'W1', {
    status: 'verified',
    completionCriteria: '标准 A',
    verification: { status: 'passed', checkedAt: NOW, method: 'command' },
  })
  const mine = withItem(base, 'W1', { completionCriteria: '标准 B', updatedAt: LATER })
  const merged = mergeStates(base, mine, structuredClone(base), OPTIONS)
  assert.equal(merged.workItems[0].status, 'done')
  assert.equal(merged.workItems[0].verification.status, 'needs-review')
  assert.ok(merged.conflicts.some((entry) => entry.field === 'completionCriteria'))
})

test('set_authorization and record_skill are separate records', () => {
  const authorized = applyUpdate(baseState(), {
    action: 'set_authorization',
    payload: { id: 'W1', granted: true, scope: 'write', grantedBy: 'user' },
  }, OPTIONS)
  assert.equal(authorized.workItems[0].authorization.granted, true)
  const recorded = applyUpdate(authorized, {
    action: 'record_skill',
    payload: { workItemId: 'W1', skill: 'research', phase: 'loaded' },
  }, OPTIONS)
  assert.equal(recorded.skillEvents[0].id, 'S1')
  assert.equal(recorded.skillEvents[0].phase, 'loaded')
  assert.equal(validateState(recorded).ok, true)
  assert.throws(() => applyUpdate(baseState(), {
    action: 'set_authorization',
    payload: { id: 'W1', granted: true, scope: 'root', grantedBy: 'user' },
  }, OPTIONS), (error) => error.code === 'GUIDE_AUTHORIZATION_INVALID')
})

test('requested and failed skill events are distinct from loaded', () => {
  const requested = applyUpdate(baseState(), {
    action: 'record_skill',
    payload: { workItemId: 'W1', skill: 'grill-me', phase: 'requested' },
  }, OPTIONS)
  const failed = applyUpdate(requested, {
    action: 'record_skill',
    payload: { workItemId: 'W1', skill: 'grill-me', phase: 'failed', note: '技能被停用' },
  }, OPTIONS)
  assert.deepEqual(failed.skillEvents.map((event) => event.phase), ['requested', 'failed'])
  assert.equal(validateState(failed).ok, true)
})

test('set_next accepts null to clear a stale recommendation', () => {
  const cleared = applyUpdate(baseState(), {
    action: 'set_next',
    payload: { next: null },
  }, OPTIONS)
  assert.equal(cleared.next, null)
  assert.equal(validateState(cleared).ok, true)
})

test('record_observation records sources and distinguishes the evidence check', () => {
  const observed = applyUpdate(baseState(), {
    action: 'record_observation',
    payload: { sources: ['session parent turn 2', 'docs/a.md'], evidenceChecked: true },
  }, {
    ...OPTIONS,
    observed: { at: LATER, sessionId: 'child-session', threadCreatedAt: NOW },
  })
  assert.deepEqual(observed.basis.observedThrough.sources, ['session parent turn 2', 'docs/a.md'])
  assert.equal(observed.basis.observedThrough.at, LATER)
  assert.equal(observed.basis.observedThrough.sessionId, 'child-session')
  assert.equal(observed.basis.evidenceCheckedAt, LATER)
  assert.equal(observed.basis.coverage, 'current')
  assert.equal(validateState(observed).ok, true)

  const noEvidence = applyUpdate(baseState(), {
    action: 'record_observation',
    payload: { sources: ['session parent turn 2'] },
  }, { ...OPTIONS, observed: { at: LATER, sessionId: 'child-session', threadCreatedAt: NOW } })
  assert.equal(noEvidence.basis.evidenceCheckedAt, null)
  assert.throws(() => applyUpdate(baseState(), {
    action: 'record_observation',
    payload: { sources: [] },
  }, OPTIONS), (error) => error.code === 'GUIDE_OBSERVATION_INVALID')
})
