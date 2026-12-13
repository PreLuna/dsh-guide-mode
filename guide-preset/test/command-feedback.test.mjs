import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'
import * as feedbackHost from '../feedback-host.js'
import { composerCommandLine, composerCommandTask, registerComposerCommand, commandErrorText, composerCommandCandidate } from '../commands.js'

test('root feedback entry has no model services and preset retains its own engine entry', () => {
  assert.equal(feedbackHost.inject, undefined)
  const forbidden = new Proxy({}, { get() { throw Error('feedback root accessed an agent service') } })
  feedbackHost.apply(forbidden)
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  assert.equal(manifest.exports['.'], './feedback-host.js')
  assert.equal(manifest.exports['./engine'], './index.js')
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(patch, /- id: guide-command-feedback\s+name: '@local\/dsh-guide-preset'/)
  assert.match(patch, /- id: guide-engine\s+name: '@local\/dsh-guide-preset\/engine'/)
})

test('preset package files include every root runtime module', () => {
  const root = dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const listed = new Set(manifest.files)
  const rootModules = readdirSync(root).filter((name) => name.endsWith('.js')).sort()
  for (const name of rootModules) assert.ok(listed.has(name), `${name} is missing from package.json files`)
  assert.ok(listed.has('skill-access.js'))
})

function client() {
  let plugin, definition, renderer
  const window = { __ModuleLoader__: { load({ factory }) { plugin = factory(name => {
    assert.equal(name, 'react')
    return { createElement: (tag, props, ...children) => ({ tag, props, children }) }
  }) } } }
  new Function('window', readFileSync(new URL('../client.js', import.meta.url), 'utf8'))(window)
  plugin.apply({ uiConversation: { events: { register(value) { definition = value } } },
    slots: { inject(_name, register) { register() }, register(spec, value) {
      if (spec.key === 'guide-command-history') renderer = value
    } } })
  return { definition, renderer }
}

test('guide command history heading replays from durable events without model messages', () => {
  const { definition, renderer } = client()
  const matches = [11, 16].map(seq => {
    const event = { seq, type: 'command/run', data: { name: 'guide-mode', commandId: `c-${seq}`, args: ' plan W5 核对当前项目' } }
    return { event, location: { kind: 'session' }, ...definition.match['command/run'](event) }
  })
  assert.equal(matches[0].id, matches[1].id)
  const context = { key: 'guide-history', id: 'guide-mode', matches, state: definition.start() }
  assert.deepEqual(definition.update(context), context.state)
  const node = definition.buildViewNode(context)
  assert.equal(node.kind, 'guide-command-history')
  assert.equal(node.visibility, 'visible')
  assert(node.anchorSeq < 11)
  assert.equal(definition.match['command/run']({ type: 'command/run', data: { name: 'goal' } }), null)
  assert.match(JSON.stringify(renderer()), /下方显示你发送的指令及处理结果/)
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  assert.equal(manifest.exports['./client'], './client.js')
  assert(manifest.files.includes('client.js'))
  assert(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-chat'))
})

test('composer command recognizer accepts exactly one guide-mode user line', () => {
  const user = text => [{ source: { kind: 'user' }, content: [{ type: 'text', text }] }]
  assert.equal(composerCommandLine(user('/guide-mode discuss')), '/guide-mode discuss')
  assert.equal(composerCommandLine(user('  /guide-mode plan W1 做点事  ')), '/guide-mode plan W1 做点事')
  assert.equal(composerCommandLine(user('/guide-mode')), '/guide-mode')
  assert.equal(composerCommandLine(user('普通问题 /guide-mode discuss')), undefined)
  assert.equal(composerCommandLine(user('/guide-mode discuss\n第二行')), undefined)
  assert.equal(composerCommandLine([{ source: { kind: 'user' }, content: [
    { type: 'text', text: '/guide-mode discuss' }, { type: 'image', path: 'a.png' },
  ] }]), undefined)
  assert.equal(composerCommandLine([...user('/guide-mode discuss'), ...user('另一条消息')]), undefined)
  assert.equal(composerCommandLine([{ source: { kind: 'skill-catalog' }, content: [] }, ...user('/guide-mode discuss')]), '/guide-mode discuss')
  assert.equal(composerCommandTask('/guide-mode plan W1 先展示 diff，确认后再提交'), '先展示 diff，确认后再提交')
  assert.equal(composerCommandTask('/guide-mode execute W1'), undefined)
  assert.equal(composerCommandTask('/guide-mode accept W1 C1'), undefined)
  assert.equal(composerCommandTask('/guide-mode add 新工作包'), undefined)
})

function composerListener({ execute, createUserMessage }) {
  const listeners = []
  const ctx = {
    on(name, listener) { assert.equal(name, 'agent/pre-step'); listeners.push(listener) },
    commands: { async execute(...args) { return execute(...args) } },
    logger: { warn() {} },
  }
  registerComposerCommand(ctx, { createUserMessage })
  return listeners[0]
}

function userMessages(text) {
  return [{ source: { kind: 'user' }, content: [{ type: 'text', text }] }]
}

test('composer plan/execute task enters the same model turn without a next-turn followup', async () => {
  const h = diskHarness()
  await h.command('setup 命令投递')
  const handler = h.commands.get('guide-mode')
  const calls = []
  let commandResult
  const listener = composerListener({
    createUserMessage: message => ({ ...message, role: 'user', id: 'task-1' }),
    async execute(agent, line) {
      calls.push(line)
      commandResult = await handler.handler({
        agent,
        rawInput: line.replace(/^\/guide-mode\s+/u, ''),
        commandId: 'cmd-c1',
        signal: new AbortController().signal,
      })
      return { commandId: 'cmd-c1', result: commandResult }
    },
  })
  const messages = userMessages('/guide-mode plan W1 先展示 diff，确认后再提交')
  const decision = await listener({ agent: h.exec.agent, messages, signal: new AbortController().signal },
    async () => ({ kind: 'enter', messages }))

  assert.deepEqual(calls, ['/guide-mode plan W1 先展示 diff，确认后再提交'])
  assert.equal(commandResult.kind, 'success')
  assert.match(commandResult.text, /任务在同一回合继续/)
  assert.equal(h.followups.length, 0)
  assert.equal(h.state().mode, 'plan')
  assert.equal(h.state().grant.workItemId, 'W1')
  assert.equal(decision.kind, 'enter')
  assert.equal(decision.messages.length, 1)
  assert.equal(decision.messages[0].role, 'user')
  assert.equal(decision.messages[0].content[0].text, '先展示 diff，确认后再提交')
})

test('composer task is not delivered for a failed command, no task, or another command', async () => {
  let created = 0
  const createUserMessage = message => { created += 1; return message }
  const next = async () => ({ kind: 'enter', messages: [] })
  const invoke = async (listener, line) => listener(
    { agent: { session: { header: { cwd: process.cwd(), id: 'x' } } }, messages: userMessages(line), signal: new AbortController().signal }, next)

  const failed = composerListener({
    execute: async () => ({ commandId: 'c-failed', result: { kind: 'error', text: 'bad' } }),
    createUserMessage,
  })
  assert.deepEqual(await invoke(failed, '/guide-mode execute W1 提交'), { kind: 'reject' })

  const noTask = composerListener({
    execute: async () => ({ commandId: 'c-no-task', result: { kind: 'success', text: 'ok' } }),
    createUserMessage,
  })
  assert.deepEqual(await invoke(noTask, '/guide-mode plan W1'), { kind: 'reject' })

  const other = composerListener({
    execute: async () => ({ commandId: 'c-other', result: { kind: 'success', text: 'ok' } }),
    createUserMessage,
  })
  assert.deepEqual(await invoke(other, '/guide-mode add 新工作包'), { kind: 'reject' })
  assert.equal(created, 0)
})

test('a command-shaped draft with an attachment is rejected before the model', async () => {
  let executed = 0
  const listener = composerListener({
    createUserMessage: message => message,
    execute: async () => { executed += 1; return { result: { kind: 'success' } } },
  })
  const messages = [{ source: { kind: 'user' }, content: [
    { type: 'text', text: '/guide-mode discuss' }, { type: 'image', path: 'a.png' },
  ] }]
  assert.equal(composerCommandCandidate(messages), '/guide-mode discuss')
  assert.deepEqual(await listener({ agent: { session: { header: { cwd: process.cwd(), id: 'x' } } }, messages,
    signal: new AbortController().signal }, async () => ({ kind: 'enter', messages })), { kind: 'reject' })
  assert.equal(executed, 0, 'an ineligible command draft must not execute')
})

test('guide persona and guide skill require preview and confirmation before git history writes', () => {
  const persona = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const skill = readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8')
  for (const text of [persona, skill]) {
    assert.match(text, /git (?:add|commit|push)/)
    assert.match(text, /确认/)
    assert.match(text, /git add -A/)
  }
})

test('composer command executes on the agent and rejects the model turn', async () => {
  const calls = []
  const listeners = []
  const ctx = {
    on(name, listener) { assert.equal(name, 'agent/pre-step'); listeners.push(listener) },
    commands: {
      async execute(agent, line, attachments, signal) {
        calls.push({ agent, line, attachments, aborted: signal.aborted })
        return { commandId: 'cmd-1', result: { kind: 'success', text: '已切换' } }
      },
    },
    logger: { warn() {} },
  }
  registerComposerCommand(ctx)
  assert.equal(listeners.length, 1)
  const agent = { id: 'guide-child' }
  const messages = [{ source: { kind: 'user' }, content: [{ type: 'text', text: '/guide-mode discuss' }] }]
  let nextCalls = 0
  const decision = await listeners[0]({ agent, messages, signal: new AbortController().signal }, async () => {
    nextCalls += 1
    return { kind: 'enter', messages }
  })
  assert.equal(nextCalls, 1, 'the native decision runs before the composer takeover')
  assert.deepEqual(decision, { kind: 'reject' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].agent, agent)
  assert.equal(calls[0].line, '/guide-mode discuss')
  assert.deepEqual(calls[0].attachments, [])
  assert.equal(calls[0].aborted, false)

  // Ordinary prose is projected unchanged.
  const ordinary = [{ source: { kind: 'user' }, content: [{ type: 'text', text: '普通问题' }] }]
  const passed = await listeners[0]({ agent, messages: ordinary, signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: ordinary }))
  assert.deepEqual(passed, { kind: 'enter', messages: ordinary })
  assert.equal(calls.length, 1)
})

test('composer command unknown line falls through instead of swallowing text', async () => {
  const listeners = []
  const ctx = {
    on(_name, listener) { listeners.push(listener) },
    commands: { async execute() { return undefined } },
    logger: { warn() {} },
  }
  registerComposerCommand(ctx)
  const messages = [{ source: { kind: 'user' }, content: [{ type: 'text', text: '/guide-mode discuss' }] }]
  const decision = await listeners[0]({ agent: { id: 'g' }, messages, signal: new AbortController().signal },
    async () => ({ kind: 'enter', messages }))
  assert.deepEqual(decision, { kind: 'enter', messages })
})

test('unknown work item reports actual workspace and choices without granting or forwarding', async () => {
  const h = diskHarness()
  await h.command('setup 求和测试项目')
  const project = join(h.cwd, '.guide/PROJECT.md'), bytes = readFileSync(project)
  const result = await h.command('plan W5 说明已完成什么，不要改代码')
  assert.equal(result.kind, 'error')
  assert(result.text.includes(h.cwd))
  assert.match(result.text, /W5 不存在/)
  assert.match(result.text, /W1：/)
  assert.match(result.text, /没有新增授权/)
  assert.deepEqual(readFileSync(project), bytes)
  assert.equal(h.state().grant, null)
  assert.equal(h.followups.length, 0)
})

test('invalid command cannot migrate a legacy project or create a new project', async () => {
  const h = diskHarness()
  assert.match((await h.command('plan W5 核对')).text, /当前目录没有指导项目/)
  assert.equal(existsSync(join(h.cwd, '.guide')), false)
  await h.command('setup 旧格式测试')
  const file = join(h.cwd, '.guide/PROJECT.md')
  const text = readFileSync(file, 'utf8').replace('"schema": 2', '"schema": 1')
  assert.match(text, /"schema": 1/)
  writeFileSync(file, text)
  const before = readdirSync(join(h.cwd, '.guide'))
  assert.equal((await h.command('plan W5 附带任务')).kind, 'error')
  assert.equal(readFileSync(file, 'utf8'), text)
  assert.deepEqual(readdirSync(join(h.cwd, '.guide')), before)
  assert.equal(h.followups.length, 0)
})

test('commandErrorText rewrites only unreadable-brief errors', () => {
  assert.equal(commandErrorText(new Error('plain failure')), 'plain failure')
  assert.equal(commandErrorText('string thrown'), 'string thrown')
  assert.equal(commandErrorText({ message: 'coded failure', code: 'GUIDE_SCOPE' }), 'coded failure')
  assert.equal(commandErrorText(null), 'null')
  const stateError = commandErrorText(Object.assign(new Error('workItems[0].why: must be a non-empty string'), { code: 'GUIDE_STATE_INVALID' }))
  assert.match(stateError, /^项目简报没有通过完整校验（workItems\[0\]\.why: must be a non-empty string）/)
  assert.match(stateError, /没有产生或改变授权/)
  const noDetail = commandErrorText({ code: 'GUIDE_STATE_MISSING_BLOCK', message: '' })
  assert.match(noDetail, /^项目简报里找不到/)
  assert.doesNotMatch(noDetail, /（）/, 'an empty detail must not leave empty parentheses')
})

test('a corrupt brief refuses every branch with the exact problem and a recovery path', async () => {
  const h = diskHarness()
  await h.command('setup 简报校验测试')
  const file = join(h.cwd, '.guide/PROJECT.md')
  const source = readFileSync(file, 'utf8')
  const start = source.indexOf('<!-- guide-state')
  const end = source.indexOf('-->', start)
  const state = JSON.parse(source.slice(start + 16, end))
  const rebuild = (mutate) => {
    const next = structuredClone(state)
    mutate(next)
    return `<!-- guide-state\n${JSON.stringify(next, null, 2)}\n-->\n`
  }
  const cases = [
    { code: 'GUIDE_STATE_INVALID', text: rebuild((next) => { delete next.workItems[0].title }), problem: /没有通过完整校验/ },
    { code: 'GUIDE_STATE_INVALID_JSON', text: '<!-- guide-state\n{\n-->\n', problem: /不是合法 JSON/ },
    { code: 'GUIDE_STATE_MISSING_BLOCK', text: '# 项目简报\n\n没有状态块。\n', problem: /找不到 <!-- guide-state/ },
    { code: 'GUIDE_STATE_UNTERMINATED_BLOCK', text: source.slice(0, end), problem: /没有闭合/ },
  ]
  for (const testCase of cases) {
    writeFileSync(file, testCase.text)
    const result = await h.command('plan W1')
    assert.equal(result.kind, 'error', `${testCase.code}: the command must refuse`)
    assert.match(result.text, testCase.problem, `${testCase.code}: names the actual problem`)
    assert.match(result.text, /没有产生或改变授权/, `${testCase.code}: states that nothing was granted`)
    assert.match(result.text, /git 或备份恢复/, `${testCase.code}: gives a recovery path the guide session can execute`)
    assert.match(result.text, /\/guide-mode setup <目标>/, `${testCase.code}: offers the rebuild path`)
    assert.equal(readFileSync(file, 'utf8'), testCase.text, `${testCase.code}: a refusal must not rewrite the brief`)
    assert.equal(h.state().grant, null, `${testCase.code}: no grant`)
  }
})
