import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'
import { foldRuntime, initialRuntime, MODES } from '../runtime.js'
import {
  PERMISSION_LEVELS,
  PERMISSION_MATRIX,
  matrixSummary,
  permissionOfTool,
  renderMatrixSummary,
} from '../permissions.js'

// Every operation named in the user's three design images (permission table),
// plus the read-only guide_repo row for the 13th tool.
const TABLE_OPERATIONS = [
  'read', 'glob', 'grep', 'ls', 'read_image', 'guide_brief', 'guide_next', 'guide_probe', 'guide_control(status)',
  'guide_repo',
  'web_search', 'web_fetch',
  'guide_prepare(prepare/handoff/context)', 'skill 只读查询',
  'guide_openspec(doctor/status/instructions/validate)',
  'guide_check(file)', 'chat-plan-draft', 'ask_user_question', 'guide_update',
  'guide_check(node-test)', 'guide_check(npm-test)', 'write', 'edit', 'apply_patch', 'pwsh', 'bash',
  'guide_verify', 'guide_openspec(init/create/archive)',
  'guide_ask', 'guide_propose', 'guide_mode(discuss↔scope)', 'delegate',
  'setup', 'migrate', 'add', 'plan', 'execute', 'discuss', 'pause', 'resume', 'accept',
  'skill(consent)', 'skill(user)',
]

const EXPECTED_LEVELS = {
  '读取/诊断': 'auto',
  '只读仓库查询': 'auto',
  '网络读取': 'auto',
  '技能/上下文准备': 'auto',
  '文件检查': 'auto',
  '规划草案': 'auto',
  '提问': 'auto',
  '项目状态写入': 'plan',
  '执行测试': 'verify',
  '文件写入': 'plan',
  'shell': 'execute',
  '验收': 'plan',
  'OpenSpec 变更': 'plan',
  '委托内模式': 'auto',
  '模式/授权': 'user',
  '人工确认': 'user',
  '用户技能': 'user',
}

test('matrix covers every operation from the user table with the five levels only', () => {
  const categories = PERMISSION_MATRIX.map(row => row.category)
  assert.deepEqual([...categories].sort(), Object.keys(EXPECTED_LEVELS).sort())
  assert.equal(new Set(categories).size, categories.length, 'categories must be unique')
  assert.deepEqual(Object.fromEntries(PERMISSION_MATRIX.map(row => [row.category, row.level])), EXPECTED_LEVELS)
  assert.deepEqual([...PERMISSION_LEVELS], ['auto', 'plan', 'verify', 'execute', 'user'])
  for (const level of PERMISSION_LEVELS) {
    assert(PERMISSION_MATRIX.some(row => row.level === level), `matrix needs a ${level} row`)
  }
  for (const row of PERMISSION_MATRIX) {
    assert(PERMISSION_LEVELS.includes(row.level), `${row.category}: ${row.level}`)
    assert(Array.isArray(row.operations) && row.operations.length > 0, row.category)
    assert.equal(typeof row.category, 'string')
    assert.equal(typeof row.condition, 'string')
    assert.notEqual(row.condition.trim(), '', `${row.category}: condition`)
    assert.equal(typeof row.note, 'string')
    assert.notEqual(row.note.trim(), '', `${row.category}: note`)
  }
  const operations = new Set(PERMISSION_MATRIX.flatMap(row => row.operations))
  for (const operation of TABLE_OPERATIONS) assert(operations.has(operation), `missing ${operation}`)
  assert(Object.isFrozen(PERMISSION_MATRIX))
  for (const row of PERMISSION_MATRIX) assert(Object.isFrozen(row) && Object.isFrozen(row.operations))
})

test('permissionOfTool returns policy levels for every model-facing tool family', () => {
  const cases = [
    ['read', {}, 'auto'],
    ['list_directory', {}, 'auto'],
    ['guide_brief', { action: 'read' }, 'auto'],
    ['guide_next', {}, 'auto'],
    ['guide_probe', { kind: 'project' }, 'auto'],
    ['guide_control', { action: 'status' }, 'auto'],
    ['guide_control', { action: 'pause' }, 'auto'],
    ['guide_repo', {}, 'auto'],
    ['guide_check', { kind: 'file' }, 'auto'],
    ['guide_check', { kind: 'node-test' }, 'verify'],
    ['guide_check', { kind: 'npm-test' }, 'verify'],
    ['guide_update', { action: 'record_observation' }, 'plan'],
    ['guide_update', { action: 'add_decision' }, 'plan'],
    ['guide_prepare', { action: 'prepare' }, 'auto'],
    ['guide_prepare', { action: 'handoff' }, 'auto'],
    ['guide_prepare', { action: 'context' }, 'auto'],
    ['guide_prepare', { action: 'load', skillName: 'tdd' }, 'auto'],
    ['guide_prepare', { action: 'load', skillName: 'to-spec' }, 'user'],
    ['guide_openspec', { action: 'doctor' }, 'auto'],
    ['guide_openspec', { action: 'status' }, 'auto'],
    ['guide_openspec', { action: 'instructions' }, 'auto'],
    ['guide_openspec', { action: 'validate' }, 'auto'],
    ['guide_openspec', { action: 'init' }, 'plan'],
    ['guide_openspec', { action: 'create' }, 'plan'],
    ['guide_openspec', { action: 'archive' }, 'plan'],
    ['write', { file_path: 'openspec/proposal.md' }, 'plan'],
    ['edit', { file_path: 'app.js' }, 'plan'],
    ['apply_patch', {}, 'user'],
    ['pwsh', {}, 'execute'],
    ['bash', {}, 'execute'],
    ['guide_verify', {}, 'plan'],
    ['ask_user_question', {}, 'auto'],
    ['web_search', {}, 'auto'],
    ['web_fetch', {}, 'auto'],
    ['web', {}, 'auto'],
    ['search', {}, 'auto'],
    ['fetch', {}, 'auto'],
    ['skill', { name: 'tdd' }, 'auto'],
    ['skill', { name: 'to-spec' }, 'user'],
    ['subagent', {}, 'user'],
    ['workflow', {}, 'user'],
    ['unknown_tool', {}, 'user'],
  ]
  for (const [name, args, level] of cases) {
    const result = permissionOfTool(name, args)
    assert.equal(result.level, level, `${name}${JSON.stringify(args)} -> ${result.level}`)
    assert.equal(typeof result.operation, 'string')
    assert.notEqual(result.operation, '')
    assert.equal(typeof result.reason, 'string')
    assert.notEqual(result.reason, '')
    assert.equal(result.mode, undefined, 'policy data must not create a runtime mode')
    assert.equal(result.grant, undefined, 'policy data must not create a grant')
  }
  assert.equal(permissionOfTool('apply_patch').supported, false)
  assert.match(permissionOfTool('apply_patch').reason, /不支持/)
  assert.match(permissionOfTool('guide_openspec', { action: 'archive' }).reason, /验收/)
  assert.match(permissionOfTool('guide_control', { action: 'pause' }).reason, /不能自我恢复/)
  assert.match(permissionOfTool('ask_user_question').reason, /不产生 grant/)
  assert.equal(permissionOfTool('unknown_tool').supported, false)
  assert.equal(permissionOfTool('').level, 'user')
  assert.equal(permissionOfTool('write', null).level, 'plan')
  assert.equal(permissionOfTool('guide_check', {}).level, 'user', 'unknown kind must fail closed')
  assert.match(permissionOfTool('guide_check', { kind: 'node-test' }).reason, /verify 或 execute/)
  assert.equal(permissionOfTool('guide_repo').level, 'auto', 'read-only repo row')
  assert.match(permissionOfTool('guide_repo').reason, /status\/diff\/log\/show/)
  assert.match(permissionOfTool('guide_repo').reason, /不产生授权/)
  assert.equal(permissionOfTool('web_search', {}, { networkRead: 'off' }).level, 'user')
  assert.match(permissionOfTool('web_search', {}, { networkRead: 'off' }).reason, /GUIDE_NETWORK_DISABLED/)
  assert.equal(permissionOfTool('skill', { name: 'grill-me' }).level, 'user')
})

test('matrixSummary is compact and renderable for guide_control(status)', () => {
  const summary = matrixSummary()
  assert.equal(summary.length, PERMISSION_MATRIX.length)
  for (const row of summary) {
    assert.deepEqual(Object.keys(row).sort(), ['category', 'level', 'operations'])
    assert(Array.isArray(row.operations))
    assert(PERMISSION_LEVELS.includes(row.level))
  }
  const compact = JSON.stringify(summary)
  assert(!compact.includes('condition'))
  assert(compact.length < 4000, 'status summary must stay compact')
  const verifyRow = summary.find(row => row.level === 'verify')
  assert(verifyRow && verifyRow.operations.includes('guide_check(node-test)'))
  assert(summary.some(row => row.operations.includes('guide_repo')), 'guide_repo row stays visible as policy data')
  const text = renderMatrixSummary()
  assert.match(text, /权限分层/)
  assert.match(text, /verify/)
  for (const row of summary) assert(text.includes(row.category), row.category)
})

test('guard and runtime match the matrix for representative guide-session calls', async () => {
  const h = diskHarness()
  await h.command('setup 权限矩阵行为')

  // discuss: writes/shell/guide_update are refused; read-only file checks are allowed.
  assert.equal((await h.call('write', { file_path: 'app.js' })).status, 'guarded')
  assert.equal((await h.call('pwsh', { command: 'Write-Output nope' })).status, 'guarded')
  const update = await h.call('guide_update', { action: 'set_project', payload: { goal: '不应写入' } })
  assert.equal(update.ok, false)
  assert.match(update.message, /GUIDE_AUTH_REQUIRED/)
  writeFileSync(join(h.cwd, 'note.md'), 'read-only evidence')
  const file = await h.call('guide_check', { kind: 'file', workItemId: 'W1', path: 'note.md' })
  assert.equal(file.ok, true)
  assert.equal(file.effects.projectWrite, 'not-attempted')
  const testCheck = await h.call('guide_check', { kind: 'node-test', workItemId: 'W1', path: 'x.test.mjs' })
  assert.equal(testCheck.ok, false)
  assert.match(testCheck.message, /GUIDE_AUTH_REQUIRED/)

  // plan: openspec/ is admitted, code and shell are not. A plan grant does not
  // satisfy the verify or execute levels.
  await h.command('plan W1')
  assert.equal((await h.call('write', { file_path: 'openspec/proposal.md' })).status, 'admitted')
  assert.equal((await h.call('write', { file_path: 'app.js' })).status, 'guarded')
  assert.equal((await h.call('pwsh', { command: 'Write-Output later' })).status, 'guarded')
  const planned = await h.project()
  assert.equal(h.deps.runtime.requireMode(h.exec, planned, 'W1', 'plan').mode, 'plan')
  assert.throws(() => h.deps.runtime.requireMode(h.exec, planned, 'W1', 'verify'), /GUIDE_AUTH_REQUIRED/)
  assert.throws(() => h.deps.runtime.requireMode(h.exec, planned, 'W1', 'execute'), /GUIDE_AUTH_REQUIRED/)

  // verify: plan-level writes stay limited to openspec/ and _bmad-output/; code
  // writes and shell are denied with an auth-required message; bound guide_check
  // tests pass the guard; guide_verify stays usable at its plan minimum.
  assert.deepEqual(MODES, ['discuss', 'plan', 'verify', 'execute'])
  await h.deps.runtime.record(h.exec, state => ({ ...state, mode: 'verify', phase: 'ready' }))
  assert.equal(h.state().mode, 'verify')
  const replayed = h.session.events.reduce(foldRuntime, initialRuntime(h.session.header))
  assert.equal(replayed.mode, 'verify', 'runtime checkpoints must accept verify')
  const verifying = await h.project()
  assert.equal(h.deps.runtime.requireMode(h.exec, verifying, 'W1', 'plan').mode, 'verify')
  assert.equal(h.deps.runtime.requireMode(h.exec, verifying, 'W1', 'verify').mode, 'verify')
  assert.throws(() => h.deps.runtime.requireMode(h.exec, verifying, 'W1', 'execute'), /GUIDE_AUTH_REQUIRED/)
  assert.equal((await h.call('write', { file_path: '_bmad-output/plan.md' })).status, 'admitted')
  const verifyCode = await h.call('write', { file_path: 'app.js' })
  assert.equal(verifyCode.status, 'guarded')
  assert.match(verifyCode.message, /GUIDE_AUTH_REQUIRED/)
  assert.match(verifyCode.message, /verify/)
  const verifyShell = await h.call('pwsh', { command: 'Write-Output nope' })
  assert.equal(verifyShell.status, 'guarded')
  assert.match(verifyShell.message, /GUIDE_AUTH_REQUIRED/)
  assert.match(verifyShell.message, /execute/)
  const checkGuard = h.guards.map(guard => guard({ ...h.exec, name: 'guide_check',
    arguments: { kind: 'node-test', workItemId: 'W1', path: 'x.test.mjs' } })).find(reason => reason !== undefined)
  assert.equal(checkGuard, undefined, 'bound guide_check tests must pass the guard under verify')
  const repoGuard = h.guards.map(guard => guard({ ...h.exec, name: 'guide_repo',
    arguments: { action: 'status' } })).find(reason => reason !== undefined)
  assert.equal(repoGuard, undefined, 'pre-registered read-only guide_repo must not be treated as unknown')
  const verifyTool = await h.call('guide_verify', { workItemId: 'W1' })
  assert.doesNotMatch(verifyTool.message ?? '', /GUIDE_AUTH_REQUIRED/)

  // execute: shell is admitted, apply_patch is still unsupported, grant facts stay host-owned.
  await h.command('execute W1')
  assert.equal((await h.call('pwsh', { command: 'Write-Output ok' })).status, 'admitted')
  assert.equal((await h.call('write', { file_path: 'app.js' })).status, 'admitted')
  const patch = await h.call('apply_patch', { file_path: 'openspec/proposal.md' })
  assert.equal(patch.status, 'guarded')
  assert.match(patch.message, /GUIDE_PATCH_UNSUPPORTED/)
  assert.equal(h.state().mode, 'execute')
  assert.equal(h.state().grant.workItemId, 'W1')
  const executed = await h.project()
  for (const level of ['plan', 'verify', 'execute']) {
    assert.equal(h.deps.runtime.requireMode(h.exec, executed, 'W1', level).mode, 'execute', level)
  }

  // A user plan delegation is plan-only; it must never satisfy verify or execute.
  const delegated = diskHarness()
  await delegated.command('setup 委托不升级')
  await delegated.command('delegate plan W1')
  assert.equal((await delegated.call('guide_mode', { to: 'plan' })).status, 'mode')
  const delegatedState = await delegated.project()
  assert.equal(delegated.deps.runtime.requireMode(delegated.exec, delegatedState, 'W1', 'plan').mode, 'plan')
  assert.throws(() => delegated.deps.runtime.requireMode(delegated.exec, delegatedState, 'W1', 'verify'), /GUIDE_AUTH_REQUIRED/)
  assert.throws(() => delegated.deps.runtime.requireMode(delegated.exec, delegatedState, 'W1', 'execute'), /GUIDE_AUTH_REQUIRED/)
  for (const target of ['verify', 'execute']) {
    const upgrade = await delegated.call('guide_mode', { to: target })
    assert.equal(upgrade.status, 'rejected', target)
    assert.match(upgrade.message, /GUIDE_MODE_UPGRADE/)
  }
  assert.equal(delegated.state().mode, 'plan')

  // A verify delegation satisfies plan and verify but never execute; an execute
  // delegation satisfies all three levels. guide_mode still cannot upgrade.
  const verifyDelegated = diskHarness()
  await verifyDelegated.command('setup 验证委托层级')
  await verifyDelegated.command('delegate verify W1')
  const verifyState = await verifyDelegated.project()
  assert.equal(verifyDelegated.deps.runtime.requireMode(verifyDelegated.exec, verifyState, 'W1', 'plan').mode, 'verify')
  assert.equal(verifyDelegated.deps.runtime.requireMode(verifyDelegated.exec, verifyState, 'W1', 'verify').mode, 'verify')
  assert.throws(() => verifyDelegated.deps.runtime.requireMode(verifyDelegated.exec, verifyState, 'W1', 'execute'), /GUIDE_AUTH_REQUIRED/)
  const verifyUpgrade = await verifyDelegated.call('guide_mode', { to: 'execute' })
  assert.equal(verifyUpgrade.status, 'rejected')
  assert.match(verifyUpgrade.message, /GUIDE_MODE_UPGRADE/)
  assert.equal((await verifyDelegated.call('guide_mode', { to: 'discuss' })).status, 'mode')
  assert.equal((await verifyDelegated.call('guide_mode', { to: 'verify' })).status, 'mode')

  const executeDelegated = diskHarness()
  await executeDelegated.command('setup 执行委托层级')
  await executeDelegated.command('delegate execute W1')
  const executeState = await executeDelegated.project()
  for (const level of ['plan', 'verify', 'execute']) {
    assert.equal(executeDelegated.deps.runtime.requireMode(executeDelegated.exec, executeState, 'W1', level).mode, 'execute', level)
  }

  const status = await h.call('guide_control', { action: 'status' })
  assert.equal(status.ok, true)
  assert.equal(status.permissions.length, PERMISSION_MATRIX.length)
  assert.deepEqual(Object.keys(status.permissions[0]).sort(), ['category', 'level', 'operations'])
  const rendered = h.tools.get('guide_control').output.render({}, status)[0].text
  assert.match(rendered, /权限分层/)
})

test('networkRead=off blocks every web alias before the normal read-tool pass-through', async () => {
  const off = diskHarness({ config: { networkRead: 'off' } })
  await off.command('setup 断网项目')
  for (const name of ['web_search', 'web_fetch', 'web', 'search', 'fetch']) {
    const result = await off.call(name, { query: 'secret' })
    assert.equal(result.status, 'guarded', name)
    assert.match(result.message, /GUIDE_NETWORK_DISABLED/, name)
  }
  const on = diskHarness()
  await on.command('setup 联网项目')
  assert.equal((await on.call('web_search', { query: 'public docs' })).status, 'admitted')
  assert.equal((await on.call('web_fetch', { url: 'https://example.com' })).status, 'admitted')
})

test('guide_check(file) refuses obvious secret files and keeps the 2 MiB cap', async () => {
  const h = diskHarness()
  await h.command('setup 敏感文件检查')
  const sensitive = ['.env', '.env.local', 'certs/server.pem', 'private.key', 'id_ed25519.pub',
    'config/credentials.json', 'docs/secret-plan.md', 'vault.kdbx']
  for (const path of sensitive) {
    const target = join(h.cwd, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, 'not-a-real-secret')
    const result = await h.call('guide_check', { kind: 'file', workItemId: 'W1', path })
    assert.equal(result.ok, false, path)
    assert.match(result.message, /GUIDE_SENSITIVE_FILE/, path)
  }
  // Refusal happens before the path is opened: a missing sensitive path is
  // reported as sensitive, not as a missing-file error.
  const missing = await h.call('guide_check', { kind: 'file', workItemId: 'W1', path: 'id_rsa' })
  assert.equal(missing.ok, false)
  assert.match(missing.message, /GUIDE_SENSITIVE_FILE/)

  writeFileSync(join(h.cwd, 'big.txt'), Buffer.alloc(2 * 1024 * 1024 + 1, 0x61))
  const large = await h.call('guide_check', { kind: 'file', workItemId: 'W1', path: 'big.txt' })
  assert.equal(large.ok, false)
  assert.match(large.message, /2 MiB/)
  writeFileSync(join(h.cwd, 'small.txt'), 'safe evidence')
  assert.equal((await h.call('guide_check', { kind: 'file', workItemId: 'W1', path: 'small.txt' })).ok, true)
})

test('no model-facing tool creates or upgrades a grant; pause only revokes and resume stays user-owned', async () => {
  const h = diskHarness()
  await h.command('setup 工具不能改模式')
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)

  await h.call('guide_brief', { action: 'read' })
  await h.call('guide_next', {})
  await h.call('guide_control', { action: 'status' })
  await h.call('guide_prepare', { action: 'handoff', workItemId: 'W1' })
  await h.call('ask_user_question', { question: '继续？', options: [{ label: '继续' }, { label: '暂停' }] })
  const fake = await h.call('guide_update', { action: 'set_authorization', payload: { id: 'W1', granted: true } })
  assert.equal(fake.ok, false)
  assert.match(fake.message, /GUIDE_PAYLOAD_INVALID/)
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)

  // A model can pause, which revokes, but it can neither resume nor recreate the grant.
  await h.command('plan W1')
  assert.equal(h.state().mode, 'plan')
  assert.equal(h.state().grant.workItemId, 'W1')
  assert.equal((await h.call('guide_control', { action: 'pause' })).ok, true)
  assert.equal(h.state().paused, true)
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)
  await h.call('guide_control', { action: 'resume' })
  assert.equal(h.state().paused, true, 'guide_control can pause but cannot resume')
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)

  // The only authority transition is the user command path.
  await h.command('plan W1')
  assert.equal(h.state().mode, 'plan')
  assert.equal(h.state().grant.workItemId, 'W1')
})
