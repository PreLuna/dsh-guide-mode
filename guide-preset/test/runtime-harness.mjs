import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { mountGuide } from '../index.js'
import { digest, initialRuntime, taskDigest } from '../runtime.js'

/** Data-contract tests can isolate the host runtime, while enforcement tests use the real fold. */
export function mockRuntime() {
  const state = { ...initialRuntime({ id: 'test' }), mode: 'plan', grant: { workItemId: 'W1' } }
  return { state, stateFor: () => state, available: () => true, requireMode() { return state },
    async record(_exec, change) { Object.assign(state, change(structuredClone(state))); return state } }
}

export function memoryProjections() {
  const defs = new Map()
  return { register(def) { defs.set(def.key, def) }, stateOf(session, key) {
    const def = defs.get(key)
    return session.events.reduce(def.apply, def.init(session.header, session.inheritedEventCount ?? 0))
  } }
}

export function diskHarness({ shell, cwd: providedCwd, sessionId = 'runtime-test', readSession, skills, questions, config = {} } = {}) {
  const cwd = providedCwd ?? mkdtempSync(join(tmpdir(), 'guide-runtime-'))
  const events = []
  const session = { header: { cwd, id: sessionId, createdAt: Date.now() }, events, inheritedEventCount: 0 }
  const tools = new Map(), commands = new Map(), guards = [], contexts = [], hooks = new Map(), followups = []
  const fs = {
    async resolve(name, { cwd: base } = {}) { const file = resolve(base ?? cwd, name); return { targetKey: file, displayPath: file } },
    async stat(target) { if (!existsSync(target.targetKey)) return undefined; return { type: 'file', version: digest(readFileSync(target.targetKey)) } },
    async readText(target) { return readFileSync(target.targetKey, 'utf8') },
    async readBytes(target) { return readFileSync(target.targetKey) },
    async writeText(target, content, expected) {
      const present = existsSync(target.targetKey)
      if (expected.kind === 'createIfAbsent' && present || expected.kind === 'replaceIfVersion' && (!present || digest(readFileSync(target.targetKey)) !== expected.version)) throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' })
      mkdirSync(dirname(target.targetKey), { recursive: true }); writeFileSync(target.targetKey, content)
    },
  }
  const ctx = { fs, sessionProjections: memoryProjections(),
    tools: { register(tool) { tools.set(tool.name, tool) }, guard(guard) { guards.push(guard) } },
    commands: { register(command) { commands.set(command.name, command) },
      async execute(agent, line, attachments, signal) {
        const command = commands.get('guide-mode')
        if (command === undefined) return undefined
        const result = await command.handler({ agent, signal, commandId: `test-${events.length}`,
          rawInput: line.replace(/^\/guide-mode(?:\s+|$)/u, '') })
        return { commandId: `test-${events.length}`, result }
      } },
    skills: skills ?? { async list() { return [] } },
    systemPrompt: { context(value) { contexts.push(value); return () => {} } },
    shell, shellEnv: { collect() { return {} } }, get(name) { return name === 'guidePanelQuestions' ? questions : undefined },
    effect(fn) { return fn() }, on(name, hook) { hooks.set(name, hook) }, logger: { debug() {} },
  }
  const deps = mountGuide(ctx, config, { readSession, createUserMessage: message => ({ ...message, role: 'user' }),
    appendRecord(active, type, data) { active.events.push({ type, data, ignorable: true, seq: active.events.length }) } })
  const exec = { agent: { session, followup(message) { followups.push({ message, mode: deps.runtime.stateFor(session).mode }) } }, signal: new AbortController().signal }
  async function call(name, args = {}) {
    const execution = { ...exec, name, arguments: args }
    const before = hooks.get('tools/pre-execute')
    if (before) await before(execution, () => ({ kind: 'allow' }))
    const denied = guards.map(guard => guard(execution)).find(reason => reason !== undefined)
    if (denied) return { ok: false, status: 'guarded', message: denied }
    if (!tools.has(name)) return { ok: true, status: 'admitted' }
    return tools.get(name).execute(args, execution)
  }
  const command = rawInput => commands.get('guide-mode').handler({ ...exec, commandId: `human-${events.length}`, rawInput })
  return { cwd, ctx, session, tools, commands, guards, contexts, exec, deps, call, command, followups, hooks,
    state: () => deps.runtime.stateFor(session),
    project: async () => (await deps.store.read(exec)).state }
}

export function acceptReceipt(harness, state, id = 'W1') {
  const receipt = { id: 'test-user-confirmation', kind: 'confirmation', workItemId: id,
    taskDigest: taskDigest(state, id), ok: true, snapshot: digest([]), ref: '用户确认', at: new Date().toISOString() }
  harness.runtime.state.receipts.push(receipt)
  return receipt.id
}
