import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { selectNext } from '../engine/index.js'
import { guidanceFor } from '../tools/guide-next.js'
import { diskHarness } from './runtime-harness.mjs'

test('both instruction sources explain the same coaching, review and delegated scope contracts', () => {
  for (const file of ['../skill/SKILL.md', '../cordis.patch.yml']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8')
    for (const phrase of ['guidance', '带我学习', '一起做', '简洁汇报', 'projectReview', '专业审查', 'actions', '禁止内嵌凭据', '须重新确认']) {
      assert.ok(text.includes(phrase), `${file} missing ${phrase}`)
    }
  }
})

const manual = { id: 'C1', method: 'user', text: '重新打开能找到心得' }
const automated = { id: 'C2', method: 'test', text: '检索通过', check: { kind: 'npm-test', script: 'test:search' } }
function recommend(item, unknowns = []) {
  const state = { workItems: [{ id: 'W1', title: '写一页读书说明', status: 'todo', completionCriteria: '能找到记录', acceptanceCriteria: [manual], ...item }], unknowns }
  return guidanceFor(state, selectNext(state).next)
}

test('route selection prefers existing changes, then test bindings or development work, otherwise a small example', () => {
  const light = recommend({ acceptanceCriteria: [manual, { ...automated, required: false }] })
  assert.equal(light.route, 'light')
  assert.match(light.verification, /重新打开能找到心得/)
  assert.equal(light.question, null)
  assert.equal(recommend({ title: '重构存储接口' }).route, 'development')
  const development = recommend({ acceptanceCriteria: [automated, manual] })
  assert.equal(development.route, 'development')
  assert.match(development.verification, /测试.*2 条/)
  const spec = recommend({ changeRefs: ['record-search'], acceptanceCriteria: [automated] })
  assert.equal(spec.route, 'spec')
  assert.match(spec.reason, /record-search/)
})

test('a missing standard or an open decision asks one focused question before implementation', () => {
  assert.match(recommend({ completionCriteria: '' }).question, /独立完成/)
  assert.match(recommend({ acceptanceCriteria: [] }).question, /实际操作/)
  const question = '是否要跨设备查看？'
  const unresolved = recommend({}, [{ id: 'U1', question, affects: '存储位置', status: 'open' }])
  assert.equal(unresolved.question, question)
  assert.match(unresolved.reason, /存储位置/)
})

test('verified, blocked, deferred and unmet work do not create new recommendations', () => {
  for (const status of ['verified', 'blocked', 'deferred']) assert.equal(recommend({ status }), null)
  assert.equal(recommend({ preconditions: [{ text: '等待回信', status: 'pending' }] }), null)
  assert.match(recommend({ status: 'done' }).action, /核对现有回执/)
})

test('guide_next exposes the advice in the read-only tool and renderer without overriding avoid or granting authority', async () => {
  const h = diskHarness()
  await h.command('setup 为朋友准备一份说明')
  const before = await h.project()
  const result = await h.call('guide_next')
  assert.equal(result.guidance.route, 'light')
  assert.equal(result.planFirst, null)
  assert.equal(result.persisted, false)
  const text = h.tools.get('guide_next').output.render({}, result)[0].text
  for (const key of ['reason', 'action', 'alternative', 'verification']) assert(text.includes(result.guidance[key]))
  const avoided = await h.call('guide_next', { avoid: ['W1'] })
  assert.equal(avoided.status, 'avoided')
  assert.equal(avoided.guidance, undefined)
  assert.deepEqual(await h.project(), before)
  assert.equal(h.state().grant, null)
  assert.equal(h.state().delegation, null)
})
