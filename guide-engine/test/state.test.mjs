import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parseDocument,
  renderDocument,
  validateState,
} from '../core/index.js'
import { baseState } from '../test-fixtures/state.mjs'

test('validateState accepts the fixture', () => {
  const result = validateState(baseState())
  assert.deepEqual(result.errors, [])
  assert.equal(result.ok, true)
})

test('parse + render round-trips the state', () => {
  const state = baseState()
  const document = renderDocument(state)
  assert.match(document, /^# 项目简报/m)
  assert.match(document, /<!-- guide-state/)
  const parsed = parseDocument(document)
  assert.deepEqual(parsed.state, state)
  assert.equal(validateState(parsed.state).ok, true)
})

test('parseDocument rejects a missing or invalid block', () => {
  assert.throws(() => parseDocument('# empty'), (error) => error.code === 'GUIDE_STATE_MISSING_BLOCK')
  assert.throws(
    () => parseDocument('<!-- guide-state\n{ nope }\n-->'),
    (error) => error.code === 'GUIDE_STATE_INVALID_JSON',
  )
})

test('done requires evidence', () => {
  const state = baseState()
  state.workItems[1].status = 'done'
  const result = validateState(state)
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((entry) => entry.code === 'GUIDE_INVALID_TRANSITION'))
})

test('verified requires a passed verification', () => {
  const state = baseState()
  state.workItems[0].status = 'verified'
  const result = validateState(state)
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((entry) => entry.path.endsWith('verification.status')))
})

test('user confirmation requires a confirmation evidence entry', () => {
  const state = baseState()
  state.workItems[0].status = 'verified'
  state.workItems[0].verification = { status: 'passed', checkedAt: state.updatedAt, method: 'user confirmation' }
  const missing = validateState(state)
  assert.equal(missing.ok, false)

  state.workItems[0].evidence.push({ kind: 'confirmation', ref: '用户确认了结果', at: state.updatedAt })
  const ok = validateState(state)
  assert.equal(ok.ok, true, JSON.stringify(ok.errors))
})

test('currentFocus and next must reference existing work items', () => {
  const focus = baseState()
  focus.currentFocus = 'W9'
  assert.ok(validateState(focus).errors.some((entry) => entry.path === 'currentFocus'))

  const next = baseState()
  next.next.workItemId = 'W9'
  assert.ok(validateState(next).errors.some((entry) => entry.path === 'next.workItemId'))
})

test('basis writerKind and confirmation ref are validated', () => {
  const writer = baseState()
  writer.basis.writerKind = 'bot'
  assert.equal(validateState(writer).ok, false)

  const confirmation = baseState()
  confirmation.workItems[0].evidence.push({ kind: 'confirmation', ref: '', at: confirmation.updatedAt })
  assert.equal(validateState(confirmation).ok, false)
})

test('eligibility, authorization, and skill-event fields validate', () => {
  const state = baseState()
  state.workItems[0].goalRelevance = 'future'
  state.workItems[0].preconditions = [{ text: '需要账号', status: 'unmet' }]
  state.workItems[0].authorization = { granted: true, scope: 'write', grantedBy: 'user', at: state.updatedAt }
  state.unknowns.push({ id: 'U1', question: '以后做不做', affects: '长期', status: 'open', relevance: 'future', at: state.updatedAt })
  state.skillEvents = [{ id: 'S1', workItemId: 'W1', skill: 'research', phase: 'loaded', at: state.updatedAt, by: 'guide:test' }]
  assert.equal(validateState(state).ok, true)

  const bad = baseState()
  bad.skillEvents = [{ id: 'S1', workItemId: 'W9', skill: 'research', phase: 'loaded', at: bad.updatedAt, by: 'guide:test' }]
  assert.equal(validateState(bad).ok, false)
})

test('needs-review is valid for a done item', () => {
  const state = baseState()
  state.workItems[0].status = 'done'
  state.workItems[0].completionCriteria = '有证据'
  state.workItems[0].verification = { status: 'needs-review' }
  assert.equal(validateState(state).ok, true)
})
