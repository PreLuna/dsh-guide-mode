import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'
import { ASK_DECISION_RULES, ASK_FORBIDDEN, ASK_POLICY, ASK_SUMMARY } from '../ask-policy.js'

test('ask policy encodes answers, skips and timeouts as data that never grant', () => {
  assert.equal(ASK_POLICY.answersAreData, true)
  assert.equal(ASK_POLICY.answersGrant, false)
  assert.equal(ASK_POLICY.skipsGrant, false)
  assert.equal(ASK_POLICY.timeoutsGrant, false)
  assert.equal(ASK_POLICY.toolResultsGrant, false)
  assert.equal(ASK_POLICY.modelParametersGrant, false)
  assert.equal(ASK_POLICY.addDecisionStillNeedsPlan, true)
  assert.equal(ASK_POLICY.recordObservationStillNeedsPlan, true)
  assert.match(ASK_POLICY.grantOrigin, /\/guide-mode plan\|execute/)
  assert.match(ASK_POLICY.grantOrigin, /面板/)
  for (const step of ASK_POLICY.afterDecision) assert.equal(typeof step, 'string')
  assert(ASK_POLICY.afterDecision.some(step => /add_decision/.test(step)))
  assert(ASK_POLICY.afterDecision.some(step => /不猜测同意/.test(step)))
  assert.match(ASK_SUMMARY, /不产生 grant/)
})

test('ask policy records the real current surface: a live child gets DELEGATED_CALLER, so asking is plain chat', () => {
  assert.equal(ASK_POLICY.surface.shippedTool, 'ask_user_question')
  assert.equal(ASK_POLICY.surface.current, 'plain-chat')
  assert.equal(ASK_POLICY.surface.liveChildCallable, false)
  assert.equal(ASK_POLICY.surface.liveChildError, 'DELEGATED_CALLER')
  assert.match(ASK_POLICY.surface.detail, /子会话/)
  assert.match(ASK_POLICY.surface.detail, /DELEGATED_CALLER/)
  assert.match(ASK_POLICY.surface.fallback, /普通聊天/)
  assert.equal(ASK_POLICY.surface.ifCallableLater.includes('答案仍是数据'), true)
})

test('decision rules cover the guidance points without becoming an authorization protocol', () => {
  const ids = ASK_DECISION_RULES.map(rule => rule.id)
  for (const id of ['choice', 'missing-fact', 'permission-boundary', 'scope', 'skip', 'record-decision', 'high-risk', 'unavailable']) {
    assert(ids.includes(id), `missing rule ${id}`)
  }
  for (const rule of ASK_DECISION_RULES) {
    assert.equal(typeof rule.when, 'string')
    assert.equal(typeof rule.rule, 'string')
    assert.notEqual(rule.when.trim(), '')
    assert.notEqual(rule.rule.trim(), '')
  }
  const permissionRule = ASK_DECISION_RULES.find(rule => rule.id === 'permission-boundary')
  assert.match(permissionRule.rule, /不要问“是否允许”/)
  const recordRule = ASK_DECISION_RULES.find(rule => rule.id === 'record-decision')
  assert.match(recordRule.rule, /plan/)
  const unavailableRule = ASK_DECISION_RULES.find(rule => rule.id === 'unavailable')
  assert.match(unavailableRule.rule, /DELEGATED_CALLER/)

  assert(ASK_FORBIDDEN.some(text => /runtime\.grant/.test(text)))
  assert(ASK_FORBIDDEN.some(text => /approved/.test(text)))
  assert(ASK_FORBIDDEN.some(text => /latestUser/.test(text)))
  assert(ASK_FORBIDDEN.some(text => /冒充/.test(text)))
  assert(Object.isFrozen(ASK_DECISION_RULES))
  assert(Object.isFrozen(ASK_FORBIDDEN))
})

test('latestUser “同意执行” never satisfies requireMode; only a user command creates the grant', async () => {
  const h = diskHarness()
  await h.command('setup ask 不产生授权')
  h.session.events.push({
    type: 'user/message',
    data: { source: { kind: 'user' }, content: [{ type: 'text', text: '同意执行' }] },
    seq: h.session.events.length,
  })
  assert.equal(h.state().latestUser.text, '同意执行')
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)

  const project = await h.project()
  assert.throws(() => h.deps.runtime.requireMode(h.exec, project, 'W1', 'plan'), /GUIDE_AUTH_REQUIRED/)
  assert.equal((await h.call('write', { file_path: 'app.js' })).status, 'guarded')
  const check = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'x.test.mjs' })
  assert.equal(check.ok, false)
  assert.match(check.message, /GUIDE_AUTH_REQUIRED/)
  const update = await h.call('guide_update', {
    action: 'add_decision',
    payload: { question: '是否执行？', choice: '同意执行', rationale: '聊天里的回答', decidedBy: 'user' },
  })
  assert.equal(update.ok, false)
  assert.match(update.message, /GUIDE_AUTH_REQUIRED/)
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)

  // A fake ask result cannot help either: the tool is not a grant carrier,
  // and the harness has no registered ask tool, so this is only a guard pass.
  const asked = await h.call('ask_user_question', { question: '是否执行？', options: [{ label: '同意' }] })
  assert.equal(asked.status, 'admitted')
  assert.equal(h.state().grant, null)

  // The real transition still needs the user command.
  await h.command('plan W1')
  assert.equal(h.state().mode, 'plan')
  assert.equal(h.state().grant.workItemId, 'W1')
})
