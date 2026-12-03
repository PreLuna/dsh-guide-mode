/**
 * 历史 harness（0.2.1-rc.3）：从源码/安装路径挂载旧 SDK 做冒烟，回执里写死旧宿主版本。
 * 0.2.2-rc.5 起未再维护，不参与 npm test；现行验证用 `scripts/validation/behavior-host.mjs`
 * 与 `scripts/validation/probe-host.mjs`。保留仅作历史追溯。
 *
 * Installed SDK smoke check. Uses real Session, projection, commands and tool registries; no model calls.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'

const [profileArg, outputArg, packageArg] = process.argv.slice(2)
const profileDir = resolve(profileArg), output = resolve(outputArg)
mkdirSync(output, { recursive: true })
const resultPath = join(output, 'result.json')
const hostRoot = join(dirname(process.execPath), 'resources/app.asar/dsh')
const load = name => import(pathToFileURL(join(hostRoot, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href)
const { Context, Service } = await load('cordis')
const boot = await load('dsh-app-boot')
const root = new Context()
let sourceResolution
try {
  const installAnchor = join(hostRoot, 'node_modules/@deepseek-ai/dsh/package.json')
  const profile = boot.loadProfileDirectory('dsh', profileDir, installAnchor)
  const resolution = await boot.createRuntimeResolution({ installAnchor, profile, home: dirname(dirname(profileDir)) })
  await root.plugin(boot.PluginPackages, { resolution })
  const { Session } = await load('dsh-session')
  const { default: Projection } = await load('dsh-session-projection')
  const { default: Prompt } = await load('dsh-system-prompt')
  const { default: Tools } = await load('dsh-tools')
  const { default: Commands } = await load('dsh-commands')
  await root.plugin(Prompt)
  await root.plugin(Projection)
  await root.plugin(Tools, { mode: 'native', maxParallelSubCalls: 10 })
  await root.plugin(Commands)
  // An optional source package exercises pending changes without installing them.
  const packageDir = packageArg ? resolve(packageArg) : join(profileDir, 'node_modules/@local/dsh-guide-preset')
  const { createRequire, registerHooks } = await import('node:module')
  const hostRequire = createRequire(pathToFileURL(join(hostRoot, 'package.json')))
  const installedPresetRequire = createRequire(pathToFileURL(join(profileDir, 'node_modules/@local/dsh-guide-preset/package.json')))
  if (packageArg) {
    // Native imports from an uninstalled source tree use the installed host SDK.
    const sourcePrefix = pathToFileURL(packageDir + '/').href
    sourceResolution = registerHooks({ resolve(specifier, context, nextResolve) {
      if (context.parentURL?.startsWith(sourcePrefix) && specifier.startsWith('@deepseek-ai/')) {
        return nextResolve(pathToFileURL(hostRequire.resolve(specifier)).href, context)
      }
      if (context.parentURL?.startsWith(sourcePrefix) && ['@fission-ai/openspec', 'dsh-bmad-method'].includes(specifier)) {
        return { url: pathToFileURL(installedPresetRequire.resolve(specifier)).href, shortCircuit: true }
      }
      return nextResolve(specifier, context)
    } })
  }
  writeFileSync(join(output, 'native-loader.js'), readFileSync(hostRequire.resolve('@deepseek-ai/cordis-plugin-loader'), 'utf8'))
  const presetPatch = boot.loadOverlayPatches('dsh', join(packageDir, 'cordis.patch.yml'))
  const presetRows = presetPatch[0].insert.find(row => row.id === 'preset-guide').config.plugins
  assert(!presetRows.some(row => ['delegation', 'planning', 'tool-jobs', 'tool-schedule', 'tool-todo', 'tool-goal', 'present'].includes(row.id)))
  const skillRow = presetRows.find(row => row.id === 'guide-openspec-skills')
  assert(skillRow)
  const { interpolate } = await import(pathToFileURL(hostRequire.resolve('@deepseek-ai/cordis-plugin-loader')).href)
  const skillConfig = interpolate(root.extend({ baseUrl: pathToFileURL(join(profileDir, 'package.json')).href }), skillRow.config)
  assert(existsSync(join(skillConfig.bundledSkillDir, 'openspec-propose/SKILL.md')))
  const { FileSystemSkillProvider } = await load('dsh-skill-filesystem')
  const skillSignal = new AbortController()
  const openspecProvider = new FileSystemSkillProvider(root,
    { signal: skillSignal.signal, invalidate() {} }, { ...skillConfig, watch: false })
  const openCatalog = await openspecProvider.list({ cwd: output })
  const openCandidates = Array.isArray(openCatalog) ? openCatalog : openCatalog.candidates
  assert.equal(openCandidates.length, 6)
  const openCandidate = openCandidates.find(item => item.name === 'openspec-propose')
  assert(openCandidate)
  assert((await openspecProvider.get(openCandidate, {})).content.includes('guide_openspec'))
  await openspecProvider.dispose()
  const presetModule = await import(pathToFileURL(join(packageDir, 'index.js')).href)
  const workspace = join(output, 'workspace'); mkdirSync(workspace)
  const hash = bytes => createHash('sha256').update(bytes).digest('hex')
  const fs = {
    async resolve(file, options) { return { targetKey: resolve(options.cwd, file) } },
    async stat(target) { return existsSync(target.targetKey) ? { type: 'file', version: hash(readFileSync(target.targetKey)) } : undefined },
    async readText(target) { return readFile(target.targetKey, 'utf8') },
    async readBytes(target) { return readFile(target.targetKey) },
    async writeText(target, text, expected) {
      if (expected.kind === 'replaceIfVersion' && hash(readFileSync(target.targetKey)) !== expected.version) throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' })
      mkdirSync(dirname(target.targetKey), { recursive: true }); writeFileSync(target.targetKey, text)
    },
  }
  const session = Session.create('guide-native-test', [], { id: 'guide-native-test', cwd: workspace, createdAt: Date.now(), version: 4, isSeeded: false })
  const followups = []
  const agent = { id: session.id, session, ctx: root, followup(message) { followups.push(message) } }
  root.provide('fs', fs)
  root.provide('skills', { async list() { return [] } })
  class TestShellEnv extends Service {
    constructor(ctx) { super(ctx, 'shellEnv') }
    collect() { return {} }
  }
  await root.plugin(TestShellEnv)
  root.provide('shell', { resolve(value) { return value }, async execute(spec) { return { result: () => new Promise((settle, reject) => {
      const child = spawn('pwsh', ['-NoProfile', '-Command', spec.command], { cwd: spec.workdir, windowsHide: true })
      let stdout = '', stderr = ''; child.stdout.on('data', bytes => stdout += bytes); child.stderr.on('data', bytes => stderr += bytes)
      child.on('error', reject); child.on('exit', exitCode => settle({ exitCode, stdout: { text: stdout }, stderr: { text: stderr } }))
    }) } } })
  // Mount through Cordis so undeclared service access fails just as it does in DSH.
  await root.plugin(presetModule, {})
  const definitions = new Map([...root.tools.view(agent).visible].filter(([name]) => name.startsWith('guide_')))
  const signal = new AbortController().signal
  const exec = { agent, signal }
  const command = async text => {
    const result = await root.commands.execute(agent, text, [], signal)
    assert.equal(result.result.kind, 'success', JSON.stringify(result))
    return result
  }
  assert.equal(definitions.size, 9)
  const diagnostic = await definitions.get('guide_probe').execute({ kind: 'project' }, exec)
  assert.equal(diagnostic.status, 'observed', JSON.stringify(diagnostic))
  assert.equal(diagnostic.persisted, false)
  assert.equal(existsSync(join(workspace, '.guide')), false)
  const init = await definitions.get('guide_brief').execute({ action: 'init' }, exec)
  assert.equal(init.status, 'error')
  await command('/guide-mode setup 验证真实宿主服务')
  const beforeViews = readFileSync(join(workspace, '.guide/PROJECT.md'), 'utf8')
  const overview = await definitions.get('guide_brief').execute({ action: 'read', view: 'overview' }, exec)
  const handoff = await definitions.get('guide_prepare').execute({ action: 'handoff', workItemId: 'W1' }, exec)
  assert(overview.overview)
  assert.equal(handoff.authorizationTransferred, false)
  assert.equal(handoff.persisted, false)
  assert.equal(readFileSync(join(workspace, '.guide/PROJECT.md'), 'utf8'), beforeViews)
  if (packageArg) {
    const full = await definitions.get('guide_brief').execute({ action: 'read' }, exec)
    const alias = await definitions.get('guide_brief').execute({ action: 'refresh' }, exec)
    for (const result of [overview, full, alias, handoff]) {
      assert(result.readReport.computedAt)
      assert.equal(result.readReport.receiptHistoryChecked, false)
      assert.equal(result.readReport.recordedEvidenceCheckedAt, null)
    }
    const samples = { overview: definitions.get('guide_brief').output.render({}, overview),
      full: definitions.get('guide_brief').output.render({}, full), handoff: handoff.task }
    assert(samples.overview[0].text.includes('不证明从未执行'))
    assert(samples.full[0].text.includes('本次未写回核查时间或观察覆盖'))
    assert.equal(readFileSync(join(workspace, '.guide/PROJECT.md'), 'utf8'), beforeViews)
    writeFileSync(join(output, 'read-samples.json'), JSON.stringify(samples, null, 2))
  }
  await command('/guide-mode plan W1')
  const nativeCommand = await command('/guide-mode plan W1 为求和函数建立 OpenSpec 规划')
  assert.match(nativeCommand.result.text, /附带任务已/)
  assert.equal(followups.length, 1)
  assert.equal(followups[0].source.kind, 'user')
  assert.equal(followups[0].content[0].text, '为求和函数建立 OpenSpec 规划')
  assert.match(root.tools.guardReason({ ...exec, name: 'pwsh', arguments: { command: 'echo forbidden' } }), /GUIDE_AUTH_REQUIRED/)
  const doctor = await definitions.get('guide_openspec').execute({ action: 'doctor' }, exec)
  assert.equal(doctor.ok, true, JSON.stringify(doctor)); assert.match(doctor.stdout, /2\.2\.0/)
  const initialize = await definitions.get('guide_openspec').execute({ action: 'init', workItemId: 'W1' }, exec)
  assert.equal(initialize.ok, true, JSON.stringify(initialize))
  const create = await definitions.get('guide_openspec').execute({ action: 'create', change: 'native-probe', workItemId: 'W1' }, exec)
  assert.equal(create.ok, true, JSON.stringify(create))
  await command('/guide-mode execute W1')
  writeFileSync(join(workspace, 'pass.test.mjs'), "import assert from 'node:assert/strict'; assert.equal(2+3,5)\n")
  writeFileSync(join(workspace, 'fail.test.mjs'), "throw new Error('deliberate later failure')\n")
  const standards = await definitions.get('guide_update').execute({ action: 'revise_work_item', payload: { id: 'W1', acceptanceCriteria: [
    { id: 'C1', text: '实际通过功能测试', method: 'test', check: { kind: 'node-test', path: 'pass.test.mjs' } },
    { id: 'C2', text: '用户审阅结果', method: 'review' },
    { id: 'C3', text: '可选的失败探针', method: 'test', required: false, check: { kind: 'node-test', path: 'fail.test.mjs' } },
  ] } }, exec)
  assert.equal(standards.ok, true, JSON.stringify(standards))
  await command('/guide-mode execute W1')
  const passed = await definitions.get('guide_check').execute({ kind: 'node-test', workItemId: 'W1', path: 'pass.test.mjs' }, exec)
  assert.equal(passed.ok, true, JSON.stringify(passed))
  if (packageArg) assert(passed.currentState, 'source-engine check must expose fresh state')
  if (passed.currentState) {
    assert.equal(passed.effects.projectWrite, 'recorded')
    assert.equal(passed.effects.projectVersion, passed.currentState.project.version)
    assert.equal(passed.currentState.lastCheck.outcome, 'passed')
  }
  assert.equal((await definitions.get('guide_verify').execute({ workItemId: 'W1' }, exec)).status, 'needs-evidence')
  await command('/guide-mode accept W1 C2')
  const verifyArgs = { workItemId: 'W1', change: 'native-probe' }
  const verification = await definitions.get('guide_verify').execute(verifyArgs, exec)
  assert.equal(verification.status, 'passed', JSON.stringify(verification))
  if (passed.currentState) {
    assert.equal(verification.effects.projectWrite, 'recorded')
    assert.equal(verification.effects.runtimeWrite, 'recorded')
    assert.equal(verification.currentState.project.workItem.status, 'verified')
    const status = await definitions.get('guide_control').execute({ action: 'status' }, exec)
    assert.equal(status.currentState.project.version, verification.currentState.project.version)
    const samples = Object.fromEntries([['guide_check', passed], ['guide_verify', verification], ['guide_control', status]]
      .map(([name, value]) => [name, definitions.get(name).output.render({}, value)]))
    assert(samples.guide_check[0].text.includes('项目记录 已写入'))
    assert(samples.guide_verify[0].text.includes('验收 passed'))
    writeFileSync(join(output, 'feedback-samples.json'), JSON.stringify(samples, null, 2))
  }
  class TestSessionQuery extends Service {
    constructor(ctx) { super(ctx, 'sessionQuery') }
    async readSession(id) {
      assert.equal(id, session.id)
      const events = JSON.parse(JSON.stringify(session.snapshotEvents()))
      Session.create(session.id, events, session.header)
      return { session: session.header, events, inheritedEventCount: 0 }
    }
  }
  await root.plugin(TestSessionQuery)
  const readerSession = Session.create('native-receipt-reader', [], { ...session.header, id: 'native-receipt-reader' })
  const readerAgent = { id: readerSession.id, session: readerSession, ctx: root }
  assert.equal((await root.commands.execute(readerAgent, '/guide-mode plan W1', [], signal)).result.kind, 'success')
  const reused = await definitions.get('guide_verify').execute({ workItemId: 'W1' }, { agent: readerAgent, signal })
  assert.equal(reused.status, 'passed', JSON.stringify(reused))
  const failed = await definitions.get('guide_check').execute({ kind: 'node-test', workItemId: 'W1', path: 'fail.test.mjs' }, exec)
  assert.equal(failed.status, 'failed', JSON.stringify(failed))
  assert.equal((await definitions.get('guide_verify').execute(verifyArgs, exec)).ok, false)
  const archive = await definitions.get('guide_openspec').execute({ action: 'archive', workItemId: 'W1', change: 'native-probe' }, exec)
  assert.match(archive.message, /ARCHIVE_UNVERIFIED/)
  await command('/guide-mode pause')
  const { RUNTIME_KEY } = await import(pathToFileURL(join(packageDir, 'runtime.js')).href)
  const current = root.sessionProjections.stateOf(session, RUNTIME_KEY)
  assert.equal(current.paused, true)
  // Persist and restore the native event envelope, rather than using an in-memory WeakMap.
  writeFileSync(join(output, 'events.json'), JSON.stringify(session.snapshotEvents()))
  const restored = Session.create(session.id, JSON.parse(readFileSync(join(output, 'events.json'), 'utf8')), session.header)
  assert.equal(root.sessionProjections.stateOf(restored, RUNTIME_KEY).paused, true)
  const bmadRoot = join(profileDir, 'node_modules/dsh-bmad-method')
  const bmad = await import(pathToFileURL(join(bmadRoot, 'lib/bmad.js')).href)
  const bmadHome = join(output, 'bmad-method')
  const bootstrap = await bmad.ensureInstalled({ bmadHome, language: '简体中文', outputFolder: '_bmad-output' })
  assert.equal(bootstrap.installed, true, JSON.stringify(bootstrap))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = output
  await command('/guide-mode plan W1')
  const bmadConfig = await definitions.get('guide_prepare').execute({ action: 'context', resource: 'config', workItemId: 'W1' }, exec)
  assert.equal(bmadConfig.ok, true, JSON.stringify(bmadConfig))
  const bmadWorkflow = await definitions.get('guide_prepare').execute({ action: 'context', resource: 'workflow', skillName: 'bmad-prd', workItemId: 'W1' }, exec)
  assert.equal(bmadWorkflow.ok, true, JSON.stringify(bmadWorkflow))
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  const { BmadSkillProvider, bundledSkillsDir } = await import(pathToFileURL(join(bmadRoot, 'lib/skills.js')).href)
  const provider = new BmadSkillProvider({ logger: { warn() {} } }, {}, { skillDir: bundledSkillsDir(), getBmadHome: () => bmadHome })
  const catalog = await provider.list({ cwd: workspace })
  const selected = catalog.candidates.find(item => item.name === 'bmad-prd')
  assert(selected)
  assert((await provider.get(selected, { cwd: workspace })).content.length > 100)
  const summary = { status: 'passed', host: 'DSH 0.2.1-rc.3 / Cordis 4.0.5',
    sourcePackage: packageArg ? packageDir : null, presetVersion: JSON.parse(readFileSync(join(packageDir, 'package.json'))).version,
    freshStateAndWriteEffects: Boolean(passed.currentState),
    diagnosticWithoutGrant: true, readOnlyOverviewAndHandoff: true,
    nativeServices: ['Session', 'sessionProjections', 'commands', 'tools schema/guard', 'Cordis Service dependency enforcement'], toolCount: definitions.size,
    commandTaskSubmitted: true,
    schema: 2, modelToolContract: 2, componentContract: 1, perCriterionAcceptance: true, manualCannotReplaceTests: true,
    crossSessionReceiptQuery: true, unsupportedPresetToolsRemoved: true,
    openspecVersion: doctor.stdout.trim(), openspecSkills: openCandidates.length, nativeSkillConfig: true,
    openspecInitAndCreate: true, nativeEventRestore: true, actualTestAndReceipt: true, laterFailureInvalidates: true,
    bmadSkills: catalog.candidates.length, bmadBootstrap: bootstrap.installed, bmadConfigAndWorkflow: true,
    shell: 'PowerShell capture adapter; full GUI/sandbox/LLM acceptance remains a user restart test', externalModelCalls: 0, liveProfileModified: false }
  writeFileSync(resultPath, JSON.stringify(summary, null, 2))
} catch (error) {
  writeFileSync(resultPath, JSON.stringify({ status: 'failed', error: String(error.stack ?? error) }, null, 2))
  throw error
} finally { await root.fiber.dispose(); sourceResolution?.deregister() }
