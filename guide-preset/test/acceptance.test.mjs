import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { apply } from '../index.js'

const encoder = new TextEncoder()
const hash = (content) => `sha256:${createHash('sha256').update(content).digest('hex')}`

/**
 * A real-disk ctx.fs stand-in: actual files, actual versions, real sandbox
 * policy argument capture. This is intentionally not the Map fixture used by
 * the unit tests; cold start must survive a real `.guide` directory.
 */
function createRealFs() {
  const policies = []
  return {
    policies,
    async resolve(path, options = {}) {
      const absolute = resolve(options.cwd ?? process.cwd(), path)
      return { targetKey: absolute, displayPath: absolute }
    },
    async stat(target) {
      if (!existsSync(target.targetKey)) return undefined
      const info = statSync(target.targetKey)
      if (!info.isFile()) return { type: info.isDirectory() ? 'directory' : 'other', size: info.size, version: hash(String(info.mtimeMs)) }
      const content = readFileSync(target.targetKey)
      return { type: 'file', size: info.size, version: hash(content) }
    },
    async readText(target) {
      return readFile(target.targetKey, 'utf8')
    },
    async readBytes(target) {
      return readFile(target.targetKey)
    },
    async writeText(target, content, expected, signal, policy) {
      policies.push(policy)
      const exists = existsSync(target.targetKey)
      if (expected?.kind === 'createIfAbsent' && exists) {
        throw Object.assign(new Error('exists'), { code: 'FS_NOT_OBSERVED' })
      }
      if (expected?.kind === 'replaceIfVersion') {
        if (!exists) throw Object.assign(new Error('missing'), { code: 'FS_STALE_VERSION' })
        const current = hash(readFileSync(target.targetKey))
        if (current !== expected.version) throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' })
      }
      mkdirSync(dirname(target.targetKey), { recursive: true })
      writeFileSync(target.targetKey, content)
      return { operation: exists ? 'update' : 'create', version: hash(encoder.encode(content)) }
    },
  }
}

function createHarness() {
  const cwd = mkdtempSync(join(tmpdir(), 'guide-acceptance-'))
  const fs = createRealFs()
  let loadResult = undefined
  let loadError = null
  const tools = new Map()
  const contexts = []
  const skills = [
    { name: 'research', description: 'research', invocation: { modelInvocable: true, userInvocable: true } },
    { name: 'to-spec', description: 'spec', invocation: { modelInvocable: false, userInvocable: true } },
  ]
  const ctx = {
    fs,
    skills: {
      async list() { return skills },
      async get() {
        if (loadError !== null) throw loadError
        return loadResult
      },
    },
    tools: {
      register(tool) { tools.set(tool.name, tool) },
      guard() {},
    },
    systemPrompt: { context(definition) { contexts.push(definition); return () => {} } },
    sandboxPolicy: {
      resolve({ session: active }) {
        return { mode: 'danger-full-access', workspaceRoot: active.header.cwd }
      },
    },
    get(name) { return name === 'sandboxPolicy' ? this.sandboxPolicy : undefined },
    effect(factory) { return factory() },
    logger: { debug() {} },
  }
  apply(ctx, { statePath: '.guide/PROJECT.md' })
  const session = { header: { cwd, id: 'session-acceptance' }, seq: 4 }
  const exec = { agent: { session } }
  return {
    cwd, fs, tools, contexts, session, exec,
    statePath: join(cwd, '.guide', 'PROJECT.md'),
    setLoad(value) { loadResult = value; loadError = null },
    setThrow(error) { loadError = error },
  }
}

async function call(harness, name, args) {
  const tool = harness.tools.get(name)
  assert.ok(tool, `tool ${name} registered`)
  return tool.execute(args ?? {}, harness.exec)
}

function storedState(harness) {
  const text = readFileSync(harness.statePath, 'utf8')
  const start = text.indexOf('<!-- guide-state')
  const end = text.indexOf('-->', start)
  return JSON.parse(text.slice(start + '<!-- guide-state'.length, end).trim())
}

test('cold start: missing brief -> single draft -> no invented scope -> user controls expansion', async () => {
  const harness = createHarness()
  assert.equal(existsSync(harness.statePath), false)

  const missing = await call(harness, 'guide_brief', { action: 'read' })
  assert.equal(missing.status, 'missing')
  assert.equal(existsSync(harness.statePath), false)

  const created = await call(harness, 'guide_brief', {
    action: 'init',
    goal: '我想强化指导模式，但不知道从哪里入手',
  })
  assert.equal(created.status, 'created')
  assert.equal(existsSync(harness.statePath), true)
  assert.equal(harness.fs.policies.at(-1)?.mode, 'danger-full-access')

  const draft = storedState(harness)
  assert.equal(draft.workItems.length, 1)
  assert.equal(draft.workItems[0].id, 'W1')
  assert.match(draft.workItems[0].title, /明确目标/)
  assert.equal(draft.workItems[0].status, 'todo')
  assert.equal(draft.next.workItemId, 'W1')

  const next = await call(harness, 'guide_next', {})
  assert.equal(next.status, 'ready')
  assert.equal(next.next.workItemId, 'W1')
  assert.match(next.next.action, /^开始：/)

  const again = await call(harness, 'guide_brief', { action: 'init' })
  assert.equal(again.status, 'exists')
  assert.equal(storedState(harness).workItems.length, 1, 'init must not invent scope on a second call')

  const added = await call(harness, 'guide_update', {
    action: 'add_work_item',
    userApproved: true,
    payload: {
      title: '第一版范围',
      why: '用户确认后的拆分',
      completionCriteria: '用户确认范围并给出第一步',
    },
  })
  assert.equal(added.ok, true)
  assert.equal(storedState(harness).workItems.length, 2)
})

test('manual skill load failure records requested -> failed, never loaded/executed', async () => {
  const harness = createHarness()
  await call(harness, 'guide_brief', { action: 'init', goal: '验证手动技能失败' })

  const requested = await call(harness, 'guide_update', {
    action: 'record_skill',
    payload: { workItemId: 'W1', skill: 'to-spec', phase: 'requested', note: '用户发送 /to-spec' },
  })
  assert.equal(requested.ok, true)

  harness.setLoad(undefined)
  const failed = await call(harness, 'guide_prepare', {
    workItemId: 'W1',
    skillName: 'to-spec',
    action: 'load',
    fit: 'recommended',
    userStarted: true,
  })
  assert.equal(failed.status, 'failed')
  assert.match(failed.message, /加载失败/)

  let state = storedState(harness)
  let phases = state.skillEvents.map((event) => event.phase)
  assert.deepEqual(phases, ['requested', 'failed'])
  assert.equal(phases.includes('loaded'), false)
  assert.equal(phases.includes('executed'), false)

  harness.setThrow(Object.assign(new Error('loader crashed'), { code: 'SKILL_LOAD_FAILED' }))
  const thrown = await call(harness, 'guide_prepare', {
    workItemId: 'W1',
    skillName: 'to-spec',
    action: 'load',
    fit: 'recommended',
    userStarted: true,
  })
  assert.equal(thrown.status, 'failed')
  assert.match(thrown.message, /SKILL_LOAD_FAILED/)
  state = storedState(harness)
  phases = state.skillEvents.map((event) => event.phase)
  assert.deepEqual(phases, ['requested', 'failed', 'failed'])

  harness.setLoad({ name: 'to-spec', content: '# to-spec instructions', path: '/skills/to-spec/SKILL.md' })
  const loaded = await call(harness, 'guide_prepare', {
    workItemId: 'W1',
    skillName: 'to-spec',
    action: 'load',
    fit: 'recommended',
    userStarted: true,
  })
  assert.equal(loaded.status, 'loaded')
  state = storedState(harness)
  phases = state.skillEvents.map((event) => event.phase)
  assert.deepEqual(phases, ['requested', 'failed', 'failed', 'loaded'])
  assert.equal(phases.includes('executed'), false)
})
