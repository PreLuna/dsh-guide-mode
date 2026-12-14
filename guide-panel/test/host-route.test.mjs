/**
 * Host-half smoke test: the guidance route, its subagent provider, and the
 * parent-notification shield.
 *
 * Runs the real `apply()` against a fake cordis context (webServer / agents /
 * subagents / connection) and drives the registered HTTP route through a real
 * node:http server, so the body reader, the fence, the error mapping and the
 * `startActivation` contract are all exercised without booting DSH.
 *
 *   node guide-panel/test/host-route.test.mjs
 */
import http from 'node:http'
import assert from 'node:assert'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAdmission } from '../../guide-admission/core.js'
import { apply as applyShield } from '../../guide-shield/core.js'
import {
  apply,
  GuideForkProvider,
  GUIDE_PRESET,
  GUIDE_PROVIDER,
  hostCompatibility,
  resolveLimits,
  splitStartInput,
} from '../index.js'

// ── the provider: seed = the parent's balanced completed-turn prefix ──────
const provider = new GuideForkProvider()
assert.equal(provider.name, GUIDE_PROVIDER)
assert.equal(provider.capabilities.agentPreset, true, 'an independent preset needs this capability')
assert.equal(provider.inheritsParentContext, false, 'the service refuses a preset when this is true')
assert.equal(typeof provider.prepareContinuable, 'function')

const eventLog = [
  { type: 'turn/start', seq: 0 },
  { type: 'assistant/message', seq: 1 },
  { type: 'turn/end', seq: 2 },
  { type: 'turn/start', seq: 3 },
  { type: 'tool/call', seq: 4 },
]
const seeded = await provider.prepareContinuable({ parent: { session: { snapshotEvents: () => eventLog } } })
assert.equal(seeded.seed.length, 3, 'the open turn after the last turn/end is excluded')
assert.equal(seeded.seed[2].type, 'turn/end')

const noTurns = await provider.prepareContinuable({
  parent: { session: { snapshotEvents: () => [{ type: 'turn/start', seq: 0 }] } },
})
assert.equal(noTurns.seed, undefined, 'no completed turn means a fresh child')
assert.equal((await provider.prepareContinuable({ parent: {} })).seed, undefined)

// ── project brief fixtures ───────────────────────────────────────────────
// One temp workspace per project-route case; the route resolves the cwd from
// the live parent agent (or a stored session), then reads exactly
// `<cwd>/.guide/PROJECT.md`.
const workspace = mkdtempSync(join(tmpdir(), 'guide-panel-route-'))
const emptyWorkspace = mkdtempSync(join(tmpdir(), 'guide-panel-empty-'))
const invalidWorkspace = mkdtempSync(join(tmpdir(), 'guide-panel-invalid-'))
const largeWorkspace = mkdtempSync(join(tmpdir(), 'guide-panel-large-'))
const projectState = {
  schema: 2,
  version: 1,
  project: { name: '面板测试项目', goal: '验证只读项目摘要' },
  currentFocus: 'W1',
  workItems: [
    {
      id: 'W1', title: '授权入口', status: 'todo', goalRelevance: 'current', preconditions: [],
      verification: { status: 'none' }, completionCriteria: '从面板发送现有命令',
      evidence: [{ kind: 'file', ref: 'secret-evidence-marker.txt', at: '2026-12-08T00:00:00.000Z' }],
    },
    { id: 'W2', title: '后续阶段', status: 'todo', goalRelevance: 'future', preconditions: [{ text: 'W1 完成', status: 'met' }], verification: { status: 'none' } },
    { id: 'W3', title: '阻塞项', status: 'blocked', goalRelevance: 'current', preconditions: [], verification: { status: 'none' } },
    { id: 'W4', title: '前置未满足', status: 'todo', goalRelevance: 'current', preconditions: [{ text: '环境就绪', status: 'unmet' }], verification: { status: 'none' } },
    { id: 'W5', title: '暂缓项', status: 'deferred', goalRelevance: 'current', preconditions: [], verification: { status: 'none' } },
  ],
}
const projectDocument = state => `# 项目简报\n\n<!-- guide-state\n${JSON.stringify(state, null, 2)}\n-->\n`
mkdirSync(join(workspace, '.guide'), { recursive: true })
writeFileSync(join(workspace, '.guide', 'PROJECT.md'), projectDocument(projectState))
mkdirSync(join(invalidWorkspace, '.guide'), { recursive: true })
writeFileSync(join(invalidWorkspace, '.guide', 'PROJECT.md'), '# 项目简报\n\n<!-- guide-state\n{ this is not json\n-->\n')
mkdirSync(join(largeWorkspace, '.guide'), { recursive: true })
writeFileSync(join(largeWorkspace, '.guide', 'PROJECT.md'), `# 项目简报\n\n${'x'.repeat(2 * 1024 * 1024 + 1)}\n`)
const probeWorkspaces = {
  'session-empty': emptyWorkspace,
  'session-invalid': invalidWorkspace,
  'session-large': largeWorkspace,
}

// ── the route ─────────────────────────────────────────────────────────────
const calls = []
const forwarded = []
const prompts = []
const commandExecutions = []
let registeredProvider
const commandAgent = {
  id: 'command-child',
  session: {
    header: { origin: 'subagent', parentSession: 'session-a' },
    inheritedEventCount: 0,
    snapshotEvents: () => [{ type: 'subagent/descriptor', data: { mode: 'continuable', provider: 'guide-fork' } }],
  },
}
const parent = {
  id: 'session-a',
  session: { header: { id: 'session-a', origin: 'user', cwd: workspace } },
  followup: (input) => { forwarded.push(['followup', input]) },
  steer: (input) => { forwarded.push(['steer', input]) },
  inject: (input) => { forwarded.push(['inject', input]) },
}
// Cold (settled) guide children are readable through sessions.get(); their
// events also classify them as guides for the command route's identity check.
const descriptorEvent = (provider = 'guide-fork') => ({ type: 'subagent/descriptor', seq: 0, data: { mode: 'continuable', provider } })
function coldSession(id, parentId, provider = 'guide-fork', tail = []) {
  const events = [descriptorEvent(provider), ...tail]
  return {
    events,
    session: {
      header: { id, origin: 'subagent', parentSession: parentId },
      inheritedEventCount: 0,
      get seq() { return events.length },
      snapshotEvents: () => events,
    },
  }
}
const coldGuide = coldSession('cold-child', 'session-a', 'guide-fork', [
  { type: 'command/done', seq: 1, data: { commandId: 'old-cmd', kind: 'success', text: '旧命令结果' } },
])
const coldSlow = coldSession('cold-slow', 'session-a')
const coldWorker = coldSession('cold-worker', 'session-a', 'spawn')
const storedSessions = new Map([
  ['session-stored', { header: { id: 'session-stored', origin: 'user', cwd: workspace } }],
  ['cold-child', coldGuide.session],
  ['cold-slow', coldSlow.session],
  ['cold-worker', coldWorker.session],
])
const services = {
  webServer: { register: (route) => { services.route = route; return () => {} } },
  connection: { requestRejection: (req) => (req.headers['x-bad'] === '1' ? 403 : undefined) },
  agents: {
    get: (id) => {
      if (id === 'session-a') return parent
      if (id === 'command-child') return commandAgent
      if (probeWorkspaces[id] !== undefined) {
        return { id, session: { header: { id, origin: 'user', cwd: probeWorkspaces[id] } } }
      }
      return members.get(id)?.agent
    },
    list: () => [parent, commandAgent, ...[...members.values()].map((member) => member.agent)],
  },
  subagents: {
    registerProvider: (value) => {
      registeredProvider = value
      return () => {}
    },
    config: { maxActiveSubagents: { get: () => nativeCapacity } },
    rootOf: () => ({ id: 'root-session' }),
    listDescendants: async () => [...members.values()].map((member) => member.entry),
    namesOf: (agent) => ({ self: agent.id, parent: 'root-session' }),
    resolveName: async (_caller, name) => name,
    prompt: async (request) => {
      prompts.push(request)
      // A cold guide child cold-resumes through the documented prompt path;
      // its pre-step then logs a command/done event with a NEW commandId.
      if (request.childSessionId === 'cold-child') {
        coldGuide.events.push({
          type: 'command/done',
          seq: coldGuide.events.length,
          data: { commandId: 'cold-cmd-1', kind: 'success', text: '已按冷恢复执行' },
        })
      }
      return { messageId: 'message-remainder' }
    },
    startActivation: async (spec) => {
      calls.push(spec)
      // A command start's first prompt is claimed by the preset pre-step; the
      // fake child reports its completed command lifecycle so the panel can
      // deliver the trailing question without waiting for the real timeout.
      if (String(spec.prompt?.[0]?.text ?? '').startsWith('/guide-mode')) {
        members.set('session-child-1', {
          entry: { id: 'session-child-1', path: 'session-child-1', mode: 'continuable' },
          agent: {
            id: 'session-child-1',
            session: {
              header: { origin: 'subagent', parentSession: 'session-a' },
              inheritedEventCount: 0,
              snapshotEvents: () => [{ type: 'command/done', seq: 1, data: spec.prompt[0].text.includes('draft bad')
                ? { kind: 'error', text: 'invalid draft' } : { kind: 'success', text: 'ok' } }],
            },
          },
        })
      }
      return { childId: 'session-child-1', messageId: 'message-1', result: Promise.resolve({}) }
    },
  },
  commands: {
    async execute(agent, line, attachments, signal) {
      commandExecutions.push({ agent, line, attachments, aborted: signal.aborted })
      if (line === '/nope') return undefined
      return { commandId: 'cmd-1', result: { kind: 'success', text: '已切换为讨论' } }
    },
  },
  skills: {
    async list({ scope }) {
      assert.equal(scope, commandAgent)
      return [
        { name: 'guide', description: '项目陪同者', invocation: { userInvocable: true, modelInvocable: true } },
        { name: 'hidden', description: '仅模型', invocation: { userInvocable: false, modelInvocable: true } },
      ]
    },
  },
}
const ctx = {
  get: (name) => services[name],
  provide: (name, value) => { services[name] = value },
  inject: (_names, callback) => callback(ctx),
  effect: (fn) => { fn() },
  on: () => () => {},
  logger: { info() {}, warn() {} },
}

let nativeCapacity = 8
const members = new Map()
class SubagentError extends Error { constructor(message, code) { super(message); this.code = code } }
function memberSession(provider) {
  return {
    header: { origin: 'subagent' }, inheritedEventCount: 0,
    snapshotEvents: () => [{ type: 'subagent/descriptor', data: { mode: 'continuable', provider } }],
  }
}
function capacityService(capacity = 8, reserve = 2, maxGuides = 4, used = 0, guides = 0) {
  services.guideAdmission?.dispose()
  nativeCapacity = capacity
  members.clear()
  for (let i = 0; i < used; i++) {
    members.set(`w-${i}`, { entry: { id: `w-${i}`, path: `w-${i}`, mode: 'continuable' }, agent: { id: `w-${i}`, session: memberSession('spawn') } })
  }
  for (let i = 0; i < guides; i++) {
    members.set(`g-${i}`, { entry: { id: `g-${i}`, path: `g-${i}`, mode: 'continuable' }, agent: { id: `g-${i}`, session: memberSession('guide-fork') } })
  }
  services.guideAdmission = createAdmission({ agents: services.agents, foldDescriptor: events => events[0]?.data,
    SubagentError, reserve, maxGuides })
  services.guideAdmission.bind(services.subagents)
}
services.sessions = { get: (id) => storedSessions.get(id) }
services.sessionQuery = { async observeSession() { return undefined } }
services.workspaceRegistry = { async archiveSession() {} }
services.sessionTitle = { rename() {} }
capacityService()
applyShield(ctx, {}, events => events.find(event => event.type === 'subagent/descriptor')?.data)
await apply(ctx, {}, {supported:true})
assert.ok(services.route, 'the route must be registered')
assert.equal(registeredProvider?.name, GUIDE_PROVIDER, 'apply must register the guidance provider')

// Minimal host probe: this fixture has agents/subagents but no tools,
// sessions or sessionQuery. It is a report only; nothing is registered.
const shape = hostCompatibility(ctx)
assert.deepEqual(shape, {
  tools: false,
  sessions: true,
  agents: true,
  sessionQuery: true,
  subagents: true,
})
const completeShape = hostCompatibility({
  get: (name) => ({
    tools: {},
    sessions: { get() {} },
    agents: { get() {} },
    sessionQuery: { observeSession() {} },
    subagents: { startActivation() {} },
  })[name],
})
assert.deepEqual(completeShape, {
  tools: true,
  sessions: true,
  agents: true,
  sessionQuery: true,
  subagents: true,
})

const server = http.createServer((req, res) => services.route.handler(req, res))
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const url = `http://127.0.0.1:${port}/guide/api/start`

const post = async (body, headers = {}, path = 'start') => {
  const response = await fetch(`http://127.0.0.1:${port}/guide/api/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() }
}

// The panel's health probe: proves this host half is the live one.
const ping = await post({}, {}, 'ping')
assert.equal(ping.status, 200)
assert.equal(ping.body.value.service, 'guide-panel')
assert.equal(calls.length, 0, 'a ping must not create a child')

// O8 is enabled from startup; no parent has been shielded yet, but "off"
// means explicitly disabled, not "not used yet".
const initialState = await post({}, {}, 'state')
assert.equal(initialState.status, 200)
assert.equal(initialState.body.value.settlementShield.mode, 'active')
assert.equal(initialState.body.value.settlementShield.inject, true)

// The happy path: one child with BOTH the guidance preset and the parent seed.
const ok = await post({ sessionId: 'session-a', question: '我现在该用什么技能？' })
assert.equal(ok.status, 200, JSON.stringify(ok.body))
assert.equal(ok.body.value.childId, 'session-child-1')
assert.equal(ok.body.value.parentSessionId, 'session-a')
assert.match(ok.body.value.label, /^指导: /)
assert.equal(calls.length, 1)
assert.equal(calls[0].provider, GUIDE_PROVIDER)
assert.equal(calls[0].delivery, 'caller')
assert.equal(calls[0].parent, parent)
assert.equal(calls[0].agentPreset, GUIDE_PRESET, 'the child must be composed with the guidance preset')
assert.match(calls[0].prompt[0].text, /之前的对话仅供参考/u)
assert.match(calls[0].prompt[0].text, /我现在该用什么技能？/)


// The settlement notice of that child never reaches the parent...
parent.followup({
  content: [{ type: 'text', text: 'Background subagent session-child-1 finished and will do no further work unless you send it more.' }],
})
parent.steer({
  content: [{ type: 'text', text: 'Background subagent session-child-1 was stopped before it finished.' }],
})
// The closing/teardown path uses `inject`, not followup/steer.
parent.inject({
  source: { kind: 'subagent-settled', form: 'notice', summary: 'x', senderSessionId: 'session-child-1' },
  content: [{ type: 'text', text: 'Background subagent session-child-1 finished.' }],
})
assert.equal(forwarded.length, 0, 'guidance settlements must be swallowed on all three paths')

// ...while every other waking delivery still goes through.
const ordinary = { content: [{ type: 'text', text: '继续' }] }
parent.followup(ordinary)
assert.deepEqual(forwarded, [['followup', ordinary]])

// Another child's settlement is not ours to swallow.
forwarded.length = 0
parent.followup({ content: [{ type: 'text', text: 'Background subagent other-child finished.' }] })
assert.equal(forwarded.length, 1)

// A sibling's settlement whose CLOSING text merely quotes our prefix is not
// ours: only the first (summary) block may identify the child.
parent.followup({
  content: [
    { type: 'text', text: 'Background subagent other-child finished.' },
    { type: 'text', text: 'Its closing message:' },
    { type: 'text', text: 'Background subagent session-child-1 finished and will do no further work unless you send it more.' },
  ],
})
assert.equal(forwarded.length, 2, 'closing text must not classify a sibling settlement')

// A user prompt that quotes a settlement prefix is still a user prompt.
parent.followup({
  source: { kind: 'user' },
  content: [{ type: 'text', text: 'Background subagent session-child-1 finished.' }],
})
assert.equal(forwarded.length, 3, 'a user message must never be swallowed')

// Source-first: a guidance settlement is dropped even when its summary text
// does not match the legacy prefix.
parent.followup({
  source: { kind: 'subagent-settled', form: 'notice', summary: 'x', senderSessionId: 'session-child-1' },
  content: [{ type: 'text', text: 'Custom summary' }],
})
assert.equal(forwarded.length, 3, 'the source id identifies the guidance child')

// The `inject` path forwards everything that is not a guidance settlement.
forwarded.length = 0
const ordinaryInject = { content: [{ type: 'text', text: '继续' }] }
parent.inject(ordinaryInject)
assert.deepEqual(forwarded, [['inject', ordinaryInject]], 'ordinary inject must be forwarded')

// A blank question is a client bug, not a child.
const blank = await post({ sessionId: 'session-a', question: '   ' })
assert.equal(blank.status, 400)
assert.match(blank.body.error.message, /缺少问题/)

// A start-field command creates a new guide and is passed as the child's
// first prompt; the preset pre-step executes it, and the remaining question
// is delivered afterwards. The panel does not hand the line to the model as
// the inherited-history question.
assert.deepEqual(splitStartInput('/guide-mode discuss'), { commandLine: '/guide-mode discuss', remainder: '' })
assert.deepEqual(splitStartInput('/guide-mode discuss 请解释当前状态'), {
  commandLine: '/guide-mode discuss',
  remainder: '请解释当前状态',
})
assert.deepEqual(splitStartInput('/guide-mode discuss 请解释\n第二行'), {
  commandLine: '/guide-mode discuss',
  remainder: '请解释\n第二行',
})
assert.deepEqual(splitStartInput('/guide-mode plan W1 做点事\n补充说明'), {
  commandLine: '/guide-mode plan W1 做点事',
  remainder: '补充说明',
})
assert.equal(splitStartInput('普通问题'), undefined)

const commandOnlyStart = await post({ sessionId: 'session-a', question: '/guide-mode discuss' })
assert.equal(commandOnlyStart.status, 200, JSON.stringify(commandOnlyStart.body))
assert.equal(calls.at(-1).prompt[0].text, '/guide-mode discuss')
assert.equal(commandOnlyStart.body.value.commandExecuted, true)
assert.equal(prompts.length, 0, 'a command-only start has no trailing question')

const commandQuestionStart = await post({ sessionId: 'session-a', question: '/guide-mode discuss 请解释当前状态\n第二行' })
assert.equal(commandQuestionStart.status, 200, JSON.stringify(commandQuestionStart.body))
assert.equal(calls.at(-1).prompt[0].text, '/guide-mode discuss')
assert.equal(commandQuestionStart.body.value.commandExecuted, true)
assert.equal(prompts.length, 1)
assert.match(prompts[0].content[0].text, /之前的对话仅供参考/u)
assert.match(prompts[0].content[0].text, /请解释当前状态/)
assert.match(prompts[0].content[0].text, /第二行/)

const planStart = await post({ sessionId: 'session-a', question: '/guide-mode plan W1 做点事' })
assert.equal(planStart.status, 200, JSON.stringify(planStart.body))
assert.equal(calls.at(-1).prompt[0].text, '/guide-mode plan W1 做点事')
assert.equal(prompts.length, 1, 'plan task text stays inside the command line')

// A failed draft must not launch a follow-up. Preferences never enter slash commands.
const beforeDraft = prompts.length
const rejectedDraft = await post({ sessionId: 'session-a', question: '/guide-mode draft bad\nplease continue', explanation: 'learn' })
assert.equal(rejectedDraft.status, 200, JSON.stringify(rejectedDraft.body))
assert.equal(rejectedDraft.body.value.remainderError, 'invalid draft')
assert.equal(prompts.length, beforeDraft)
const goodDraft = await post({ sessionId: 'session-a', question: '/guide-mode draft {}\nplease explain', explanation: 'learn' })
assert.equal(goodDraft.body.value.commandKind, 'success')
assert.equal(calls.at(-1).prompt[0].text, '/guide-mode draft {}')
assert.equal(prompts.length, beforeDraft + 1)
assert.match(prompts.at(-1).content[0].text, /请分步解释/)
assert.equal((await post({ sessionId: 'session-a', question: '/guide-mode draft ' + 'x'.repeat(4096) })).status, 400)

// Client slash source route: a live guide child executes the line on itself.
commandExecutions.length = 0
const ranCommand = await post({ sessionId: 'session-a', childId: 'command-child', line: '/guide-mode discuss' }, {}, 'command')
assert.equal(ranCommand.status, 200, JSON.stringify(ranCommand.body))
assert.equal(ranCommand.body.value.childId, 'command-child')
assert.equal(ranCommand.body.value.kind, 'success')
assert.equal('coldResumed' in ranCommand.body.value, false, 'the live-agent response keeps its old shape')
assert.equal(commandExecutions.length, 1)
assert.equal(commandExecutions[0].agent, commandAgent)
assert.equal(commandExecutions[0].line, '/guide-mode discuss')
assert.deepEqual(commandExecutions[0].attachments, [])
assert.equal(commandExecutions[0].aborted, false)
assert.equal((await post({ sessionId: 'session-a', childId: 'command-child', line: '/nope' }, {}, 'command')).status, 400)
assert.equal((await post({ sessionId: 'session-a', childId: 'command-child', line: '/model fast' }, {}, 'command')).status, 400)
assert.equal((await post({ sessionId: 'session-a', childId: 'session-a', line: '/guide-mode discuss' }, {}, 'command')).status, 409)
assert.equal((await post({ sessionId: 'session-other', childId: 'command-child', line: '/guide-mode discuss' }, {}, 'command')).status, 409)
assert.equal((await post({ sessionId: 'session-a', childId: 'command-child' }, {}, 'command')).status, 400)

const skills = await post({ sessionId: 'session-a', childId: 'command-child' }, {}, 'skills')
assert.equal(skills.status, 200, JSON.stringify(skills.body))
assert.deepEqual(skills.body.value.skills.map(skill => skill.name), ['guide'])
assert.equal(skills.body.value.skills[0].description, '项目陪同者')
assert.equal((await post({ sessionId: 'session-a', childId: 'session-a' }, {}, 'skills')).status, 409)
assert.equal((await post({ sessionId: 'session-other', childId: 'command-child' }, {}, 'skills')).status, 409)
const cold = await post({ sessionId: 'session-not-live', question: 'x' })
assert.equal(cold.status, 400)
assert.match(cold.body.error.message, /不在运行状态/)

// The connection fence runs before any work.
const fenced = await post({ sessionId: 'session-a', question: 'x' }, { 'x-bad': '1' })
assert.equal(fenced.status, 403)

// Unknown method and wrong verb.
const unknown = await fetch(`http://127.0.0.1:${port}/guide/api/nope`, { method: 'POST', body: '{}' })
assert.equal(unknown.status, 404)
const wrongVerb = await fetch(url)
assert.equal(wrongVerb.status, 405)

// Capacity/admission is read from the Host; automatic archive no longer exists.
const state = await post({}, {}, 'state')
assert.equal(state.status, 200)
assert.equal(state.body.value.capacity, 8)
assert.equal(state.body.value.reserve, 2)
assert.equal(state.body.value.maxGuides, 4)
assert.equal(state.body.value.admission.budget, 6)
assert.equal(state.body.value.admission.globalScope, 'profile')
assert.equal('effectiveMaxGuides' in state.body.value, false)
assert.equal('archive' in state.body.value, false, 'W4 removes the automatic-archive policy')
assert.equal(state.body.value.modelProjection.mode, 'pending', 'this fixture never reaches the tools/agents injection')
assert.equal(state.body.value.modelProjection.reason, 'not-started')
assert.equal(state.body.value.settlementShield.mode, 'active', 'the parent was shielded during start')
assert.equal(state.body.value.settlementShield.reason, null)
assert.equal(state.body.value.settlementShield.inject, true)

// ── W1: read-only project probe ──────────────────────────────────────────
const projectRoute = await post({ sessionId: 'session-a' }, {}, 'project')
assert.equal(projectRoute.status, 200, JSON.stringify(projectRoute.body))
const projectValue = projectRoute.body.value
assert.equal(projectValue.exists, true)
assert.equal(projectValue.statePath, '.guide/PROJECT.md', 'the response names the fixed relative path only')
assert.equal(projectValue.name, '面板测试项目')
assert.equal(projectValue.goal, '验证只读项目摘要')
assert.equal(projectValue.currentFocus, 'W1')
assert.deepEqual(projectValue.current, { id: 'W1', title: '授权入口', status: 'todo' })
assert.deepEqual(projectValue.workItems.find(item => item.id === 'W1'), {
  id: 'W1', title: '授权入口', why: '', status: 'todo', verification: 'none',
  goalRelevance: 'current', preconditionsMet: true, executeAllowed: true,
  executeReason: null, completionCriteria: '从面板发送现有命令', acceptanceCriteria: [],
})
const itemOf = id => projectValue.workItems.find(item => item.id === id)
assert.equal(itemOf('W2').executeAllowed, false)
assert.equal(itemOf('W2').executeReason, 'goal-future')
assert.equal(itemOf('W3').executeReason, 'blocked')
assert.equal(itemOf('W4').executeReason, 'preconditions-unmet')
assert.equal(itemOf('W5').executeReason, 'deferred')
const projectJson = JSON.stringify(projectRoute.body)
assert.equal(projectJson.includes('secret-evidence-marker'), false, 'no evidence leaves the host')
assert.equal(projectJson.includes(workspace), false, 'no absolute workspace path in the response')

// The stored-session fallback covers a seat whose Agent is not live.
const storedProject = await post({ sessionId: 'session-stored' }, {}, 'project')
assert.equal(storedProject.status, 200, JSON.stringify(storedProject.body))
assert.equal(storedProject.body.value.exists, true)
assert.equal(storedProject.body.value.name, '面板测试项目')

// Missing file is a normal empty answer, not an error.
const missingProject = await post({ sessionId: 'session-empty' }, {}, 'project')
assert.equal(missingProject.status, 200)
assert.deepEqual(missingProject.body.value, { exists: false, statePath: '.guide/PROJECT.md' })

// A malformed state block is reported, never thrown.
const invalidProject = await post({ sessionId: 'session-invalid' }, {}, 'project')
assert.equal(invalidProject.status, 200, JSON.stringify(invalidProject.body))
assert.deepEqual(invalidProject.body.value, {
  exists: true, statePath: '.guide/PROJECT.md', error: 'GUIDE_STATE_INVALID',
})

// The 2 MiB cap is enforced before any JSON parsing.
const largeProject = await post({ sessionId: 'session-large' }, {}, 'project')
assert.equal(largeProject.status, 200)
assert.equal(largeProject.body.value.error, 'GUIDE_STATE_TOO_LARGE')

// Bad session: missing id or an unknown session cannot name a workspace.
assert.equal((await post({}, {}, 'project')).status, 400)
assert.equal((await post({ sessionId: 'session-unknown' }, {}, 'project')).status, 404)

// ── W1: cold /guide/api/command ──────────────────────────────────────────
commandExecutions.length = 0
const promptsBeforeCold = prompts.length
const coldCommand = await post({ sessionId: 'session-a', childId: 'cold-child', line: '/guide-mode plan W2' }, {}, 'command')
assert.equal(coldCommand.status, 200, JSON.stringify(coldCommand.body))
assert.deepEqual(coldCommand.body.value, {
  childId: 'cold-child', commandId: 'cold-cmd-1', kind: 'success', text: '已按冷恢复执行', coldResumed: true,
}, 'only a NEW command/done event (commandId absent before) finishes a cold command')
assert.equal(commandExecutions.length, 0, 'a cold command must not run through the live command executor')
assert.equal(prompts.length, promptsBeforeCold + 1, 'the cold path cold-resumes with one prompt')
const coldPrompt = prompts.at(-1)
assert.equal(coldPrompt.childSessionId, 'cold-child')
assert.equal(coldPrompt.delivery, 'queue')
assert.match(coldPrompt.requestId, /^guide-command-/)
assert.deepEqual(coldPrompt.content, [{ type: 'text', text: '/guide-mode plan W2' }],
  'the prompt carries the exact existing command line')
// Identity/parent validation is unchanged for the cold path too.
assert.equal((await post({ sessionId: 'session-other', childId: 'cold-child', line: '/guide-mode discuss' }, {}, 'command')).status, 409)
assert.equal((await post({ sessionId: 'session-a', childId: 'cold-worker', line: '/guide-mode discuss' }, {}, 'command')).status, 409)

// A cold child that never logs command/done reports `queued` after the bound.
const coldStarted = Date.now()
const queuedCommand = await post({ sessionId: 'session-a', childId: 'cold-slow', line: '/guide-mode discuss' }, {}, 'command')
const coldElapsed = Date.now() - coldStarted
assert.equal(queuedCommand.status, 200, JSON.stringify(queuedCommand.body))
assert.deepEqual(queuedCommand.body.value, {
  childId: 'cold-slow', commandId: null, kind: 'queued', text: null, coldResumed: true,
})
assert.ok(coldElapsed >= 7000 && coldElapsed < 20_000, `cold wait bound must be ~8 s, got ${coldElapsed} ms`)

// Panel has no automatic-archive policy; capacity comes from admission.
assert.deepEqual(resolveLimits({ archive: { auto: true } }), {})
capacityService(8, 2, 4, 6)
const full = await post({ sessionId: 'session-a', question: 'x' })
assert.equal(full.status, 400)
assert.match(full.body.error.message, /名额紧张/)
capacityService(8, 2, 4, 0, 4)
const tooMany = await post({ sessionId: 'session-a', question: 'x' })
assert.equal(tooMany.status, 400)
assert.match(tooMany.body.error.message, /并发已达/)
for (const [capacity, reserve, maxGuides] of [[2,2,4],[1,2,4],[8,2,0]]) {
  capacityService(capacity,reserve,maxGuides)
  const denied = await post({sessionId:'session-a',question:'zero'})
  assert.equal(denied.status,400)
  const config = await post({sessionId:'session-a'}, {}, 'state')
  assert.equal(config.body.value.admission.allowed,false)
  assert.equal(config.body.value.admission.budget,Math.max(0,capacity-reserve))
}
services.guideAdmission.dispose(); delete services.guideAdmission
const absent = await post({sessionId:'session-a',question:'missing'})
assert.equal(absent.status,503)
assert.match(absent.body.error.message,/面板暂不可用/)
// The project probe is read-only: it must still answer without admission.
const projectWithoutAdmission = await post({ sessionId: 'session-a' }, {}, 'project')
assert.equal(projectWithoutAdmission.status, 200, JSON.stringify(projectWithoutAdmission.body))
assert.equal(projectWithoutAdmission.body.value.exists, true)

// W5-ASK: the fenced route parks one card and the answer resolves that tool
// call. A foreign parent cannot read the card, and a stale id is refused.
const questionPromise = services.guidePanelQuestions.ask({
  childId: 'command-child',
  parentSessionId: 'session-a',
  question: '先做哪个？',
  allowCustom: false,
  options: [{ id: 'A', label: '先补标准' }, { id: 'B', label: '先改代码' }],
  timeoutMs: 10_000,
})
const scopedCard = await post({ sessionId: 'session-a', childIds: [] }, {}, 'question')
assert.equal(scopedCard.status, 200, JSON.stringify(scopedCard.body))
assert.equal(scopedCard.body.value.question?.childId, 'command-child', 'the parent lookup must find a child missing from childIds')
const card = await post({ sessionId: 'session-a', childIds: ['command-child'] }, {}, 'question')
assert.equal(card.status, 200, JSON.stringify(card.body))
assert.equal(card.body.value.question.question, '先做哪个？')
assert.deepEqual(card.body.value.question.options.map(option => option.id), ['A', 'B'])
const foreignCard = await post({ sessionId: 'session-b', childIds: ['command-child'] }, {}, 'question')
assert.equal(foreignCard.status, 200)
assert.equal(foreignCard.body.value.question, null, 'a foreign parent must not read the card')
const staleAnswer = await post({ sessionId: 'session-a', childId: 'command-child', questionId: 'wrong', choiceId: 'A' }, {}, 'answer')
assert.equal(staleAnswer.status, 200)
assert.equal(staleAnswer.body.value.ok, false)
assert.equal(staleAnswer.body.value.code, 'GUIDE_ASK_STALE')
const answered = await post({
  sessionId: 'session-a', childId: 'command-child',
  questionId: card.body.value.question.questionId, choiceId: 'B',
}, {}, 'answer')
assert.equal(answered.status, 200)
assert.equal(answered.body.value.ok, true)
const answeredQuestion = await questionPromise
assert.equal(answeredQuestion.status, 'answered')
assert.equal(answeredQuestion.choiceId, 'B')
const emptyCard = await post({ sessionId: 'session-a', childIds: ['command-child'] }, {}, 'question')
assert.equal(emptyCard.body.value.question, null, 'the card disappears after the answer')

// W5-PROPOSE: the latest runtime proposal is readable, but a foreign parent
// cannot see it and the route sends no command.
coldGuide.events.push({
  type: 'plugin:guide/runtime',
  seq: coldGuide.events.length,
  data: {
    state: {
      proposal: {
        id: 'proposal-1', action: 'execute', workItemId: 'W1', reason: '标准已写清',
        task: null, digest: 'sha256:proposal', at: '2026-12-09T00:00:00.000Z',
      },
    },
  },
})
const proposalRoute = await post({ sessionId: 'session-a', childIds: ['cold-child'] }, {}, 'proposal')
assert.equal(proposalRoute.status, 200, JSON.stringify(proposalRoute.body))
assert.equal(proposalRoute.body.value.childId, 'cold-child')
assert.equal(proposalRoute.body.value.proposal.action, 'execute')
assert.equal(proposalRoute.body.value.proposal.workItemId, 'W1')
const foreignProposal = await post({ sessionId: 'session-b', childIds: ['cold-child'] }, {}, 'proposal')
assert.equal(foreignProposal.status, 200)
assert.equal(foreignProposal.body.value.proposal, null, 'a foreign parent must not see the proposal')

// W5 route security: answering another parent's question, a non-guide child
// and the connection fence must all be refused.
const guardedQuestion = services.guidePanelQuestions.ask({
  childId: 'command-child',
  question: '先做哪个？',
  options: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }],
  timeoutMs: 10_000,
})
const pendingCard = await post({ sessionId: 'session-a', childIds: ['command-child'] }, {}, 'question')
const pendingQuestionId = pendingCard.body.value.question.questionId
const foreignAnswer = await post({
  sessionId: 'session-b', childId: 'command-child', questionId: pendingQuestionId, choiceId: 'A',
}, {}, 'answer')
assert.equal(foreignAnswer.status, 409, 'another parent must not answer this question')
const fencedQuestion = await post({ sessionId: 'session-a', childIds: ['command-child'] }, { 'x-bad': '1' }, 'question')
assert.equal(fencedQuestion.status, 403)
const fencedAnswer = await post({
  sessionId: 'session-a', childId: 'command-child', questionId: pendingQuestionId, choiceId: 'A',
}, { 'x-bad': '1' }, 'answer')
assert.equal(fencedAnswer.status, 403)
const fencedProposal = await post({ sessionId: 'session-a', childIds: ['cold-child'] }, { 'x-bad': '1' }, 'proposal')
assert.equal(fencedProposal.status, 403)
const nonGuideQuestion = await post({ sessionId: 'session-a', childIds: ['cold-worker'] }, {}, 'question')
assert.equal(nonGuideQuestion.body.value.question, null, 'a non-guide child must not surface a card')
const nonGuideProposal = await post({ sessionId: 'session-a', childIds: ['cold-worker'] }, {}, 'proposal')
assert.equal(nonGuideProposal.body.value.proposal, null, 'a non-guide child must not surface a proposal')
const ownAnswer = await post({
  sessionId: 'session-a', childId: 'command-child', questionId: pendingQuestionId, choiceId: 'B',
}, {}, 'answer')
assert.equal(ownAnswer.status, 200)
assert.equal(ownAnswer.body.value.ok, true)
assert.equal((await guardedQuestion).status, 'answered')

// A session-scoped overlay asks with strict:true and must never render another
// child's pending question, even though both share the same parent.
const strictQuestion = services.guidePanelQuestions.ask({
  childId: 'command-child', question: 'strict?', options: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }], timeoutMs: 10_000,
})
const strictOther = await post({ sessionId: 'session-a', childIds: ['cold-child'], strict: true }, {}, 'question')
assert.equal(strictOther.body.value.question, null, 'strict child lookup must not use the parent fallback')
const strictOwn = await post({ sessionId: 'session-a', childIds: ['command-child'], strict: true }, {}, 'question')
assert.equal(strictOwn.body.value.question.question, 'strict?')
await post({ sessionId: 'session-a', childId: 'command-child', questionId: strictOwn.body.value.question.questionId, choiceId: 'A' }, {}, 'answer')
assert.equal((await strictQuestion).status, 'answered')

// W7: skip is a decision-only completed answer; a checkpoint uses pause and
// cannot be skipped. The runtime probe is read-only display data.
const skipQuestion = services.guidePanelQuestions.ask({
  childId: 'command-child', kind: 'decision', question: 'skippable?',
  options: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }], timeoutMs: 10_000,
})
const skipCard = await post({ sessionId: 'session-a', childIds: ['command-child'] }, {}, 'question')
assert.equal(skipCard.body.value.question.kind, 'decision')
const skipResult = await post({
  sessionId: 'session-a', childId: 'command-child', questionId: skipCard.body.value.question.questionId, action: 'skip',
}, {}, 'answer')
assert.equal(skipResult.body.value.ok, true)
assert.equal((await skipQuestion).status, 'skipped')

const checkpointQuestion = services.guidePanelQuestions.ask({
  childId: 'command-child', kind: 'checkpoint', question: 'continue?',
  options: [{ id: 'continue', label: '继续' }, { id: 'discuss', label: '先讨论' }], timeoutMs: 10_000,
})
const checkpointCard = await post({ sessionId: 'session-a', childIds: ['command-child'] }, {}, 'question')
assert.equal(checkpointCard.body.value.question.kind, 'checkpoint')
const rejectedSkip = await post({
  sessionId: 'session-a', childId: 'command-child', questionId: checkpointCard.body.value.question.questionId, action: 'skip',
}, {}, 'answer')
assert.equal(rejectedSkip.body.value.code, 'GUIDE_ASK_SKIP_CHECKPOINT')
const pauseResult = await post({
  sessionId: 'session-a', childId: 'command-child', questionId: checkpointCard.body.value.question.questionId, action: 'pause',
}, {}, 'answer')
assert.equal(pauseResult.body.value.ok, true)
assert.equal((await checkpointQuestion).status, 'paused')

const runtimeProbe = await post({ sessionId: 'session-a', childIds: ['command-child'] }, {}, 'runtime')
assert.equal(runtimeProbe.status, 200, JSON.stringify(runtimeProbe.body))
assert.equal(runtimeProbe.body.value.runtimes['command-child'].level, 1)
assert.equal(runtimeProbe.body.value.runtimes['command-child'].waiting, false)
const foreignRuntime = await post({ sessionId: 'session-b', childIds: ['command-child'] }, {}, 'runtime')
assert.equal(foreignRuntime.status, 200)
assert.deepEqual(foreignRuntime.body.value.runtimes, {})

server.close()
for (const dir of [workspace, emptyWorkspace, invalidWorkspace, largeWorkspace]) {
  rmSync(dir, { recursive: true, force: true })
}
console.log('guide-panel host route: all checks passed')
