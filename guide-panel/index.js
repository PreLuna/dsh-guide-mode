const { loadHostContracts } = await import('@local/dsh-guide-shield/contracts').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
  return import('../guide-shield/contracts.js')
})
import { randomUUID } from 'node:crypto'
import { panelCompatibility } from './compatibility.js'
import { readProjectSummary } from './project.js'
/**
 * Host half of the guidance panel bundle.
 *
 * A guidance conversation is a CHILD session of the conversation on screen,
 * created through a provider this plugin registers itself:
 *
 * - `prepareContinuable()` returns the parent's completed-turn prefix as the
 *   child's seed (the same cut the built-in `fork` provider makes), so the
 *   advisor has already read everything the user has done;
 * - the provider declares `capabilities.agentPreset`, so `startActivation`
 *   may ALSO carry `agentPreset: 'guide'`. The runtime's materialization
 *   mounts that preset on the child's context and then creates the session
 *   with the seed, which is how the stricter guidance persona/tool assembly
 *   and the inherited history coexist (the built-in `fork` provider refuses
 *   the preset, and `spawn` has no seed).
 *
 * The child stays a regular runtime subagent: DSH's own right-sidebar
 * conversation tab (`subagentchat`) renders and continues it, and the
 * archived-session gate keeps it from running after an archive. The Tasks
 * page lists it as an ordinary child unless the installed better-sidebar
 * exposes the plugin seams the client registers (filter + section). Nothing
 * in this file renders UI.
 */

import { createIdentity } from './identity.js'
import { createModelProjection } from './model-projection.js'
import { createQuestionService } from './questions.js'

/** JSON API prefix served to the panel. */
const ROUTE_PREFIX = '/guide/api'

/** Refuse request bodies larger than this (a question, not a document). */
const MAX_BODY_BYTES = 64 * 1024

/** Refuse over-long command lines (a slash command, not a pasted task). */
const MAX_COMMAND_CHARS = 4 * 1024

/** Bound one command handler; the guide commands are local bookkeeping. */
const COMMAND_TIMEOUT_MS = 60_000

/**
 * How long a cold-resumed guide child may take to log its command/done event.
 * The child has to cold-start and run its preset pre-step; past this bound the
 * panel reports `queued` instead of holding the HTTP request open forever.
 */
const COLD_COMMAND_TIMEOUT_MS = 8_000

/**
 * Durable thread-label prefix. It rides the child's subagent descriptor, so
 * the parent's `subagentCatalog` projection carries it back to the panel
 * (and DSH's own subagent list shows the thread as a healthy child row).
 * Kept locale-independent on purpose: it is DATA, not UI copy.
 */
export const GUIDE_LABEL_PREFIX = '指导: '

/** The registered provider name (`subagents.registerProvider` is a registry). */
export const GUIDE_PROVIDER = 'guide-fork'

/** The agent preset the guidance child is composed with. */
export const GUIDE_PRESET = 'guide'

/** Panel configuration has no automatic-archive policy in v1.1. */
export function resolveLimits() {
  return {}
}

/** Truncated question length kept in the durable label. */
const LABEL_QUESTION_MAX = 40

/** Hard cap on child creation; the first prompt is accepted well before it. */
const CREATE_TIMEOUT_MS = 120_000

/**
 * The first user message of every guidance child. The inherited parent
 * history precedes it; the boundary between the two is this text, so the
 * model must not treat the inherited turns as its own task.
 */
const GUIDE_PREAMBLE = '只回答下面的问题，之前的对话仅供参考。'

/** Structural, defensive reads: the services may be absent on other hosts. */
function serviceOf(ctx, name) {
  try {
    return ctx.get(name)
  } catch {
    return undefined
  }
}

/**
 * The official descriptor fold is preferred: it validates the versioned
 * payload and is the same rule the host uses. A standalone test (or a host
 * that resolves plugins differently) may not expose the package; identity only
 * needs the already-validated `mode`/`provider`, so a read-only fallback keeps
 * the panel usable without a second copy of the descriptor schema.
 */
async function loadFoldDescriptor() {
  try {
    const module = await import('@deepseek-ai/dsh-subagent')
    if (typeof module.foldSubagentDescriptor === 'function') return module.foldSubagentDescriptor
  } catch {
    // Plain Node tests and non-profile hosts do not resolve the host package.
  }
  return function minimalFoldDescriptor(events) {
    const event = Array.isArray(events)
      ? events.find(candidate => candidate?.type === 'subagent/descriptor')
      : undefined
    const data = event?.data
    if (data === null || typeof data !== 'object') return undefined
    if (data.mode !== 'continuable' && data.mode !== 'one-shot') return undefined
    if (typeof data.provider !== 'string') return undefined
    return { mode: data.mode, provider: data.provider }
  }
}

/**
 * Minimal host capability probe for the planned O6/O8 hooks.
 *
 * This only reads service shapes; it registers nothing and changes no
 * behaviour. Callers treat a missing service as "unsupported", not as a
 * reason to register a partial hook.
 * @param ctx - host plugin context.
 * @returns booleans for the services the hooks need.
 */
export function hostCompatibility(ctx) {
  const has = (name, method) => {
    const service = serviceOf(ctx, name)
    return service !== undefined && (method === undefined || typeof service[method] === 'function')
  }
  return {
    tools: has('tools'),
    sessions: has('sessions', 'get'),
    agents: has('agents', 'get'),
    sessionQuery: has('sessionQuery', 'observeSession'),
    subagents: has('subagents', 'startActivation'),
  }
}

/** One request-scoped body reader with a hard size cap. */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        fail(new Error('request body is too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('request body is not valid JSON'))
      }
    })
    req.on('error', (error) => fail(error))
  })
}

/** Write one JSON response (headers once, no keep-alive games). */
function writeJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(payload)
}

function writeOk(res, value) {
  writeJson(res, 200, { ok: true, value })
}

function writeError(res, status, message) {
  writeJson(res, status, { ok: false, error: { message } })
}

/** A request failure carrying the status the client should surface. */
function requestError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

/** Trimmed string from one untrusted payload field. */
function fieldOf(payload, name) {
  const value = payload?.[name]
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Validate a composer command target: a real guide child of the stated parent.
 * The live Agent is returned when it exists; a cold child returns `undefined`,
 * which is the caller's cue to resume it through `subagents.prompt`.
 */
async function resolveGuideChild(ctx, identity, payload) {
  const parentSessionId = fieldOf(payload, 'sessionId')
  const childId = fieldOf(payload, 'childId')
  if (parentSessionId === '' || childId === '') {
    throw requestError(400, '缺少会话 id：无法确定要执行命令的指导对话')
  }
  const guide = await identity.isGuideId(childId)
  if (guide !== true) throw requestError(409, '目标会话不是本插件登记的指导对话；命令没有执行')
  const parent = await identity.parentOf(childId)
  if (parent !== parentSessionId) throw requestError(409, '指导对话与当前会话不匹配；命令没有执行')
  const agents = serviceOf(ctx, 'agents')
  const agent = typeof agents?.get === 'function' ? agents.get(childId) : undefined
  return { childId, parentSessionId, agent }
}

/** Execute one composer command on a live guidance child. */
async function runLiveComposerCommand(ctx, agent, line) {
  const commands = serviceOf(ctx, 'commands')
  if (typeof commands?.execute !== 'function') throw requestError(503, '命令服务不可用：当前宿主没有挂载 command runtime')
  const execution = await commands.execute(agent, line, [], AbortSignal.timeout(COMMAND_TIMEOUT_MS))
  if (execution === undefined) throw requestError(400, '命令未命中当前指导会话的目录')
  return {
    childId: agent.id,
    commandId: execution.commandId ?? null,
    kind: execution.result?.kind ?? null,
    text: execution.result?.text ?? null,
  }
}

/** Validate the one-line command both delivery paths accept. */
function commandLineOf(payload) {
  const line = fieldOf(payload, 'line')
  if (line === '') throw requestError(400, '缺少命令：请输入 /guide-mode …')
  if (line.length > MAX_COMMAND_CHARS) throw requestError(400, `命令过长（上限 ${MAX_COMMAND_CHARS} 字符）`)
  if (line.includes('\n') || line.includes('\r')) throw requestError(400, '命令只能是一行')
  if (!line.startsWith('/')) throw requestError(400, '命令必须以 / 开头')
  if (!/^\/guide-mode(?:\s|$)/u.test(line)) throw requestError(400, '该路由只接受 /guide-mode …')
  return line
}

/**
 * Deliver one composer line to a settled (cold) guidance child.
 *
 * The child has no live Agent, so the line goes through the documented
 * cold-resume prompt path; the guide preset's pre-step then executes it, the
 * same way a start-field command runs. Completion is a `command/done` event
 * whose commandId was absent before the prompt. A timeout reports `queued`:
 * the line was accepted, but the panel does not claim a result it could not
 * observe.
 */
async function runColdComposerCommand(ctx, childId, line) {
  const subagents = serviceOf(ctx, 'subagents')
  if (typeof subagents?.prompt !== 'function') {
    throw requestError(503, '子会话服务不可用：冷恢复命令暂时无法送达')
  }
  const knownDone = new Set(
    (await readGuideEvents(ctx, childId))
      .filter(event => event?.type === 'command/done')
      .map(event => event.data?.commandId),
  )
  try {
    await subagents.prompt({
      childSessionId: childId,
      requestId: `guide-command-${randomUUID()}`,
      content: [{ type: 'text', text: line }],
      delivery: 'queue',
    }, AbortSignal.timeout(COMMAND_TIMEOUT_MS))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw requestError(503, `命令发送失败：${message}`)
  }
  const done = await waitForCommandDone(ctx, childId, COLD_COMMAND_TIMEOUT_MS, knownDone)
  if (done === undefined) {
    return { childId, commandId: null, kind: 'queued', text: null, coldResumed: true }
  }
  return {
    childId,
    commandId: done.data?.commandId ?? null,
    kind: done.data?.kind ?? null,
    text: done.data?.text ?? null,
    coldResumed: true,
  }
}

/** Execute one composer command on a live or cold guidance child. */
async function runComposerCommand(ctx, identity, payload) {
  const line = commandLineOf(payload)
  const target = await resolveGuideChild(ctx, identity, payload)
  if (target.agent === undefined) return runColdComposerCommand(ctx, target.childId, line)
  return runLiveComposerCommand(ctx, target.agent, line)
}

/**
 * Resolve the workspace of one panel seat. The live parent Agent is preferred
 * (it never needs a second lookup); a stored session record is the fallback.
 * @returns the workspace path, or undefined when neither source knows it.
 */
function cwdOfSession(ctx, sessionId) {
  let agent
  try {
    agent = serviceOf(ctx, 'agents')?.get?.(sessionId)
  } catch {
    agent = undefined
  }
  const live = agent?.session?.header?.cwd
  if (typeof live === 'string' && live !== '') return live
  let session
  try {
    session = serviceOf(ctx, 'sessions')?.get?.(sessionId)
  } catch {
    session = undefined
  }
  const stored = session?.header?.cwd
  return typeof stored === 'string' && stored !== '' ? stored : undefined
}

/**
 * Read the pending question of one guide child among the caller's threads.
 * Read-only: the payload names at most 8 children, each must be a registered
 * guide of this parent before its card is returned.
 *
 * @param {object} ctx host plugin context.
 * @param {object} identity trusted guide identity reader.
 * @param {object} questions the question service.
 * @param {object} payload `{ sessionId, childIds }`.
 */
async function runQuestionProbe(ctx, identity, questions, payload) {
  const parentSessionId = fieldOf(payload, 'sessionId')
  const childIds = Array.isArray(payload?.childIds) ? payload.childIds.filter(id => typeof id === 'string' && id !== '') : []
  if (parentSessionId === '') {
    throw requestError(400, '缺少会话 id：无法确定要读取哪个指导对话的提问')
  }
  // A guide child may not be in the client's visible-thread list (for example
  // after a restart or a cold start). The pending question carries the parent
  // id, so the panel can look it up first. A session-scoped overlay passes
  // `strict:true` so it never renders another child's question.
  const strict = payload?.strict === true
  const parentQuestion = strict ? null
    : typeof questions.peekParent === 'function' ? questions.peekParent(parentSessionId) : null
  if (parentQuestion !== null && parentQuestion !== undefined) {
    const guide = await identity.isGuideId(parentQuestion.childId)
    const parent = guide === true ? await identity.parentOf(parentQuestion.childId) : undefined
    if (parent === parentSessionId) return { question: parentQuestion }
  }
  for (const childId of childIds.slice(0, 8)) {
    const guide = await identity.isGuideId(childId)
    if (guide !== true) continue
    const parent = await identity.parentOf(childId)
    if (parent !== parentSessionId) continue
    const question = questions.peek(childId)
    if (question !== null) return { question }
  }
  return { question: null }
}

/**
 * Resolve one pending question. The answer is user input data: it changes no
 * mode and creates no grant.
 *
 * @param {object} ctx host plugin context.
 * @param {object} identity trusted guide identity reader.
 * @param {object} questions the question service.
 * @param {object} payload `{ sessionId, childId, questionId, choiceId?, customText? }`.
 */
async function runQuestionAnswer(ctx, identity, questions, payload) {
  const parentSessionId = fieldOf(payload, 'sessionId')
  const childId = fieldOf(payload, 'childId')
  if (parentSessionId === '' || childId === '') {
    throw requestError(400, '缺少会话 id：无法确定要回答哪个指导对话的提问')
  }
  const guide = await identity.isGuideId(childId)
  if (guide !== true) throw requestError(409, '目标会话不是本插件登记的指导对话')
  const parent = await identity.parentOf(childId)
  if (parent !== parentSessionId) throw requestError(409, '指导对话与当前会话不匹配')
  const action = typeof payload?.action === 'string' ? payload.action : 'answer'
  const questionId = typeof payload?.questionId === 'string' ? payload.questionId : ''
  if (action === 'skip') return questions.skip(childId, questionId)
  if (action === 'pause') return questions.pause(childId, questionId)
  if (action !== 'answer') return { ok: false, code: 'GUIDE_ASK_UNKNOWN_ACTION' }
  return questions.answer(childId, {
    questionId,
    choiceId: typeof payload?.choiceId === 'string' ? payload.choiceId : null,
    customText: typeof payload?.customText === 'string' ? payload.customText : null,
  })
}

/** Map a recorded runtime state to the four display levels (1=none, 4=execute). */
function runtimeLevel(state) {
  const scope = state?.delegation?.scope
  if (scope === 'execute' || state?.mode === 'execute') return 4
  if (scope === 'verify' || state?.mode === 'verify') return 3
  if (scope === 'plan' || state?.mode === 'plan') return 2
  return 1
}

/**
 * Read-only authorization/activity probe for panel cards and the guide
 * overlay. It never writes runtime or authority.
 *
 * @param {object} ctx host plugin context.
 * @param {object} identity trusted guide identity reader.
 * @param {object} questions the pending-question service.
 * @param {object} payload `{ sessionId, childIds }`.
 */
async function runRuntimeProbe(ctx, identity, questions, payload) {
  const parentSessionId = fieldOf(payload, 'sessionId')
  const childIds = Array.isArray(payload?.childIds) ? payload.childIds.filter(id => typeof id === 'string' && id !== '') : []
  if (parentSessionId === '' || childIds.length === 0) {
    throw requestError(400, '缺少会话 id：无法确定要读取哪个指导对话的状态')
  }
  const runtimes = {}
  for (const childId of childIds.slice(0, 8)) {
    const guide = await identity.isGuideId(childId)
    if (guide !== true) continue
    const parent = await identity.parentOf(childId)
    if (parent !== parentSessionId) continue
    let state = null
    const events = await readGuideEvents(ctx, childId)
    for (let index = events.length - 1; index >= 0; index--) {
      const event = events[index]
      if (event?.type !== 'plugin:guide/runtime') continue
      state = event.data?.state ?? null
      break
    }
    const waiting = typeof questions?.peek === 'function' && questions.peek(childId) !== null
    const level = runtimeLevel(state)
    const paused = state?.paused === true
    runtimes[childId] = {
      level,
      mode: typeof state?.mode === 'string' ? state.mode : 'discuss',
      workItemId: state?.grant?.workItemId ?? state?.delegation?.workItemId ?? null,
      scope: typeof state?.delegation?.scope === 'string' ? state.delegation.scope : null,
      paused,
      waiting,
      status: waiting ? 'waiting' : paused ? 'paused' : 'idle',
      reason: typeof state?.reason === 'string' ? state.reason.slice(0, 200) : '',
      briefVersion: Number.isSafeInteger(state?.briefVersion) ? state.briefVersion : null,
      briefReadAt: typeof state?.briefReadAt === 'string' ? state.briefReadAt : null,
    }
  }
  return { runtimes }
}

/**
 * Read the latest run-time proposal of one guide child. Proposals are display
 * data recorded by the preset; the panel only turns one into the existing
 * command line when the user clicks.
 *
 * @param {object} ctx host plugin context.
 * @param {object} identity trusted guide identity reader.
 * @param {object} payload `{ sessionId, childIds }`.
 */
async function runProposalProbe(ctx, identity, payload) {
  const parentSessionId = fieldOf(payload, 'sessionId')
  const childIds = Array.isArray(payload?.childIds) ? payload.childIds.filter(id => typeof id === 'string' && id !== '') : []
  if (parentSessionId === '' || childIds.length === 0) {
    throw requestError(400, '缺少会话 id：无法确定要读取哪个指导对话的提案')
  }
  for (const childId of childIds.slice(0, 8)) {
    const guide = await identity.isGuideId(childId)
    if (guide !== true) continue
    const parent = await identity.parentOf(childId)
    if (parent !== parentSessionId) continue
    const events = await readGuideEvents(ctx, childId)
    for (let index = events.length - 1; index >= 0; index--) {
      const event = events[index]
      if (event?.type !== 'plugin:guide/runtime') continue
      const proposal = event.data?.state?.proposal
      if (proposal !== undefined && proposal !== null) return { childId, proposal }
      break
    }
  }
  return { proposal: null }
}

/**
 * Read-only project probe for the panel: `{ sessionId }` in, one project
 * summary out. The response never carries the file body, evidence or an
 * absolute workspace path.
 */
async function runProjectProbe(ctx, payload) {
  const sessionId = fieldOf(payload, 'sessionId')
  if (sessionId === '') throw requestError(400, '缺少会话 id：无法确定要读取哪个会话的项目简报')
  const cwd = cwdOfSession(ctx, sessionId)
  if (cwd === undefined) throw requestError(404, '会话不存在或没有工作区；未读取项目简报')
  return readProjectSummary(cwd)
}

/**
 * List the user-invocable skills for one guidance child. This is a read-only
 * composer helper: it resolves the same guide/parent identity as a command,
 * but works for a cold child through the session-addressed skill catalog when
 * no live Agent exists. It never loads a skill body and never changes state.
 */
async function runComposerSkills(ctx, identity, payload) {
  const parentSessionId = fieldOf(payload, 'sessionId')
  const childId = fieldOf(payload, 'childId')
  if (parentSessionId === '' || childId === '') {
    throw requestError(400, '缺少会话 id：无法确定要读取哪个指导对话的技能')
  }
  const guide = await identity.isGuideId(childId)
  if (guide !== true) throw requestError(409, '目标会话不是本插件登记的指导对话')
  const parent = await identity.parentOf(childId)
  if (parent !== parentSessionId) throw requestError(409, '指导对话与当前会话不匹配')
  const agents = serviceOf(ctx, 'agents')
  const agent = typeof agents?.get === 'function' ? agents.get(childId) : undefined
  let skills = []
  const registry = serviceOf(ctx, 'skills')
  if (agent !== undefined && typeof registry?.list === 'function') {
    try { skills = await registry.list({ scope: agent }) } catch { skills = [] }
  }
  if (skills.length === 0) {
    const catalog = serviceOf(ctx, 'sessionSkillCatalog')
    if (typeof catalog?.list === 'function') {
      try {
        const result = await catalog.list({ sessionId: childId }, AbortSignal.timeout(COMMAND_TIMEOUT_MS))
        const value = result?.ok === true ? result.value : result
        skills = Array.isArray(value?.skills) ? value.skills : []
      } catch { skills = [] }
    }
  }
  return {
    childId,
    skills: skills
      .filter(skill => skill?.invocation?.userInvocable !== false)
      .map(skill => ({
        name: skill.name,
        description: skill.description ?? '',
        modelInvocable: skill.invocation?.modelInvocable === true,
      })),
  }
}

/**
 * The provider that gives a guidance child BOTH the parent's history and the
 * guidance preset.
 *
 * `prepareContinuable` mirrors the built-in fork provider: the seed is the
 * parent's log up to and including its last completed turn (an in-flight turn
 * is unbalanced and cannot be replayed as a valid child session). The two
 * capability flags are what let `startActivation` also carry an independent
 * `agentPreset`:
 *
 * - `capabilities.agentPreset` must be true (we support it);
 * - `inheritsParentContext` must be false — the service reads that flag ONLY
 *   to refuse an independent preset for a provider that composes its child
 *   from the parent context. This provider deliberately combines the two, so
 *   the flag is false while the seed is still supplied.
 */
export class GuideForkProvider {
  /** Registered provider name, resolved by `startActivation({ provider })`. */
  name

  /** Every start-time capability; only the preset flag is gated by the service. */
  capabilities = { agentOptions: true, agentPreset: true, outputSchema: true, depthLimit: true }

  /** See the class comment: the service only uses this for the preset gate. */
  inheritsParentContext = false

  constructor(name = GUIDE_PROVIDER) {
    this.name = name
  }

  /**
   * The balanced completed-turn prefix of the parent's live log.
   * @param request - `{ parent, sessionId, cwd, signal }` from the runtime.
   * @returns `{ seed }`, or `{}` before the parent has completed any turn.
   */
  prepareContinuable(request) {
    const events = request?.parent?.session?.snapshotEvents?.()
    if (!Array.isArray(events) || events.length === 0) return Promise.resolve({})
    let lastEnd = -1
    for (let index = 0; index < events.length; index++) {
      if (events[index]?.type === 'turn/end') lastEnd = index
    }
    return Promise.resolve(lastEnd >= 0 ? { seed: events.slice(0, lastEnd + 1) } : {})
  }
}

/** Durable label of one thread: the truncated question, prefixed. */
function guideLabel(question) {
  const flat = question.replace(/\s+/g, ' ').trim()
  const slice = flat.length > LABEL_QUESTION_MAX ? `${flat.slice(0, LABEL_QUESTION_MAX)}…` : flat
  return `${GUIDE_LABEL_PREFIX}${slice}`
}

/**
 * Split one first-question input into an optional `/guide-mode` command and
 * the remaining question.
 *
 * The old panel accepted a command in the start field and created a new guide
 * conversation for it. The command line becomes the child's first prompt; the
 * createdAt guide composer pre-step executes it and rejects the model turn.
 * The remaining text (same line for discuss/pause, following lines for every
 * mode) is delivered afterwards as the first normal question.
 *
 * @param question - untrusted start-field text.
 * @returns `{ commandLine, remainder }`, or undefined for an ordinary question.
 */
export function splitStartInput(question) {
  const text = typeof question === 'string' ? question.trim() : ''
  if (!/^\/guide-mode(?:\s|$)/u.test(text)) return undefined
  const lines = text.split(/\r?\n/u)
  const first = lines[0].trim()
  const rest = lines.slice(1).join('\n').trim()
  const match = /^\/guide-mode(?:\s+(\S+))?(?:\s+([\s\S]*))?$/u.exec(first)
  const mode = match?.[1] ?? ''
  if ((mode === 'discuss' || mode === 'pause') && match?.[2] !== undefined) {
    return {
      commandLine: `/guide-mode ${mode}`,
      remainder: [match[2].trim(), rest].filter(Boolean).join('\n'),
    }
  }
  return { commandLine: first, remainder: rest }
}

/**
 * Read one session's durable event list without requiring a live Agent.
 * A live snapshot is tried first (the old start wait's behavior); a settled
 * child is then read from the stored session or a bounded sessionQuery lease.
 * @returns an array, never throws.
 */
async function readGuideEvents(ctx, childId) {
  let events
  try { events = serviceOf(ctx, 'agents')?.get?.(childId)?.session?.snapshotEvents?.() } catch { events = undefined }
  if (Array.isArray(events) && events.length > 0) return events
  try { events = serviceOf(ctx, 'sessions')?.get?.(childId)?.snapshotEvents?.() } catch { events = undefined }
  if (Array.isArray(events) && events.length > 0) return events
  let observation
  try {
    observation = await serviceOf(ctx, 'sessionQuery')?.observeSession?.(childId, { signal: AbortSignal.timeout(1000) })
    events = observation?.events ?? []
  } catch {
    events = []
  } finally {
    try { observation?.[Symbol.dispose]?.() } catch {}
  }
  return Array.isArray(events) ? events : []
}

/**
 * Wait until the new child has logged the command lifecycle. The prompt is
 * executed by the guide preset's pre-step; the panel only needs the resulting
 * event. For a cold prompt, `excluded` holds the commandIds already present
 * before the prompt, so an older durable result is never mistaken for the new
 * one.
 * @param ctx - host plugin context.
 * @param childId - the child session.
 * @param timeoutMs - upper bound; a missing pre-step is an environment error.
 * @param excluded - commandIds observed before the prompt (optional).
 * @returns the matching `command/done` event, or undefined on timeout.
 */
async function waitForCommandDone(ctx, childId, timeoutMs = 6000, excluded = undefined) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const events = await readGuideEvents(ctx, childId)
    const done = events.find(event => event?.type === 'command/done'
      && (excluded === undefined || !excluded.has(event.data?.commandId)))
    if (done !== undefined) return done
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return undefined
}

// ── advisory-only enforcement ─────────────────────────────────────────────
// A guidance conversation is a RUNTIME subagent, so the runtime's settlement
// notices are addressed to the parent conversation. The first activation is
// ours (`delivery: 'caller'`, no notice), but once it settles the activation is
// released and the next follow-up cold-resumes with `delivery: 'parent'` — the
// settle then injects a "Background subagent …" message into the main
// conversation (or `inject`s it while the parent is closing). The parent is
// therefore shielded from exactly those notices; everything else is forwarded.
// The identity predicate lives in identity.js; the wrappers live in shield.js.

/**
 * Create one guidance child of `sessionId` and deliver its first prompt.
 * @param ctx - host plugin context.
 * @param presetId - agent preset the child is composed with.
 * @param payload - `{ sessionId, question }` from the panel.
 * @returns the child id the client opens in the right sidebar.
 */
async function startThread(ctx, presetId, limits, shield, identity, payload) {
  const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : ''
  const question = typeof payload?.question === 'string' ? payload.question.trim() : ''
  if (sessionId === '') throw new Error('缺少会话 id：无法确定要继承哪一个会话的上下文')
  if (question === '') throw new Error('缺少问题：请先写下你想让指导对话判断什么')
  const commandStart = splitStartInput(question)
  // Presentation preferences only travel with natural-language messages.
  // Never append them to a slash command or change the grant it requests.
  const preference = payload?.explanation === 'learn'
    ? '请分步解释理由和检验方式，遇到术语先用日常语言说明。'
    : payload?.explanation === 'brief'
      ? '请简短说明结果、风险和需要我决定的事。'
      : payload?.explanation === 'together'
        ? '请说明取舍，给出推荐，再和我一起推进。'
        : ''
  const promptText = text => [GUIDE_PREAMBLE, text, preference].filter(Boolean).join('\n')
  if (commandStart && commandStart.commandLine.length > MAX_COMMAND_CHARS) throw requestError(400, '命令过长，请缩短内容')
  const agents = serviceOf(ctx, 'agents')
  if (typeof agents?.get !== 'function') throw new Error('会话服务不可用，暂时无法创建指导对话')
  const parent = agents.get(sessionId)
  if (parent === undefined || parent === null) {
    throw new Error('当前会话不在运行状态：先在主对话里发一条消息，再创建指导对话')
  }
  const subagents = serviceOf(ctx, 'subagents')
  if (typeof subagents?.startActivation !== 'function') {
    throw new Error('子会话服务不可用：当前部署没有挂载 subagent runtime')
  }
  const admission = serviceOf(ctx, 'guideAdmission')
  if (typeof admission?.assertAvailable !== 'function') throw new Error('名额服务不可用，暂时无法启动指导')
  // Advisory early rejection only; the startActivation wrapper rechecks at start.
  await admission.assertAvailable(parent)
  let started
  const label = commandStart === undefined
    ? guideLabel(question)
    : guideLabel(commandStart.remainder || commandStart.commandLine)
  try {
    started = await subagents.startActivation({
      // Our own provider: parent seed + independent preset in one child.
      provider: GUIDE_PROVIDER,
      label,
      // 0.2.2 flattened the start request: parent/prompt/preset live on the
      // activation spec itself; a nested `request` object is ignored and
      // leaves spec.parent undefined.
      parent,
      agentPreset: presetId,
      // A start-field command becomes the child's first prompt and is claimed
      // by the guide preset's pre-step; do not wrap it in the history
      // preamble, or it would no longer be a command line.
      prompt: [{
        type: 'text',
        text: commandStart === undefined ? promptText(question) : commandStart.commandLine,
      }],
      signal: AbortSignal.timeout(CREATE_TIMEOUT_MS),
      // The guidance conversation is not a task the parent waits for: no
      // completion notice is delivered into the main conversation.
      delivery: 'caller',
    })
  } catch (error) {
    if (error?.admissionReason) throw error
    const message = error instanceof Error ? error.message : String(error)
    if (/preset/iu.test(message)) {
      throw new Error(`指导 preset「${presetId}」无法挂载：${message}`)
    }
    if (/subagent limit reached|active child limit/iu.test(message)) {
      let capacity = '未知'
      try { capacity = (await serviceOf(ctx, 'guideAdmission')?.state?.())?.capacity ?? '未知' } catch {}
      throw new Error(`子代理名额已满（上限 ${capacity}）：先等一个子代理结束再试`)
    }
    throw error
  }
  // Never let the settled activation surface as an unhandled rejection; the
  // child stays resident and is reached through the subagent prompt route.
  if (typeof started?.result?.catch === 'function') started.result.catch(() => {})
  if (typeof started?.childId !== 'string' || started.childId === '') {
    throw new Error('子会话创建失败：宿主没有返回 childId')
  }
  // Register the child BEFORE anything can settle: the guard keys off this
  // set, and the parent must already be shielded when the first cold-resumed
  // continuation finishes.
  identity.remember(started.childId, sessionId)
  shield.shieldParent(parent, started.childId)
  // Pin the durable session title to the same label the descriptor carries.
  // The panel reads the label off the parent's subagent catalog, while other
  // surfaces (the session list, the tab chip) read the title — one label for
  // both keeps the thread recognisable everywhere.
  try {
    const child = agents.get(started.childId)
    const titles = serviceOf(ctx, 'sessionTitle')
    if (child?.session !== undefined && typeof titles?.rename === 'function') {
      titles.rename(child.session, label)
    }
  } catch {
    // A host without the title service keeps the auto-generated title.
  }
  const result = { childId: started.childId, label, parentSessionId: sessionId }
  if (commandStart === undefined) return result
  // The command was the child's first prompt and is executed by the preset's
  // pre-step. Wait for its lifecycle before delivering the trailing question;
  // a missing pre-step is reported instead of silently sending the command
  // text to the model.
  const commandDone = await waitForCommandDone(ctx, started.childId)
  const commandExecuted = commandDone !== undefined
  result.commandExecuted = commandExecuted
  if (!commandExecuted) {
    result.remainderError = '命令未在时限内完成：请确认 guide preset 已更新到本快照后重试'
    return result
  }
  result.commandKind = commandDone.data?.kind ?? null
  result.commandText = commandDone.data?.text ?? null
  if (result.commandKind === 'error') {
    result.remainderError = result.commandText || '命令失败，未发送后续问题'
    return result
  }
  if (/^\/guide-mode\s+draft\s/u.test(commandStart.commandLine) && result.commandKind !== 'success') {
    result.remainderError = '未确认建档结果，请刷新简报并检查指导预设版本。'
    return result
  }
  if (commandStart.remainder !== '') {
    try {
      await subagents.prompt({
        childSessionId: started.childId,
        requestId: `guide-start-${randomUUID()}`,
        content: [{ type: 'text', text: promptText(commandStart.remainder) }],
        delivery: 'queue',
      }, AbortSignal.timeout(30_000))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      result.remainderError = `命令已执行，但后续问题发送失败：${message}`
      ctx.logger?.warn?.(`guide-panel: start remainder prompt failed: ${message}`)
    }
  }
  return result
}

/** Dispatch one POST under the API prefix. */
async function dispatch(ctx, presetId, limits, shield, identity, projection, foldDescriptor, compatibility, questions, req, res) {
  const connection = serviceOf(ctx, 'connection')
  const rejection = typeof connection?.requestRejection === 'function'
    ? connection.requestRejection(req)
    : undefined
  if (rejection !== undefined) {
    writeError(res, typeof rejection === 'number' ? rejection : 403, 'forbidden')
    return
  }
  if (req.method !== 'POST') {
    writeError(res, 405, 'method not allowed')
    return
  }
  const pathname = new URL(req.url ?? '/', 'http://dsh.internal').pathname
  if (!pathname.startsWith(`${ROUTE_PREFIX}/`)) {
    writeError(res, 404, 'unknown method')
    return
  }
  const method = pathname.slice(ROUTE_PREFIX.length + 1)
  if (method.includes('/')) {
    writeError(res, 404, 'unknown method')
    return
  }
  try {
    const payload = await readJsonBody(req)
    if (method === 'ping') {
      // Health check for the panel: proves THIS host half is loaded and
      // reachable before the user types a question.
      writeOk(res, { service: 'guide-panel', version: 2, panelCompat: compatibility() })
      return
    }
    if (method === 'state') {
      // Capacity, O6 projection and O8 shield status for the client.
      // `modelProjection` is `unsupported` until the tools hook is
      // registered on a host that carries the tools service.
      const adapter = serviceOf(ctx, 'guideGoalAdapter')
      let goalAdapter = { mode: 'absent', reason: null }
      try { goalAdapter = adapter?.getState?.() ?? goalAdapter } catch {}
      const admission = serviceOf(ctx, 'guideAdmission')
      let capacityState = { mode: 'unsupported', reason: 'admission-service-unavailable', allowed: false, capacity: null }
      try { capacityState = await admission?.state?.(payload) ?? capacityState } catch { capacityState.reason = 'admission-state-failed' }
      writeOk(res, {
        capacity: capacityState.capacity,
        reserve: capacityState.reserve,
        maxGuides: capacityState.maxGuides,
        admission: capacityState,
        panelCompat: compatibility(),
        goalAdapter,
        settlementShield: shield.getState(),
        modelProjection: projection.getState(),
      })
      return
    }
    if (method === 'skills') {
      writeOk(res, await runComposerSkills(ctx, identity, payload))
      return
    }
    if (method === 'project') {
      // Read-only: available even on a host that reports read-only panel
      // compatibility, because it only reads the fixed brief path.
      writeOk(res, await runProjectProbe(ctx, payload))
      return
    }
    if (method === 'question') {
      // Read-only card probe; it never sends a command or records a grant.
      writeOk(res, await runQuestionProbe(ctx, identity, questions, payload))
      return
    }
    if (method === 'runtime') {
      // Read-only display data for the panel card/overlay; no authority write.
      writeOk(res, await runRuntimeProbe(ctx, identity, questions, payload))
      return
    }
    if (method === 'answer') {
      // The answer is data for the waiting tool call, not an authorization.
      writeOk(res, await runQuestionAnswer(ctx, identity, questions, payload))
      return
    }
    if (method === 'proposal') {
      // Read-only recommendation probe; the click still sends a real command.
      writeOk(res, await runProposalProbe(ctx, identity, payload))
      return
    }
    if ((method === 'start' || method === 'command') && !compatibility().writable) {
      writeError(res, 503, '指导面板暂不可用，请重启宿主或恢复支持的版本')
      return
    }
    if (method === 'start') {
      writeOk(res, await startThread(ctx, presetId, limits, shield, identity, payload))
      return
    }
    if (method === 'command') {
      writeOk(res, await runComposerCommand(ctx, identity, payload))
      return
    }
    writeError(res, 404, `unknown method "${method}"`)
  } catch (error) {
    writeError(res, typeof error?.status === 'number' ? error.status : 400,
      error instanceof Error ? error.message : String(error))
  }
}

/** Host plugin body: the subagent provider plus one fenced JSON route. */
export async function apply(ctx, config = {}, sourceProof) {
  const proof = sourceProof ?? await loadHostContracts({ client: true })
  const foldDescriptor = proof.foldDescriptor ?? await loadFoldDescriptor()
  let compatibilityContext = ctx
  const compatibility = () => panelCompatibility(compatibilityContext, proof)
  ctx.provide('guidePanelCompatibility', { getState: compatibility })
  // The bridge is a local transport, not an authority: the preset tool parks on
  // this promise and the answer is returned as data. It is enabled only while
  // this plugin actually serves the route, so a half-mounted panel cannot leave
  // a tool waiting on a card that nothing can answer.
  const questionService = createQuestionService()
  let questionsReady = false
  ctx.provide('guidePanelQuestions', {
    ask: (...args) => questionService.ask(...args),
    peek: (...args) => questionService.peek(...args),
    answer: (...args) => questionService.answer(...args),
    cancel: (...args) => questionService.cancel(...args),
    clear: () => questionService.clear(),
    enabled: () => questionsReady,
  })
  ctx.effect(() => () => questionService.clear(), 'guide-panel: pending questions')
  const hideGuidance = config?.model?.hideGuidance !== false
  const presetId = typeof config?.agentPreset === 'string' && config.agentPreset !== ''
    ? config.agentPreset
    : GUIDE_PRESET
  const limits = resolveLimits(config)
  // The identity reader lazily resolves services so a late-mounted sessions /
  // sessionQuery service is picked up without rebuilding the activation.
  const identity = createIdentity({
    sessions: { get: (id) => serviceOf(ctx, 'sessions')?.get?.(id) },
    agents: { get: (id) => serviceOf(ctx, 'agents')?.get?.(id) },
    sessionQuery: {
      observeSession: (id, options) => serviceOf(ctx, 'sessionQuery')?.observeSession?.(id, options),
    },
    foldDescriptor,
  })
  // O8 belongs to a separate Host fiber. Panel/provider HMR only replaces
  // this facade; it never retires the service's parent wrappers.
  const shield = {
    shieldParent: (parent, childId) => {
      const hostShield = serviceOf(ctx, 'guideSettlementShield')
      if (typeof childId === 'string') hostShield?.rememberChild(childId, parent)
      else hostShield?.shieldParent(parent)
    },
    getState: () => serviceOf(ctx, 'guideSettlementShield')?.getState()
      ?? { mode: 'off', reason: 'host-service-unavailable', inject: false },
  }
  ctx.effect(() => () => identity.clear(), 'guide-panel: projection identity')
  // O6 decorates the original model-facing tool definitions before they enter
  // the registry. The observer is installed only after the tools and agents
  // services exist; without the verified first-party source the state is
  // `unsupported`, never a silent "active".
  const projection = createModelProjection({
    identity,
    hideGuidance,
    blockControl: config?.model?.blockControl !== false,
    logger: ctx.logger,
  })
  ctx.inject(['tools', 'agents', 'subagents'], (injected) => {
    if (serviceOf(injected, 'tools') === undefined || serviceOf(injected, 'agents') === undefined
      || serviceOf(injected, 'subagents') === undefined) return
    injected.effect(() => projection.start(injected), 'guide-panel: model projection')
    if (typeof injected.logger?.info === 'function') {
      injected.logger.info(`guide-panel: model projection ${projection.getState().mode}`)
    }
  })
  // The provider must exist before the route serves a start request; both are
  // owned by this plugin's effect scope, so an unload removes them together.
  ctx.inject(['subagents', 'agents', 'sessions', 'sessionQuery', 'guideAdmission', 'workspaceRegistry', 'connection', 'webServer', 'sessionTitle'], (injected) => {
    compatibilityContext = injected
    if (!compatibility().writable) { injected.logger?.warn?.(`guide-panel preflight: ${JSON.stringify(compatibility())}`); return }
    const subagents = serviceOf(injected, 'subagents')
    if (typeof subagents?.registerProvider !== 'function') return
    injected.effect(() => {
      try {
        return subagents.registerProvider(new GuideForkProvider())
      } catch (error) {
        // A hot-reloaded fiber can briefly overlap the previous one. The name
        // is this plugin's own, so the surviving registration is the same
        // provider and reusing it is safe.
        if (String(error instanceof Error ? error.message : error).includes('already registered')) {
          if (typeof injected.logger?.warn === 'function') {
            injected.logger.warn(`guide-panel: subagent provider "${GUIDE_PROVIDER}" is already registered; reusing it`)
          }
          return () => {}
        }
        throw error
      }
    }, 'guide-panel: fork provider with an independent preset')
    if (typeof injected.logger?.info === 'function') {
      injected.logger.info(`guide-panel: subagent provider "${GUIDE_PROVIDER}" registered (preset "${presetId}")`)
    }
  })
  ctx.inject(['webServer', 'connection'], (injected) => {
    const webServer = serviceOf(injected, 'webServer')
    if (typeof webServer?.register !== 'function' || typeof serviceOf(injected, 'connection')?.requestRejection !== 'function') return
    injected.effect(() => webServer.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: (req, res) => {
        void dispatch(injected, presetId, limits, shield, identity, projection, foldDescriptor, compatibility, questionService, req, res)
      },
    }), 'guide-panel: /guide/api routes')
    questionsReady = true
    injected.effect(() => () => {
      questionsReady = false
      // The route is gone; resolve every parked tool call instead of leaving
      // the guide turn waiting for a card nothing can answer.
      questionService.clear()
    }, 'guide-panel: question bridge readiness')
    if (typeof injected.logger?.info === 'function') {
      injected.logger.info(`guide-panel: ${ROUTE_PREFIX} routes registered`)
    }
  })
}
