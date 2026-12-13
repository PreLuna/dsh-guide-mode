/**
 * W6-STANDING: `/guide-mode delegate plan|verify|execute <item>` is the only
 * origin of a standing delegation. The model may only toggle discuss↔the
 * original scope; plan/verify follow this session's document-only edits, an
 * execute delegation ends on any brief change.
 *
 *   node guide-preset/test/delegate.test.mjs
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'
import { taskDigest, taskDocDigest, taskScopeDigest } from '../runtime.js'

test('delegate plan|verify|execute records one standing delegation and no grant', async () => {
  for (const scope of ['plan', 'verify', 'execute']) {
    const h = diskHarness()
    await h.command('setup 委托测试')
    const result = await h.command(`delegate ${scope} W1`)
    assert.equal(result.kind, 'success', result.text)
    const delegation = h.state().delegation
    assert.equal(delegation.scope, scope)
    assert.equal(delegation.standing, true)
    assert.equal(delegation.workItemId, 'W1')
    assert.equal(delegation.sessionId, h.session.header.id)
    assert.match(delegation.digest, /^sha256:/)
    assert.match(delegation.scopeDigest, /^sha256:/)
    assert.match(delegation.docDigest, /^sha256:/)
    assert.match(delegation.at, /^\d{4}-\d{2}-\d{2}T/)
    assert.equal(h.state().grant, null, 'a delegation must not fabricate a grant')
    assert.equal(h.state().mode, scope, 'the command enters the delegated scope')
    assert.equal(h.state().paused, false)
    assert.equal(h.state().checkpoint, null)
  }
})

test('delegating the same item and scope again keeps the single slot focused', async () => {
  const h = diskHarness()
  await h.command('setup 重复委托')
  await h.command('delegate plan W1')
  const first = h.state().delegation
  await h.command('delegate plan W1')
  const second = h.state().delegation
  assert.equal(second.scope, 'plan')
  assert.equal(second.workItemId, 'W1')
  assert.equal(second.standing, true)
  assert.equal(second.sessionId, first.sessionId)
  await h.command('delegate verify W1')
  assert.equal(h.state().delegation.scope, 'verify', 'a newer user command replaces the scope, not duplicates it')
  assert.equal(h.state().mode, 'verify')
})

test('the model cannot create a delegation or upgrade its scope', async () => {
  const h = diskHarness()
  await h.command('setup 委托不升级')
  const missing = await h.call('guide_mode', { to: 'plan' })
  assert.equal(missing.status, 'rejected')
  assert.match(missing.message, /GUIDE_DELEGATION_REQUIRED/)
  assert.equal(h.state().delegation, null)

  await h.command('delegate plan W1')
  const verify = await h.call('guide_mode', { to: 'verify' })
  assert.equal(verify.status, 'rejected')
  assert.match(verify.message, /GUIDE_MODE_UPGRADE/)
  const execute = await h.call('guide_mode', { to: 'execute' })
  assert.equal(execute.status, 'rejected')
  assert.match(execute.message, /GUIDE_MODE_UPGRADE/)
  assert.equal(h.state().delegation.scope, 'plan')
  assert.equal(h.state().mode, 'plan')

  const fake = await h.call('guide_update', { action: 'set_authorization', payload: { id: 'W1', granted: true } })
  assert.equal(fake.ok, false)
  assert.match(fake.message, /GUIDE_PAYLOAD_INVALID/)
  assert.equal(h.state().delegation.scope, 'plan')
  assert.equal(h.state().grant, null)
})

test('a plan delegation self-rebases document fields but not title or preconditions', async () => {
  const h = diskHarness()
  await h.command('setup 自回基')
  const baseline = await h.project()
  await h.command('delegate plan W1')
  assert.equal(h.state().delegation.digest, taskDigest(baseline, 'W1'))

  const documented = await h.call('guide_update', {
    action: 'revise_work_item', payload: { id: 'W1', why: '补充文档理由', completionCriteria: '文档标准', outcome: '文档结果' },
  })
  assert.equal(documented.ok, true, JSON.stringify(documented))
  const afterDocument = await h.project()
  assert.equal(taskScopeDigest(afterDocument, 'W1'), h.state().delegation.scopeDigest, 'scope digest excludes document fields')
  assert.notEqual(taskDocDigest(afterDocument, 'W1'), h.state().delegation.docDigest, 'document digest follows document fields')
  const write = await h.call('write', { file_path: 'openspec/plan.md', content: 'plan' })
  assert.equal(write.status, 'admitted', JSON.stringify(write))
  assert.equal((await h.call('guide_mode', { to: 'discuss' })).status, 'mode')
  assert.equal((await h.call('guide_mode', { to: 'plan' })).status, 'mode')

  const retitled = await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', title: '改过的标题' } })
  assert.equal(retitled.ok, true, JSON.stringify(retitled))
  const afterTitle = await h.call('write', { file_path: 'openspec/after-title.md', content: 'x' })
  assert.equal(afterTitle.status, 'guarded', JSON.stringify(afterTitle))
  assert.match(afterTitle.message, /GUIDE_AUTH_REQUIRED/)
  const modeAfterTitle = await h.call('guide_mode', { to: 'discuss' })
  assert.equal(modeAfterTitle.status, 'rejected')
  assert.match(modeAfterTitle.message, /GUIDE_DELEGATION_EXPIRED/)

  const preconditions = diskHarness()
  await preconditions.command('setup 前置自回基')
  await preconditions.command('delegate plan W1')
  const edited = await preconditions.call('guide_update', {
    action: 'revise_work_item', payload: { id: 'W1', preconditions: [{ text: '核实外部条件', status: 'unmet' }] },
  })
  assert.equal(edited.ok, true, JSON.stringify(edited))
  const blockedWrite = await preconditions.call('write', { file_path: 'openspec/blocked.md', content: 'x' })
  assert.equal(blockedWrite.status, 'guarded')
  assert.match(blockedWrite.message, /GUIDE_AUTH_REQUIRED/)

  const relevance = diskHarness()
  await relevance.command('setup 关联范围变化')
  await relevance.command('delegate plan W1')
  const relevanceEdit = await relevance.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', goalRelevance: 'future' } })
  assert.equal(relevanceEdit.ok, true, JSON.stringify(relevanceEdit))
  const afterRelevance = await relevance.call('write', { file_path: 'openspec/relevance.md', content: 'x' })
  assert.equal(afterRelevance.status, 'guarded')
  assert.match(afterRelevance.message, /GUIDE_AUTH_REQUIRED/)

  const projectChange = diskHarness()
  await projectChange.command('setup 项目变化')
  await projectChange.command('delegate plan W1')
  const project = await projectChange.call('guide_update', { action: 'set_project', payload: { goal: '新的项目目标' } })
  assert.equal(project.ok, true, JSON.stringify(project))
  const afterProject = await projectChange.call('write', { file_path: 'openspec/project.md', content: 'x' })
  assert.equal(afterProject.status, 'guarded')
  assert.match(afterProject.message, /GUIDE_AUTH_REQUIRED/)
})

test('a verify delegation self-rebases docs and keeps code/shell closed', async () => {
  const h = diskHarness()
  await h.command('setup 验证委托')
  await h.command('delegate plan W1')
  const bound = await h.call('guide_update', {
    action: 'revise_work_item',
    payload: { id: 'W1', acceptanceCriteria: [{ id: 'C1', text: '审查文档', method: 'review', required: false }] },
  })
  assert.equal(bound.ok, true, JSON.stringify(bound))
  await h.command('delegate verify W1')
  assert.equal(h.state().mode, 'verify')
  assert.equal(h.state().delegation.scope, 'verify')

  const documented = await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', why: '验证文档自回基' } })
  assert.equal(documented.ok, true, JSON.stringify(documented), 'verify self-rebases document fields')
  assert.equal((await h.call('write', { file_path: 'openspec/verify.md', content: 'x' })).status, 'admitted')

  const upgrade = await h.call('guide_mode', { to: 'execute' })
  assert.equal(upgrade.status, 'rejected')
  assert.match(upgrade.message, /GUIDE_MODE_UPGRADE/)
  const downgrade = await h.call('guide_mode', { to: 'plan' })
  assert.equal(downgrade.status, 'rejected')
  assert.match(downgrade.message, /GUIDE_MODE_UPGRADE/)
  assert.equal(h.state().mode, 'verify')

  const code = await h.call('write', { file_path: 'app.js', content: 'export const x = 1\n' })
  assert.equal(code.status, 'guarded')
  assert.match(code.message, /GUIDE_AUTH_REQUIRED/)
  const shell = await h.call('pwsh', { command: 'echo nope' })
  assert.equal(shell.status, 'guarded')
  assert.match(shell.message, /GUIDE_AUTH_REQUIRED/)
})

test('an execute delegation never self-rebases; any brief change ends it', async () => {
  const h = diskHarness()
  await h.command('setup 执行不回基')
  await h.command('delegate execute W1')
  assert.equal(h.state().mode, 'execute')
  assert.equal(h.state().delegation.scope, 'execute')

  // A document-changing project write is allowed while the digest is current,
  // but it ends the execute delegation immediately afterwards.
  const documented = await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', why: '执行中改文档' } })
  assert.equal(documented.ok, true, JSON.stringify(documented))
  const write = await h.call('write', { file_path: 'app.js', content: 'x' })
  assert.equal(write.status, 'guarded')
  assert.match(write.message, /GUIDE_AUTH_REQUIRED/)
  const shell = await h.call('pwsh', { command: 'echo nope' })
  assert.equal(shell.status, 'guarded')
  assert.match(shell.message, /GUIDE_AUTH_REQUIRED/)
})

test("another session's document write rejects plan/verify self-rebase", async () => {
  const a = diskHarness({ sessionId: 'standing-a' })
  await a.command('setup 跨会话自回基')
  await a.command('delegate plan W1')
  const b = diskHarness({ cwd: a.cwd, sessionId: 'standing-b' })
  await b.command('plan W1')
  const edit = await b.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', why: '别的会话写的文档' } })
  assert.equal(edit.ok, true, JSON.stringify(edit))

  const write = await a.call('write', { file_path: 'openspec/cross.md', content: 'x' })
  assert.equal(write.status, 'guarded', JSON.stringify(write))
  assert.match(write.message, /GUIDE_AUTH_REQUIRED/)
  const mode = await a.call('guide_mode', { to: 'discuss' })
  assert.equal(mode.status, 'rejected')
  assert.match(mode.message, /GUIDE_DELEGATION_EXPIRED/)
})

test('a legacy plan delegation without standing keeps working on a full digest match', async () => {
  const h = diskHarness()
  await h.command('setup 旧委托兼容')
  const baseline = await h.project()
  await h.deps.runtime.record(h.exec, state => ({
    ...state,
    mode: 'plan',
    phase: 'ready',
    delegation: { scope: 'plan', workItemId: 'W1', digest: taskDigest(baseline, 'W1'), at: new Date().toISOString() },
  }))
  assert.equal(h.state().delegation.standing, undefined)
  assert.equal((await h.call('write', { file_path: 'openspec/legacy.md', content: 'x' })).status, 'admitted')
  assert.equal((await h.call('guide_mode', { to: 'discuss' })).status, 'mode')
  assert.equal((await h.call('guide_mode', { to: 'plan' })).status, 'mode')

  const documented = await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', why: '旧委托不自动回基' } })
  assert.equal(documented.ok, true, JSON.stringify(documented))
  const expired = await h.call('write', { file_path: 'openspec/legacy-after.md', content: 'x' })
  assert.equal(expired.status, 'guarded')
  assert.match(expired.message, /GUIDE_AUTH_REQUIRED/)
})

test('delegate rejects malformed usage and ineligible items without changing state', async () => {
  const h = diskHarness()
  await h.command('setup 委托拒绝')
  const badScope = await h.command('delegate try W1')
  assert.equal(badScope.kind, 'error')
  assert.match(badScope.text, /用法/)
  const missingId = await h.command('delegate verify')
  assert.equal(missingId.kind, 'error')
  assert.match(missingId.text, /用法/)
  const missingItem = await h.command('delegate plan W9')
  assert.equal(missingItem.kind, 'error')
  assert.match(missingItem.text, /不存在/)
  assert.equal(h.state().delegation, null)
  assert.equal(h.state().grant, null)

  await h.command('plan W1')
  await h.call('guide_update', { action: 'set_status', payload: { id: 'W1', status: 'deferred', note: '用户暂缓' } })
  const deferred = await h.command('delegate execute W1')
  assert.equal(deferred.kind, 'error')
  assert.match(deferred.text, /暂缓或已验证/)

  const outOfScope = diskHarness()
  await outOfScope.command('setup 范围外委托')
  await outOfScope.command('plan W1')
  await outOfScope.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', goalRelevance: 'future' } })
  const scope = await outOfScope.command('delegate plan W1')
  assert.equal(scope.kind, 'error')
  assert.match(scope.text, /目标范围/)

  const verified = diskHarness()
  await verified.command('setup 已验证委托')
  await verified.deps.store.update(verified.exec, { action: 'add_evidence', payload: { id: 'W1', evidence: {
    kind: 'confirmation', ref: 'user:test-verified', at: new Date().toISOString() } } })
  await verified.deps.store.update(verified.exec, { action: 'verify', payload: { id: 'W1', result: 'passed', evidenceRefs: ['user:test-verified'] } })
  assert.equal((await verified.project()).workItems[0].status, 'verified')
  const done = await verified.command('delegate verify W1')
  assert.equal(done.kind, 'error')
  assert.match(done.text, /暂缓或已验证/)
})
