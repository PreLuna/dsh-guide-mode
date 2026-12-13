/**
 * W5-PLAN: plan-first is a read-only policy signal, not a grant.
 *
 *   node guide-preset/test/plan-first.test.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { planFirstOf } from '../tools/guide-next.js'

const READY = {
  id: 'W1',
  status: 'todo',
  completionCriteria: '有完成标准',
  acceptanceCriteria: [{ id: 'C1', text: 'x', method: 'review', required: true }],
  changeRefs: ['add-plan-policy'],
}

test('start/continue items without a standard require planning first', () => {
  assert.deepEqual(planFirstOf({ workItems: [{ id: 'W1', status: 'todo' }] }, { kind: 'start', workItemId: 'W1' }), {
    required: true,
    workItemId: 'W1',
    reasons: ['缺少完成标准', '缺少验收条目', '没有 OpenSpec 变更引用'],
  })
  assert.deepEqual(planFirstOf({ workItems: [READY] }, { kind: 'start', workItemId: 'W1' }), null)
})

test('only start/continue candidates ask for planning', () => {
  assert.equal(planFirstOf({ workItems: [{ id: 'W1', status: 'done' }] }, { kind: 'verify', workItemId: 'W1' }), null)
  assert.equal(planFirstOf({ workItems: [{ id: 'W1', status: 'todo' }] }, { kind: 'unknown', workItemId: 'W1' }), null)
  assert.equal(planFirstOf({ workItems: [] }, null), null)
})

test('plan-first is written into the persona and the guide skill', () => {
  const persona = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const skill = readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8')
  for (const text of [persona, skill]) {
    assert.match(text, /先(确认标准|规划)/)
    assert.match(text, /plan/)
    assert.match(text, /acceptanceCriteria|验收条目/)
  }
  assert.match(persona, /execute 内发现计划缺失/)
})
