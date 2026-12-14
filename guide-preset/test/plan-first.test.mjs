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
    reasons: ['缺少完成标准', '缺少验收条目'],
  })
  assert.deepEqual(planFirstOf({ workItems: [READY] }, { kind: 'start', workItemId: 'W1' }), null)
})

test('simple deliverables need no change reference but optional checks alone are insufficient', () => {
  const item = { ...READY, title: '写一页读书说明', status: 'doing', changeRefs: [] }
  const next = { kind: 'continue', workItemId: 'W1' }
  assert.equal(planFirstOf({ workItems: [item] }, next), null)
  item.acceptanceCriteria = [{ ...READY.acceptanceCriteria[0], required: false }]
  assert.deepEqual(planFirstOf({ workItems: [item] }, next).reasons, ['缺少验收条目'])
  item.acceptanceCriteria = [{ id: 'C1', method: 'user', text: '保存后还能找到记录' }]
  assert.equal(planFirstOf({ workItems: [item] }, next), null)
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
  for (const text of [persona, skill]) {
    assert.match(text, /没有 OpenSpec 引用也能推进/)
    assert.match(text, /先讨论.{0,36}保留委托/)
    assert.match(text, /暂停并说明/)
  }
})
