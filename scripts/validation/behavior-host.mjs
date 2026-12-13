/**
 * One isolated real Host that exercises the guidance panel API and the model
 * tools: create a parent, start a guidance child, then check what the model
 * tools see while that child is running.
 *
 * Safety: isolated DSH_HOME/profile under GUIDE_BEHAVIOR_DIR; the desktop
 * profile is never read or written; only this Host PID is stopped.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, execSync } from 'node:child_process'

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const out = resolve(workspace, process.env.GUIDE_BEHAVIOR_DIR ?? 'evidence/behavior-host')
mkdirSync(out, { recursive: true })
const fixturePath = join(workspace, 'scripts/validation/behavior-fixture.mjs').replaceAll('\\', '/')
const mode = process.env.GUIDE_BEHAVIOR_SOURCE ?? 'link'
let home, profile
if (mode === 'tgz') {
  const root = mkdtempSync(join(tmpdir(), 'guide-behavior-'))
  home = join(root, 'home')
  profile = join(home, 'profiles', 'behavior')
  mkdirSync(profile, { recursive: true })
  const dist = resolve(workspace, process.env.GUIDE_BEHAVIOR_DIST ?? 'dist/1.1.0-8450a4533b3f')
  const artifacts = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8')).artifacts.filter(item => item.name)
  const files = artifacts.map(item => {
    const target = join(root, item.file)
    copyFileSync(join(dist, item.file), target)
    return target
  })
  const dsh = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData/Local'), 'Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd')
  const command = `"${dsh}" plugin --profile behavior add ${files.map(file => `"${file}"`).join(' ')} --save-exact --config.auto-install-peers=false --ignore-scripts`
  try {
    const output = execSync(command, { env: { ...process.env, DSH_HOME: home }, encoding: 'utf8', stdio: 'pipe' })
    writeFileSync(join(out, 'install.log'), output)
  } catch (error) {
    writeFileSync(join(out, 'install.log'), `${error.stdout ?? ''}${error.stderr ?? ''}${error.message ?? ''}`)
    throw new Error(`tgz install failed: ${error.status ?? error.message}`)
  }
  const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'))
  const needed = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-tool-subagent-control', '@deepseek-ai/dsh-tool-subagent']
  const bundles = [...new Set([...(manifest.dsh?.profile?.bundles ?? []), ...needed])]
  writeFileSync(join(profile, 'package.json'), `${JSON.stringify({ ...manifest, dsh: { ...manifest.dsh, profile: { ...manifest.dsh?.profile, bundles } } }, null, 2)}\n`)
  const patchPath = join(profile, 'cordis.patch.yml')
  const existing = existsSync(patchPath) ? readFileSync(patchPath, 'utf8') : '[]\n'
  const row = `- insert:\n  - id: guide-behavior-fixture\n    name: ${JSON.stringify(fixturePath)}\n`
  const next = /\[\s*\]/.test(existing)
    ? existing.replace(/\[\s*\]/, row.trimEnd())
    : `${existing.trimEnd()}\n${row}`
  writeFileSync(patchPath, next)
} else {
  home = join(out, 'isolated-home')
  profile = join(home, 'profiles', 'behavior')
  mkdirSync(join(profile, 'node_modules/@local'), { recursive: true })
  const packages = ['guide-preset', 'guide-shield', 'guide-admission', 'guide-panel', 'guide-goal-adapter', 'guide-sidebar-adapter']
  const dependencies = {}
  for (const name of packages) {
    const source = join(workspace, name)
    const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
    const target = join(profile, 'node_modules', manifest.name)
    if (!existsSync(target)) symlinkSync(source, target, 'junction')
    dependencies[manifest.name] = `link:${source.replaceAll('\\', '/')}`
  }
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-guide-behavior', private: true, dependencies,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app',
      '@deepseek-ai/dsh-tool-subagent-control', '@deepseek-ai/dsh-tool-subagent', ...Object.keys(dependencies)] } },
  }, null, 2) + '\n')
  writeFileSync(join(profile, 'cordis.yml'), '[]\n')
  writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([{ insert: [{
    id: 'guide-behavior-fixture', name: fixturePath,
  }] }], null, 2) + '\n')
}


const executable = process.env.DSH_ELECTRON ?? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData/Local'), 'Programs/DeepSeek Harness/DeepSeek Harness.exe')
const cli = join(dirname(executable), 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')
const logs = []
const child = spawn(executable, ['--expose-internals', cli, '--profile', 'behavior', '--no-open', '--host', '127.0.0.1', '--port', '0'], {
  cwd: workspace, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' },
})
child.stdout.on('data', chunk => logs.push(String(chunk)))
child.stderr.on('data', chunk => logs.push(String(chunk)))

const result = { steps: [] }
const step = async (name, fn) => {
  try {
    const value = await fn()
    result.steps.push({ name, ...value })
    return value
  } catch (error) {
    result.steps.push({ name, error: String(error?.stack ?? error) })
    return undefined
  }
}
let baseUrl, cookie
const deadline = Date.now() + 60000
while (Date.now() < deadline) {
  const found = logs.join('').match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)
  if (found) {
    const entry = new URL(found[0])
    baseUrl = entry.origin
    try {
      const login = await fetch(found[0], { redirect: 'manual', signal: AbortSignal.timeout(1500) })
      cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
    } catch {}
    break
  }
  if (child.exitCode !== null) break
  await new Promise(resolve => setTimeout(resolve, 250))
}
const post = async (path, body, timeout = 25000) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: cookie ?? '' },
    body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(timeout),
  })
  const text = await response.text()
  let parsed
  try { parsed = JSON.parse(text) } catch { parsed = text }
  return { status: response.status, body: parsed }
}

if (baseUrl) {
  // Wait until the panel route answers (plugin ready).
  for (let i = 0; i < 80; i += 1) {
    try { const probe = await post('/guide/api/state', {}); if (probe.status < 500 && probe.status !== 401) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  const parent = await step('create-parent', async () => (await post('/probe-behavior/parent')).body)
  const sessionId = parent?.id
  result.sessionId = sessionId
  // Start-field command coverage uses its own parent so the main admission /
  // goal / settlement flow keeps its original guide count.
  const parent2 = await step('create-parent-2', async () => (await post('/probe-behavior/parent-extra')).body)
  const commandParentId = parent2?.id
  result.commandParentId = commandParentId
  if (commandParentId) {
    const before = (await post('/probe-behavior/stats', {})).body
    const startOnly = await step('start-command-only', async () => (
      await post('/guide/api/start', { sessionId: commandParentId, question: '/guide-mode discuss' })
    ).body)
    const after = (await post('/probe-behavior/stats', {})).body
    const childId = startOnly?.value?.childId
    const childEvents = childId
      ? await step('start-command-only-events', async () => (await post('/probe-behavior/session-events', { sessionId: childId })).body)
      : undefined
    const commandParentEvents = await step('start-command-parent-events', async () => (
      await post('/probe-behavior/session-events', { sessionId: commandParentId })
    ).body)
    result.startCommandOnly = { start: startOnly, childId, childEvents, parentEvents: commandParentEvents, modelCallsBefore: before?.modelCalls, modelCallsAfter: after?.modelCalls }

    const questionBefore = (await post('/probe-behavior/stats', {})).body
    const startQuestion = await step('start-command-question', async () => (
      await post('/guide/api/start', { sessionId: commandParentId, question: '/guide-mode discuss 请解释当前状态' })
    ).body)
    await new Promise(resolve => setTimeout(resolve, 1500))
    const questionAfter = (await post('/probe-behavior/stats', {})).body
    const questionChildId = startQuestion?.value?.childId
    const questionEvents = questionChildId
      ? await step('start-command-question-events', async () => (await post('/probe-behavior/session-events', { sessionId: questionChildId })).body)
      : undefined
    result.startCommandQuestion = { start: startQuestion, childId: questionChildId, childEvents: questionEvents, modelCallsBefore: questionBefore?.modelCalls, modelCallsAfter: questionAfter?.modelCalls }
  }
  if (sessionId) {
    await step('state-before', async () => (await post('/guide/api/state', { sessionId })).body)
    await step('start-raw', async () => (await post('/probe-behavior/start-raw', { sessionId })).body)
    const started = await step('panel-start', async () => (await post('/guide/api/start', { sessionId, question: 'PROBE_HOLD 我们现在在干什么' })).body)
    const childId = started?.value?.childId
    result.childId = childId
    await step('names', async () => (await post('/probe-behavior/names', {})).body)
    await step('guide-agent-tools', async () => (await post('/probe-behavior/agent-tools', { agentId: childId })).body)
    await step('guide-control-status', async () => (await post('/probe-behavior/tools', { agentId: childId, name: 'guide_control', arguments: { action: 'status' } })).body)
    await step('guide-brief-read', async () => (await post('/probe-behavior/tools', { agentId: childId, name: 'guide_brief', arguments: { action: 'read' } })).body)
    await step('guide-command-discuss', async () => (await post('/probe-behavior/command', { agentId: childId, line: '/guide-mode discuss' })).body)
    // The client slash source uses this scoped route for a live Enter gestalt;
    // prove it resolves the same child and executes the same handler.
    const clientCommandRoute = await step('client-command-route', async () => {
      const response = await post('/guide/api/command', { sessionId, childId, line: '/guide-mode discuss' })
      return { status: response.status, ...response.body }
    })
    result.clientCommandRoute = clientCommandRoute
    const clientSkillsRoute = await step('client-skills-route', async () => {
      const response = await post('/guide/api/skills', { sessionId, childId })
      return { status: response.status, ...response.body }
    })
    result.clientSkillsRoute = clientSkillsRoute
    // Composer takeover: the guide chat input's own prompt path must execute
    // a leading /guide-mode line at the pre-step boundary and must not spend
    // a model call on it. The child is still running here, so the queued
    // prompt is claimed at the next step boundary.
    const composerBefore = await step('composer-before', async () => ({
      events: (await post('/probe-behavior/session-events', { sessionId: childId })).body,
      stats: (await post('/probe-behavior/stats', {})).body,
    }))
    const composerPrompt = await step('composer-prompt', async () => {
      const response = await post('/probe-behavior/user-prompt', { childId, text: '/guide-mode discuss' }, 30000)
      return { status: response.status, ...response.body }
    })
    await step('composer-wait-idle', async () => (await post('/probe-behavior/wait-idle', { childId, timeoutMs: 26000 }, 30000)).body)
    const composerAfter = await step('composer-after', async () => ({
      events: (await post('/probe-behavior/session-events', { sessionId: childId })).body,
      stats: (await post('/probe-behavior/stats', {})).body,
    }))
    result.composerPrompt = composerPrompt
    result.composer = { before: composerBefore, after: composerAfter }
    await step('join-while-guides-run', async () => (await post('/probe-behavior/join', {}, 8000)).body)
    await step('tool-surface', async () => (await post('/probe-behavior/tool-surface', {})).body)
    await step('list-agents', async () => (await post('/probe-behavior/tools', { name: 'list_agents', arguments: {} })).body)
    const names = result.steps.find(item => item.name === 'names')?.names ?? {}
    const guideName = Object.values(names).find(item => item?.self && item.self !== 'lead')?.self
    result.guideName = guideName
    if (guideName) {
      await step('send-to-guide', async () => (await post('/probe-behavior/tools', { name: 'send_message', arguments: { agent: guideName, message: 'probe' } })).body)
      await step('interrupt-guide', async () => (await post('/probe-behavior/tools', { name: 'interrupt_agent', arguments: { agent: guideName } })).body)
    }

    // Fill the guidance cap (maxGuides=4): start-raw + panel-start + 2 more.
    for (let index = 0; index < 2; index += 1) {
      await step(`extra-guide-${index + 1}`, async () => (await post('/guide/api/start', { sessionId, question: `PROBE_HOLD extra ${index + 1}` })).body)
    }
    await step('fifth-guide-refused', async () => (await post('/guide/api/start', { sessionId, question: 'PROBE_HOLD fifth' })).body)
    // Bypass the panel: a raw fifth start distinguishes a real startActivation wrapper from panel-only enforcement.
    await step('raw-fifth-after-cap', async () => (await post('/probe-behavior/start-raw', { sessionId })).body)

    // Goal continuation must not wait for a running guidance child.
    await step('goal-start', async () => (await post('/probe-behavior/goal-start', {})).body)
    const roundDeadline = Date.now() + 8000
    let rounds = 0
    while (Date.now() < roundDeadline) {
      const stats = (await post('/probe-behavior/stats', {})).body
      rounds = stats?.rounds ?? 0
      if (rounds >= 2) break
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    result.steps.push({ name: 'goal-rounds-while-guide-runs', rounds })

    // Cold resume the guidance child, then check the parent conversation.
    await step('guide-idle', async () => (await post('/probe-behavior/wait-idle', { childId, timeoutMs: 22000 }, 26000)).body)
    // The user's real case: a thread that is cold after a restart. The native
    // prompt path resumes it; the pre-step takeover must still execute the
    // command without spending a model call.
    const coldComposerBefore = await step('cold-composer-before', async () => ({
      events: (await post('/probe-behavior/session-events', { sessionId: childId })).body,
      stats: (await post('/probe-behavior/stats', {})).body,
    }))
    const coldComposerPrompt = await step('cold-composer-prompt', async () => {
      const response = await post('/probe-behavior/user-prompt', { childId, text: '/guide-mode discuss' }, 30000)
      return { status: response.status, ...response.body }
    })
    await new Promise(resolve => setTimeout(resolve, 3000))
    const coldComposerAfter = await step('cold-composer-after', async () => ({
      events: (await post('/probe-behavior/session-events', { sessionId: childId })).body,
      stats: (await post('/probe-behavior/stats', {})).body,
    }))
    result.coldComposerPrompt = coldComposerPrompt
    result.coldComposer = { before: coldComposerBefore, after: coldComposerAfter }
    const before = (await post('/probe-behavior/stats', {})).body
    await step('cold-resume', async () => (await post('/probe-behavior/cold-resume', { childId }, 20000)).body)
    await new Promise(resolve => setTimeout(resolve, 3500))
    const after = (await post('/probe-behavior/stats', {})).body
    result.steps.push({
      name: 'settlement-after-cold-resume',
      settlementsBefore: before?.settlements?.length ?? 0,
      settlementsAfter: after?.settlements?.length ?? 0,
      guideSettlements: (after?.settlements ?? []).filter(item => item.sender === childId).length,
      rounds: after?.rounds ?? null,
    })

    // Control: an ordinary child with parent delivery must produce a notice.
    await step('ordinary-child', async () => (await post('/probe-behavior/ordinary-child', {}, 25000)).body)
    await new Promise(resolve => setTimeout(resolve, 2500))
    const control = (await post('/probe-behavior/stats', {})).body
    result.steps.push({
      name: 'settlement-control',
      ordinaryId: control?.ordinaryId ?? null,
      settlements: (control?.settlements ?? []).map(item => item.sender),
    })
    await step('state-during', async () => (await post('/guide/api/state', { sessionId })).body)
  }
}
if (baseUrl && result.childId) {
  const composerMode = process.env.GUIDE_BEHAVIOR_SOURCE ?? 'link'
  result.probeMode = composerMode
  const composerCount = (list, type, predicate = () => true) => (Array.isArray(list) ? list : [])
    .filter(event => event.type === type && predicate(event)).length

  const before = result.composer?.before
  const after = result.composer?.after
  result.composerSurface = {
    promptAccepted: result.composerPrompt?.ok === true,
    commandRunAdded: composerCount(after?.events?.events, 'command/run', event => event.name === 'guide-mode')
      > composerCount(before?.events?.events, 'command/run', event => event.name === 'guide-mode'),
    commandDoneAdded: composerCount(after?.events?.events, 'command/done')
      > composerCount(before?.events?.events, 'command/done'),
    modelCallsUnchanged: before?.stats?.modelCalls !== undefined
      && before.stats.modelCalls === after?.stats?.modelCalls,
  }
  result.composerSurfacePassed = Object.values(result.composerSurface).every(Boolean)
  // Link-mode profiles cannot resolve the preset's dynamic
  // `@deepseek-ai/dsh-session` import, so a guide-mode command always fails
  // there for a reason unrelated to this path. Only the packaged (tgz) shape
  // is a valid enforcement environment; link mode still records the result.
  if (composerMode !== 'link' && !result.composerSurfacePassed) process.exitCode = 1

  const coldBefore = result.coldComposer?.before
  const coldAfter = result.coldComposer?.after
  const coldEvents = Array.isArray(coldAfter?.events?.events) ? coldAfter.events.events : []
  const coldCommandDoneSeqs = coldEvents.filter(event => event.type === 'command/done').map(event => event.seq)
  const lastColdCommandDone = coldCommandDoneSeqs.length === 0 ? -1 : Math.max(...coldCommandDoneSeqs)
  result.coldComposerSurface = {
    promptAccepted: result.coldComposerPrompt?.ok === true,
    commandRunAdded: composerCount(coldAfter?.events?.events, 'command/run', event => event.name === 'guide-mode')
      > composerCount(coldBefore?.events?.events, 'command/run', event => event.name === 'guide-mode'),
    commandDoneAdded: composerCount(coldAfter?.events?.events, 'command/done')
      > composerCount(coldBefore?.events?.events, 'command/done'),
    // The parent goal may spend model calls concurrently; assert on the child
    // turn instead: no assistant message follows the command it just ran.
    commandOwnsTurn: lastColdCommandDone >= 0
      && !coldEvents.some(event => event.type === 'assistant/message' && event.seq > lastColdCommandDone),
  }
  result.coldComposerSurfacePassed = Object.values(result.coldComposerSurface).every(Boolean)
  if (composerMode !== 'link' && !result.coldComposerSurfacePassed) process.exitCode = 1

  result.clientCommandRoutePassed = result.clientCommandRoute?.status === 200
    && result.clientCommandRoute?.value?.kind === 'success'
  if (composerMode !== 'link' && !result.clientCommandRoutePassed) process.exitCode = 1

  result.clientSkillsRoutePassed = result.clientSkillsRoute?.status === 200
    && Array.isArray(result.clientSkillsRoute?.value?.skills)
  if (composerMode !== 'link' && !result.clientSkillsRoutePassed) process.exitCode = 1

  const startOnly = result.startCommandOnly
  const startQuestion = result.startCommandQuestion
  const eventList = value => (Array.isArray(value?.childEvents?.events) ? value.childEvents.events : [])
  const startOnlyEvents = eventList(startOnly)
  const startQuestionEvents = eventList(startQuestion)
  result.startCommandSurface = {
    commandOnlyCreated: typeof startOnly?.childId === 'string' && startOnly.childId !== '',
    commandOnlyExecuted: startOnly?.start?.value?.commandExecuted === true,
    commandOnlyRun: composerCount(startOnlyEvents, 'command/run', event => event.name === 'guide-mode') >= 1,
    commandOnlyDone: composerCount(startOnlyEvents, 'command/done') >= 1,
    commandOnlyNoModelCall: startOnly?.modelCallsBefore !== undefined
      && startOnly.modelCallsBefore === startOnly?.modelCallsAfter,
    commandOnlyParentUntouched: composerCount(startOnly?.parentEvents?.events, 'command/run') === 0,
  }
  result.startCommandQuestionSurface = {
    createdAt: typeof startQuestion?.childId === 'string' && startQuestion.childId !== '',
    executed: startQuestion?.start?.value?.commandExecuted === true,
    commandRun: composerCount(startQuestionEvents, 'command/run', event => event.name === 'guide-mode') >= 1,
    commandDone: composerCount(startQuestionEvents, 'command/done') >= 1,
    followUpDelivered: startQuestionEvents.some(event => event.type === 'user/message'
      && typeof event.text === 'string' && event.text.includes('请解释当前状态')),
    modelAnswered: startQuestionEvents.some(event => event.type === 'assistant/message'),
    modelCallAdded: startQuestion?.modelCallsBefore !== undefined
      && startQuestion.modelCallsAfter === startQuestion.modelCallsBefore + 1,
  }
  result.startCommandPassed = Object.values(result.startCommandSurface).every(Boolean)
    && Object.values(result.startCommandQuestionSurface).every(Boolean)
  if (composerMode !== 'link' && !result.startCommandPassed) process.exitCode = 1
}
writeFileSync(join(out, 'behavior-result.json'), `${JSON.stringify(result, null, 2)}\n`)
writeFileSync(join(out, 'host.log'), logs.join('').replace(/([?&]token=)[^\s"'<>]+/g, '$1[redacted]'))
child.kill('SIGTERM')
await Promise.race([new Promise(resolve => child.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 4000))])
if (child.exitCode === null) child.kill('SIGKILL')
console.log(JSON.stringify(result, null, 2))
