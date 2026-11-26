import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computeFreshness, markStale } from '../core/index.js'
import { baseState } from '../test-fixtures/state.mjs'

test('equal thread and file times are current', () => {
  const result = computeFreshness(baseState())
  assert.equal(result.stale, false)
  assert.equal(result.coverage, 'current')
  assert.deepEqual(result.warnings, [])
})

test('a newer thread means the state is behind the thread', () => {
  const state = baseState()
  state.basis.threadCreatedAt = '2026-11-25T19:00:00+08:00'
  const result = computeFreshness(state)
  assert.equal(result.coverage, 'state-behind-thread')
  assert.equal(result.stale, false)
  assert.match(result.warnings[0], /线程比项目文件新/)
})

test('a newer file means the thread lacks details', () => {
  const state = baseState()
  state.basis.observedThrough.at = '2026-11-25T19:00:00+08:00'
  const result = computeFreshness(state)
  assert.equal(result.coverage, 'thread-behind-state')
  assert.match(result.warnings[0], /项目文件比线程新/)
})

test('a changed file hash marks the state stale', () => {
  const result = computeFreshness(baseState(), { evidenceHashes: { 'docs/a.md': 'sha256:bbb' } })
  assert.equal(result.stale, true)
  assert.match(result.staleReason, /evidence changed/)
})

test('the stale flag carries its reason', () => {
  const state = baseState()
  state.basis.stale = true
  state.basis.staleReason = '用户说情况变了'
  const result = computeFreshness(state)
  assert.equal(result.stale, true)
  assert.equal(result.staleReason, '用户说情况变了')
})

test('markStale returns a copy with a reason', () => {
  const state = baseState()
  const next = markStale(state, '文件变了')
  assert.equal(next.basis.stale, true)
  assert.equal(next.basis.staleReason, '文件变了')
  assert.equal(state.basis.stale, false)
  assert.throws(() => markStale(state, ''), TypeError)
})
