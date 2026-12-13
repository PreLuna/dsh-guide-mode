/**
 * Question bridge transport checks (W5-ASK).
 *
 *   node guide-panel/test/questions.test.mjs
 */
import assert from 'node:assert/strict'
import {
  MAX_OPTIONS, askTimeoutMs, createQuestionService, normalizeQuestion,
} from '../questions.js'

// ── payload validation ───────────────────────────────────────────────────
const options = [
  { id: 'A', label: '先补标准', description: '只写 openspec/' },
  { id: 'B', label: '先改代码' },
]
assert.deepEqual(normalizeQuestion({ question: '先做哪个？', options }), {
  question: '先做哪个？',
  options: [
    { id: 'A', label: '先补标准', description: '只写 openspec/' },
    { id: 'B', label: '先改代码', description: '' },
  ],
  allowCustom: true,
  customLabel: '',
})
assert.equal(normalizeQuestion({ question: 'q', options, allowCustom: false, customLabel: '  ' }).allowCustom, false)
assert.equal(normalizeQuestion({ question: 'q', options }).customLabel, '', 'an empty label lets the client localize its own fallback')
assert.throws(() => normalizeQuestion({ question: '', options }), /question/)
assert.throws(() => normalizeQuestion({ question: 'q', options: [options[0]] }), /2–5/)
assert.throws(() => normalizeQuestion({ question: 'q', options: [...options, ...options] }), /id 重复/)
assert.throws(() => normalizeQuestion({ question: 'q', options: [{ id: 'A' }, ...options.slice(1)] }), /label/)
assert.equal(askTimeoutMs(undefined), 600_000)
assert.equal(askTimeoutMs(1, 10), 10, 'the injectable floor keeps tests fast')
assert.equal(askTimeoutMs(9_999_999), 1_800_000)

// ── answered / custom / stale / superseded / timeout ─────────────────────
{
  const service = createQuestionService()
  const promise = service.ask({ childId: 'c1', question: '先做哪个？', options })
  const card = service.peek('c1')
  assert.equal(card.question, '先做哪个？')
  assert.equal(card.options.length, 2)
  assert.equal(service.peek('other'), null)
  assert.deepEqual(service.answer('c1', { questionId: 'wrong', choiceId: 'A' }), { ok: false, code: 'GUIDE_ASK_STALE' })
  assert.deepEqual(service.answer('c1', { questionId: card.questionId, choiceId: 'Z' }), { ok: false, code: 'GUIDE_ASK_UNKNOWN_CHOICE' })
  assert.deepEqual(service.answer('c1', { questionId: card.questionId }), { ok: false, code: 'GUIDE_ASK_EMPTY' })
  assert.deepEqual(service.answer('c1', { questionId: card.questionId, choiceId: 'A', customText: 'x' }), { ok: false, code: 'GUIDE_ASK_AMBIGUOUS' })
  assert.deepEqual(service.answer('c1', { questionId: card.questionId, choiceId: 'A' }), { ok: true, code: null })
  assert.equal(service.peek('c1'), null)
  const result = await promise
  assert.equal(result.status, 'answered')
  assert.equal(result.choiceId, 'A')
  assert.equal(result.customText, null)
  assert.equal(result.questionId, card.questionId)
}

{
  const service = createQuestionService()
  const promise = service.ask({ childId: 'c2', question: 'q', options })
  const card = service.peek('c2')
  service.answer('c2', { questionId: card.questionId, customText: '  先别动  ' })
  const result = await promise
  assert.equal(result.choiceId, null)
  assert.equal(result.customText, '先别动')
}

{
  const service = createQuestionService()
  const first = service.ask({ childId: 'c3', question: 'q1', options })
  const second = service.ask({ childId: 'c3', question: 'q2', options })
  assert.equal((await first).status, 'superseded')
  const card = service.peek('c3')
  assert.equal(card.question, 'q2')
  assert.equal(service.answer('c3', { questionId: card.questionId, choiceId: 'B' }).ok, true)
  assert.equal((await second).status, 'answered')
}

{
  const service = createQuestionService()
  const promise = service.ask({ childId: 'c4', question: 'q', options })
  assert.equal(service.cancel('c4'), true)
  assert.equal((await promise).status, 'aborted')
  assert.equal(service.answer('c4', { questionId: 'x', choiceId: 'A' }).code, 'GUIDE_ASK_UNKNOWN')
  assert.equal(service.cancel('missing'), false)
}

{
  const service = createQuestionService({ minimumTimeoutMs: 10 })
  const promise = service.ask({ childId: 'c5', question: 'q', options, timeoutMs: 10 })
  const result = await promise
  assert.equal(result.status, 'timeout')
  assert.equal(service.peek('c5'), null)
}

{
  const service = createQuestionService({ minimumTimeoutMs: 10 })
  const first = service.ask({ childId: 'c6', question: 'q', options, timeoutMs: 10_000 })
  const second = service.ask({ childId: 'c7', question: 'q', options, timeoutMs: 10_000 })
  service.clear()
  assert.equal((await first).status, 'aborted')
  assert.equal((await second).status, 'aborted')
  assert.equal(service.size(), 0)
}

// A card never accepts a custom answer when the question disabled it.
{
  const service = createQuestionService()
  const promise = service.ask({ childId: 'c8', question: 'q', options, allowCustom: false })
  const card = service.peek('c8')
  assert.deepEqual(service.answer('c8', { questionId: card.questionId, customText: 'x' }), { ok: false, code: 'GUIDE_ASK_CUSTOM_DISABLED' })
  service.cancel('c8')
  await promise
}

assert.equal(MAX_OPTIONS, 5)

// Parent-scoped lookup lets the panel show a card even when the guide child is
// not in its visible-thread list.
{
  const service = createQuestionService()
  const promise = service.ask({ childId: 'c9', parentSessionId: 'parent-a', question: 'q', options })
  assert.equal(service.peekParent('parent-a')?.childId, 'c9')
  assert.equal(service.peekParent('parent-b'), null)
  assert.equal(service.peekParent(''), null)
  const card = service.peekParent('parent-a')
  assert.equal(service.answer('c9', { questionId: card.questionId, choiceId: 'A' }).ok, true)
  assert.equal((await promise).status, 'answered')
  assert.equal(service.peekParent('parent-a'), null)
}
// Skip is a completed empty answer for a decision; pause is only valid for a
// checkpoint and never lets a checkpoint be skipped.
{
  const service = createQuestionService()
  const decision = service.ask({ childId: 'c10', kind: 'decision', question: 'q', options })
  const decisionCard = service.peek('c10')
  assert.equal(decisionCard.kind, 'decision')
  assert.deepEqual(service.pause('c10', decisionCard.questionId), { ok: false, code: 'GUIDE_ASK_PAUSE_NOT_CHECKPOINT' })
  assert.deepEqual(service.skip('c10', decisionCard.questionId), { ok: true, code: null })
  assert.equal((await decision).status, 'skipped')

  const checkpoint = service.ask({ childId: 'c11', kind: 'checkpoint', question: 'q', options })
  const checkpointCard = service.peek('c11')
  assert.equal(checkpointCard.kind, 'checkpoint')
  assert.deepEqual(service.skip('c11', checkpointCard.questionId), { ok: false, code: 'GUIDE_ASK_SKIP_CHECKPOINT' })
  assert.deepEqual(service.pause('c11', checkpointCard.questionId), { ok: true, code: null })
  assert.equal((await checkpoint).status, 'paused')
}
console.log('guide-panel question service: all checks passed')
