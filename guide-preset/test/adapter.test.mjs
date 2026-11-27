import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { apply } from '../index.js'

function createFs() {
  const files = new Map()
  const policies = []
  return {
    files,
    policies,
    async resolve(path, options = {}) {
      const key = resolve(options.cwd ?? process.cwd(), path)
      return { targetKey: key, displayPath: key }
    },
    async stat(target) {
      const file = files.get(target.targetKey)
      if (!file) return undefined
      return { version: String(file.version), type: 'file', size: Buffer.byteLength(file.content) }
    },
    async readText(target) {
      const file = files.get(target.targetKey)
      if (!file) throw Object.assign(new Error('missing'), { code: 'FS_NOT_FOUND' })
      return file.content
    },
    async readBytes(target) {
      const file = files.get(target.targetKey)
      if (!file) throw Object.assign(new Error('missing'), { code: 'FS_NOT_FOUND' })
      return Buffer.from(file.content)
    },
    async writeText(target, content, expected, signal, policy) {
      policies.push(policy)
      const file = files.get(target.targetKey)
      if (expected?.kind === 'createIfAbsent' && file) {
        throw Object.assign(new Error('exists'), { code: 'FS_NOT_OBSERVED' })
      }
      if (expected?.kind === 'replaceIfVersion' && (!file || String(file.version) !== expected.version)) {
        throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' })
      }
      const next = { content, version: (file?.version ?? 0) + 1 }
      files.set(target.targetKey, next)
      return { operation: file ? 'update' : 'create', version: String(next.version) }
    },
  }
}

function createHarness(options = {}) {
  const fs = createFs()
  const tools = new Map()
  const contexts = []
  const skills = options.skills ?? [
    { name: 'research', description: 'research', invocation: { modelInvocable: true, userInvocable: true } },
    { name: 'grill-me', description: 'grill', invocation: { modelInvocable: false, userInvocable: true } },
    { name: 'to-spec', description: 'spec', invocation: { modelInvocable: false, userInvocable: true } },
  ]
  const ctx = {
    fs,
    skills: {
      async list() { return skills },
      async get(name) {
        if (name === 'research') return { name, content: '# research body', path: '/skills/research/SKILL.md' }
        if (name === 'grill-me') return { name, content: '# grill body' }
        return undefined
      },
    },
    tools: {
      register(tool) { tools.set(tool.name, tool) },
      guard() {},
    },
    systemPrompt: {
      context(definition) { contexts.push(definition); return () => {} },
    },
    sandboxPolicy: {
      resolve({ session: active }) {
        return { mode: 'danger-full-access', workspaceRoot: active.header.cwd }
      },
    },
    get(name) {
      return name === 'sandboxPolicy' ? this.sandboxPolicy : undefined
    },
    effect(factory) { return factory() },
    logger: { debug() {} },
  }
  apply(ctx, options.config ?? {})
  const cwd = mkdtempSync(join(tmpdir(), 'guide-adapter-'))
  const session = { header: { cwd, id: 'session-guide', createdAt: Date.parse('2026-11-25T10:00:00Z') }, seq: 10 }
  const exec = { agent: { session } }
  return { fs, tools, contexts, ctx, cwd, session, exec }
}

async function call(harness, name, args) {
  const tool = harness.tools.get(name)
  assert.ok(tool, `tool ${name} registered`)
  return tool.execute(args ?? {}, harness.exec)
}

function storedState(harness) {
  const text = [...harness.fs.files.entries()].find(([key]) => key.endsWith('PROJECT.md'))?.[1]?.content ?? ''
  const start = text.indexOf('<!-- guide-state')
  const end = text.indexOf('-->', start)
  return JSON.parse(text.slice(start + '<!-- guide-state'.length, end).trim())
}

test('adapter registers four tools and a state block', () => {
  const harness = createHarness()
  assert.deepEqual([...harness.tools.keys()].sort(), ['guide_brief', 'guide_next', 'guide_prepare', 'guide_update'])
  assert.equal(harness.contexts[0].name, 'guide:state')
})

test('init creates a draft, read returns it, and next selects a now-actionable item', async () => {
  const harness = createHarness()
  const created = await call(harness, 'guide_brief', { action: 'init', goal: '强化指导模式' })
  assert.equal(created.status, 'created')
  assert.equal(created.version, 1)
  assert.equal(harness.fs.policies.at(-1)?.mode, 'danger-full-access')
  assert.match(created.humanBrief, /强化指导模式/)

  const read = await call(harness, 'guide_brief', { action: 'read' })
  assert.equal(read.status, 'read')
  assert.equal(read.version, 1)

  const next = await call(harness, 'guide_next', {})
  assert.equal(next.status, 'ready')
  assert.equal(next.next.workItemId, 'W1')
  const stateText = harness.contexts[0].text({ agent: { session: harness.session } })
  assert.match(stateText, /建议下一步/)
})

test('refresh re-checks evidence without claiming the parent session was read', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  const before = storedState(harness)
  assert.deepEqual(before.basis.observedThrough.sources, ['guide_brief init'])
  // Make any "at = now" write visibly different from the value written at init.
  await new Promise((resolve) => setTimeout(resolve, 10))

  const refreshed = await call(harness, 'guide_brief', { action: 'refresh' })
  assert.equal(refreshed.status, 'refreshed')
  const after = storedState(harness)
  assert.equal(after.version, before.version + 1)
  assert.ok(after.basis.evidenceCheckedAt, 'refresh records that evidence was checked')
  assert.deepEqual(after.basis.observedThrough, before.basis.observedThrough, 'refresh must not advance observedThrough (D16)')
})

test('verifying the next item refreshes next and currentFocus', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  await call(harness, 'guide_update', {
    action: 'add_work_item',
    userApproved: true,
    payload: { title: '第二项', why: '本地可做' },
  })
  await call(harness, 'guide_update', {
    action: 'add_evidence',
    payload: { id: 'W1', evidence: { kind: 'confirmation', ref: '用户确认目标' } },
  })
  await call(harness, 'guide_update', {
    action: 'set_status',
    payload: { id: 'W1', status: 'done' },
  })
  const verified = await call(harness, 'guide_update', {
    action: 'verify',
    payload: { id: 'W1', result: 'passed', method: 'user confirmation', evidenceRefs: ['用户确认目标'] },
  })
  assert.equal(verified.ok, true)
  const state = storedState(harness)
  assert.equal(state.workItems[0].status, 'verified')
  assert.equal(state.next.workItemId, 'W2')
  assert.equal(state.currentFocus, 'W2')
})

test('resolving the selected unknown refreshes next and currentFocus', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  await call(harness, 'guide_update', {
    action: 'add_unknown',
    payload: { question: '读不读父会话后续轮次', affects: '刷新方式', relevance: 'current' },
  })
  const next = await call(harness, 'guide_next', {})
  assert.equal(next.next.kind, 'unknown')
  assert.equal(next.next.unknownId, 'U1')

  const resolved = await call(harness, 'guide_update', {
    action: 'resolve_unknown',
    payload: { id: 'U1', resolution: '不读，开新线程' },
  })
  assert.equal(resolved.ok, true)
  const state = storedState(harness)
  assert.notEqual(state.next.kind, 'unknown')
  assert.equal(state.next.workItemId, 'W1')
  assert.equal(state.currentFocus, 'W1')
})

test('blocked work waits while local work remains eligible', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  await call(harness, 'guide_update', {
    action: 'add_work_item',
    userApproved: true,
    payload: { title: '第二项', why: '本地可做' },
  })
  await call(harness, 'guide_update', {
    action: 'set_status',
    payload: { id: 'W1', status: 'blocked', note: '等账号' },
  })
  const next = await call(harness, 'guide_next', {})
  assert.equal(next.status, 'ready')
  assert.equal(next.next.workItemId, 'W2')
  assert.ok(next.waiting.some((entry) => entry.id === 'W1'))
})

test('prepare checks availability, task scope, and skill consent separately', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  await call(harness, 'guide_update', {
    action: 'set_authorization',
    payload: { id: 'W1', granted: true, scope: 'read', grantedBy: 'user' },
  })

  const readOnly = await call(harness, 'guide_prepare', {
    workItemId: 'W1',
    skillName: 'research',
    action: 'load',
    fit: 'recommended',
    sideEffect: true,
  })
  assert.equal(readOnly.status, 'loaded')
  assert.equal(readOnly.skill.requiresTaskAuthorization, true)

  const consent = await call(harness, 'guide_prepare', {
    workItemId: 'W1',
    skillName: 'grill-me',
    action: 'load',
    fit: 'recommended',
  })
  assert.equal(consent.status, 'consent-required')

  const consented = await call(harness, 'guide_prepare', {
    workItemId: 'W1',
    skillName: 'grill-me',
    action: 'load',
    fit: 'recommended',
    skillConsent: 'once',
  })
  assert.equal(consented.status, 'loaded')

  const manual = await call(harness, 'guide_prepare', {
    workItemId: 'W1',
    skillName: 'to-spec',
    action: 'load',
    fit: 'recommended',
  })
  assert.equal(manual.status, 'user-start-required')

  const missing = await call(harness, 'guide_prepare', {
    workItemId: 'W1',
    skillName: 'writing-plans',
    action: 'load',
  })
  assert.equal(missing.status, 'unavailable')
})

test('guide_prepare without a skill returns lossless JSON', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  const result = await call(harness, 'guide_prepare', { workItemId: 'W1', action: 'prepare' })
  assert.equal(result.status, 'skill-required')
  assert.doesNotThrow(() => JSON.stringify(result))
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result)
})

test('guide_update exposes action-specific payload fields and rejects aliases', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  const schema = harness.tools.get('guide_update').parameters.properties.payload
  assert.ok(Array.isArray(schema.oneOf) && schema.oneOf.length >= 8)

  const rejected = await call(harness, 'guide_update', {
    action: 'add_work_item',
    userApproved: true,
    payload: { title: '验收', why: '真实证据', doneCriteria: '旧字段名不应被接受' },
  })
  assert.equal(rejected.ok, false)
  assert.match(rejected.message, /GUIDE_PAYLOAD_INVALID/)
  assert.match(rejected.message, /doneCriteria/)

  const added = await call(harness, 'guide_update', {
    action: 'add_work_item',
    userApproved: true,
    payload: { title: '验收', why: '真实证据', completionCriteria: '在真实环境走通', outcome: '确认不是纸面完成' },
  })
  assert.equal(added.ok, true)
  const stored = [...harness.fs.files.entries()].find(([key]) => key.endsWith('PROJECT.md'))?.[1]?.content ?? ''
  assert.match(stored, /在真实环境走通/)
  assert.match(stored, /确认不是纸面完成/)
})

test('add_unknown preserves relevance and explicit at', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  const at = '2026-11-26T05:00:00.000Z'
  const result = await call(harness, 'guide_update', {
    action: 'add_unknown',
    payload: { question: '以后要不要做插件市场', affects: '长期方向', relevance: 'future', at },
  })
  assert.equal(result.ok, true)
  const state = storedState(harness)
  assert.equal(state.unknowns[0].relevance, 'future')
  assert.equal(state.unknowns[0].at, at)
})

test('guide_update rejects a non-contract decision author', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  const rejected = await call(harness, 'guide_update', {
    action: 'add_decision',
    payload: { question: '继续吗', choice: '不继续', rationale: '归档', decidedBy: 'guide' },
  })
  assert.equal(rejected.ok, false)
  assert.match(rejected.message, /decidedBy/)
})

test('guide_update rejects a stale expectedVersion and records requested/failed events', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  const rejected = await call(harness, 'guide_update', {
    action: 'set_focus',
    expectedVersion: 99,
    payload: { id: 'W1' },
  })
  assert.equal(rejected.ok, false)
  assert.match(rejected.message, /version/)

  const requested = await call(harness, 'guide_update', {
    action: 'record_skill',
    payload: { workItemId: 'W1', skill: 'grill-me', phase: 'requested' },
  })
  assert.equal(requested.ok, true)
  const state = await call(harness, 'guide_brief', { action: 'read' })
  assert.equal(state.status, 'read')
  const stored = [...harness.fs.files.entries()].find(([key]) => key.endsWith('PROJECT.md'))?.[1]?.content ?? ''
  assert.match(stored, /requested/)
})

test('missing project file is reported without inventing state', async () => {
  const harness = createHarness()
  const read = await call(harness, 'guide_brief', { action: 'read' })
  assert.equal(read.status, 'missing')
  const next = await call(harness, 'guide_next', {})
  assert.equal(next.status, 'missing')
})

test('a sandbox denial is surfaced verbatim instead of looking like no next step', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  harness.fs.writeText = async () => {
    throw Object.assign(new Error('cannot write .guide/PROJECT.md'), { code: 'FS_SANDBOX_DENIED' })
  }
  const next = await call(harness, 'guide_next', {})
  assert.equal(next.status, 'error')
  assert.match(next.message, /FS_SANDBOX_DENIED/)
  const rendered = harness.tools.get('guide_next').output.render({}, next).map((part) => part.text).join('\n')
  assert.match(rendered, /FS_SANDBOX_DENIED/)
})

test('guide_next clears the old next and reports completion when only verified work remains', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  await call(harness, 'guide_update', {
    action: 'add_evidence',
    payload: { id: 'W1', evidence: { kind: 'command', ref: 'npm test' } },
  })
  await call(harness, 'guide_update', {
    action: 'verify',
    payload: { id: 'W1', result: 'passed', method: 'command', evidenceRefs: ['npm test'] },
  })
  const state = storedState(harness)
  assert.equal(state.workItems[0].status, 'verified')
  assert.equal(state.next, null)

  const next = await call(harness, 'guide_next', {})
  assert.equal(next.status, 'concluded')
  assert.equal(next.conclude, true)
  const after = storedState(harness)
  assert.equal(after.next, null)
  assert.doesNotMatch(after.next === null ? JSON.stringify(after.next) : '', /继续/)
  const brief = await call(harness, 'guide_brief', { action: 'read' })
  assert.match(brief.humanBrief, /暂无下一步/)
  const rendered = harness.tools.get('guide_next').output.render({}, next).map((part) => part.text).join('\n')
  assert.match(rendered, /完成结论/)
  assert.doesNotMatch(rendered, /不要把它当作完成/)
})

test('record_observation updates sources and only claims evidence when asked', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init' })
  const observed = await call(harness, 'guide_update', {
    action: 'record_observation',
    payload: { sources: ['session parent turn 2', 'docs/a.md'], evidenceChecked: true },
  })
  assert.equal(observed.ok, true)
  const state = storedState(harness)
  assert.deepEqual(state.basis.observedThrough.sources, ['session parent turn 2', 'docs/a.md'])
  assert.equal(state.basis.observedThrough.sessionId, 'session-guide')
  assert.ok(state.basis.evidenceCheckedAt)
  assert.equal(state.basis.coverage, 'current')
  const read = await call(harness, 'guide_brief', { action: 'read' })
  assert.equal(read.freshness.coverage, 'current', 'read must use the same current-session judgment as record_observation')
})

test('missing session createdAt is reported as unknown, never borrowed from the brief', async () => {
  const harness = createHarness()
  harness.session.header.createdAt = undefined
  await call(harness, 'guide_brief', { action: 'init' })
  const read = await call(harness, 'guide_brief', { action: 'read' })
  assert.equal(read.freshness.coverage, 'unknown')
  assert.match(read.freshness.warnings.join('\n'), /缺少当前会话创建时间/)
})
