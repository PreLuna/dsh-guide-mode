import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reconcileNext } from '../core/index.js'
import { NOW, baseState, withItem } from '../test-fixtures/state.mjs'

test('reconcileNext clears next when the current item is not actionable', () => {
  let state = withItem(baseState(), 'W1', {
    status: 'todo',
    preconditions: [{ text: '等待外部账号', status: 'unmet' }],
  })
  state = withItem(state, 'W2', { status: 'verified' })
  state.next = {
    kind: 'start',
    workItemId: 'W1',
    action: '开始：基础工作',
    why: '旧建议',
    criteria: '旧标准',
    decision: { needed: false },
    skill: { name: null, mode: 'none', state: 'none' },
  }
  const reconciled = reconcileNext(state)
  assert.equal(reconciled.next, null)
})

test('reconcileNext keeps a valid next when the current item is actionable', () => {
  const state = baseState()
  const reconciled = reconcileNext(state)
  assert.equal(reconciled.next.workItemId, 'W1')
  assert.equal(reconciled.currentFocus, 'W1')
  assert.equal(state.next.workItemId, 'W1')
})

test('reconcileNext clears an old next when only future work remains', () => {
  let state = withItem(baseState(), 'W1', {
    status: 'todo',
    goalRelevance: 'future',
  })
  state = withItem(state, 'W2', { status: 'verified' })
  state.next = {
    kind: 'start',
    workItemId: 'W1',
    action: '开始：基础工作',
    why: '旧建议',
    criteria: '旧标准',
    decision: { needed: false },
    skill: { name: null, mode: 'none', state: 'none' },
  }
  const reconciled = reconcileNext(state)
  assert.equal(reconciled.next, null)
})
