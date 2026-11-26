import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyUpdate, reconcileNext, renderDocument, selectNext, validateState } from '../core/index.js'
import { NOW, baseState, withFocus, withItem } from '../test-fixtures/state.mjs'

test('an open unknown comes before doing/todo', () => {
  const state = baseState()
  state.unknowns.push({ id: 'U1', question: '接口能不能读父会话', affects: '刷新方式', status: 'open', at: NOW })
  const result = selectNext(state)
  assert.equal(result.conclude, false)
  assert.match(result.next.action, /^查清：/)
  assert.equal(result.next.workItemId, 'W1')
})

test('a blocked item stays waiting while local work is selected', () => {
  const state = withItem(baseState(), 'W2', { status: 'blocked', note: '缺少账号' })
  const result = selectNext(state)
  assert.match(result.next.action, /^继续：/)
  assert.equal(result.next.workItemId, 'W1')
  assert.ok(result.waiting.some((entry) => entry.kind === 'blocked' && entry.id === 'W2'))
})

test('a future unknown is waiting, not a current recommendation', () => {
  const state = baseState()
  state.unknowns.push({ id: 'U1', question: '以后要不要做插件市场', affects: '长期方向', status: 'open', relevance: 'future', at: NOW })
  const result = selectNext(state)
  assert.equal(result.next.workItemId, 'W1')
  assert.ok(result.waiting.some((entry) => entry.kind === 'future-unknown' && entry.id === 'U1'))
})

test('an unmet precondition is skipped, not forced', () => {
  const state = withItem(baseState(), 'W2', {
    preconditions: [{ text: '需要第三方账号', status: 'unmet' }],
  })
  const result = selectNext(state)
  assert.equal(result.next.workItemId, 'W1')
  assert.ok(result.skipped.some((entry) => entry.kind === 'precondition' && entry.id === 'W2'))
})

test('all blocked work returns waiting without a recommendation', () => {
  let state = withItem(baseState(), 'W1', { status: 'blocked', note: '等外部条件' })
  state = withItem(state, 'W2', { status: 'blocked', note: '等账号' })
  const result = selectNext(state)
  assert.equal(result.next, null)
  assert.equal(result.conclude, false)
  assert.equal(result.waiting.length, 2)
})

test('done but unverified comes before doing/todo', () => {
  const state = withItem(baseState(), 'W1', { status: 'done', verification: { status: 'pending' } })
  const result = selectNext(state)
  assert.match(result.next.action, /^验证：/)
  assert.equal(result.next.workItemId, 'W1')
})

test('doing comes before todo and respects the current focus', () => {
  const state = baseState()
  const result = selectNext(state)
  assert.match(result.next.action, /^继续：/)
  assert.equal(result.next.workItemId, 'W1')

  const twoTodo = withItem(baseState(), 'W1', { status: 'todo' })
  const focused = withFocus(twoTodo, 'W2')
  const next = selectNext(focused)
  assert.match(next.next.action, /^开始：/)
  assert.equal(next.next.workItemId, 'W2')
})

test('a deferred item pauses instead of concluding', () => {
  const verified = withItem(baseState(), 'W1', {
    status: 'verified',
    verification: { status: 'passed', checkedAt: NOW, method: 'user confirmation' },
  })
  verified.workItems[0].evidence.push({ kind: 'confirmation', ref: '用户确认', at: NOW })
  const deferred = withItem(verified, 'W2', { status: 'deferred', note: '以后再做' })
  const result = selectNext(deferred)
  assert.equal(result.conclude, false)
  assert.equal(result.paused, true)
  assert.equal(result.next, null)
})

test('concludes only when all work items are complete', () => {
  const first = withItem(baseState(), 'W1', {
    status: 'verified',
    verification: { status: 'passed', checkedAt: NOW, method: 'user confirmation' },
  })
  first.workItems[0].evidence.push({ kind: 'confirmation', ref: '用户确认 W1', at: NOW })
  const second = withItem(first, 'W2', {
    status: 'verified',
    verification: { status: 'passed', checkedAt: NOW, method: 'user confirmation' },
  })
  second.workItems[1].evidence.push({ kind: 'confirmation', ref: '用户确认 W2', at: NOW })
  const result = selectNext(second)
  assert.equal(result.conclude, true)
  assert.equal(result.next, null)
})

test('no work items means setup, not completion', () => {
  const result = selectNext({ workItems: [], unknowns: [], currentFocus: null })
  assert.equal(result.needsSetup, true)
  assert.equal(result.conclude, false)
  assert.equal(result.next, null)
})

test('unmet preconditions block conclusion', () => {
  let state = withItem(baseState(), 'W1', {
    status: 'todo',
    preconditions: [{ text: '等账号', status: 'unmet' }],
  })
  state = withItem(state, 'W2', {
    status: 'todo',
    preconditions: [{ text: '等权限', status: 'unknown' }],
  })
  const result = selectNext(state)
  assert.equal(result.needsConditions, true)
  assert.equal(result.conclude, false)
  assert.equal(result.next, null)
})

test('the selected next passes state validation', () => {
  const state = baseState()
  const result = selectNext(state)
  const candidate = { ...state, next: result.next }
  assert.equal(validateState(candidate).ok, true)
  assert.ok(result.roadmap.length <= 3)
})

test('reconcileNext refreshes a next that points at a verified item', () => {
  const state = withItem(baseState(), 'W1', { status: 'verified', verification: { status: 'passed', checkedAt: NOW, method: 'command' } })
  const reconciled = reconcileNext(state)
  assert.equal(reconciled.next.workItemId, 'W2')
  assert.match(reconciled.next.action, /^开始：/)
  assert.equal(reconciled.next.kind, 'start')
  assert.equal(reconciled.currentFocus, 'W2')
})

test('reconcileNext leaves an unknown next anchored to a work item alone', () => {
  const state = withItem(baseState(), 'W1', { status: 'verified' })
  state.next = {
    kind: 'unknown',
    workItemId: 'W1',
    action: '查清：技能清单',
    why: '影响当前决定',
    criteria: '形成结论',
    decision: { needed: false },
    skill: { name: null, mode: 'none', state: 'none' },
  }
  const reconciled = reconcileNext(state)
  assert.equal(reconciled.next, state.next)
})

test('reconcileNext moves a verified focus to the next eligible work item', () => {
  const state = baseState()
  state.workItems[0].status = 'verified'
  state.workItems[1].status = 'verified'
  state.workItems.push({
    id: 'W3',
    title: '第三项',
    why: '后续',
    status: 'todo',
    evidence: [],
    verification: { status: 'none' },
    updatedAt: NOW,
    updatedBy: 'guide:test',
  })
  state.currentFocus = 'W2'
  state.next = {
    kind: 'verify',
    workItemId: 'W1',
    action: '验证：基础工作',
    why: '旧建议',
    criteria: '旧标准',
    decision: { needed: false },
    skill: { name: null, mode: 'none', state: 'none' },
  }
  const reconciled = reconcileNext(state)
  assert.equal(reconciled.next.workItemId, 'W3')
  assert.equal(reconciled.currentFocus, 'W3')
})

test('reconcileNext recomputes after the selected unknown is resolved', () => {
  const state = baseState()
  state.unknowns.push({ id: 'U1', question: '读不读父会话后续轮次', affects: '刷新方式', status: 'open', at: NOW })
  const selected = selectNext(state)
  assert.equal(selected.next.kind, 'unknown')
  assert.equal(selected.next.unknownId, 'U1')
  state.next = selected.next
  const resolved = applyUpdate(state, {
    action: 'resolve_unknown',
    payload: { id: 'U1', resolution: '不读，开新线程' },
  }, { now: NOW, writerId: 'guide:test' })
  const reconciled = reconcileNext(resolved)
  assert.equal(reconciled.next.kind, 'continue')
  assert.equal(reconciled.next.workItemId, 'W1')
  assert.equal(reconciled.currentFocus, 'W1')
})

test('reconcileNext clears the old next when all work is verified', () => {
  const state = baseState()
  state.workItems[0].status = 'verified'
  state.workItems[0].verification = { status: 'passed', checkedAt: NOW, method: 'command' }
  state.workItems[0].evidence.push({ kind: 'command', ref: 'npm test', at: NOW })
  state.workItems[1].status = 'verified'
  state.workItems[1].verification = { status: 'passed', checkedAt: NOW, method: 'command' }
  state.workItems[1].evidence.push({ kind: 'command', ref: 'npm test', at: NOW })
  assert.equal(selectNext(state).next, null)
  const reconciled = reconcileNext(state)
  assert.equal(reconciled.next, null)
  assert.equal(validateState(reconciled).ok, true)
  const rendered = renderDocument(reconciled)
  assert.match(rendered, /暂无下一步/)
  assert.doesNotMatch(rendered, /继续基础工作/)
})
