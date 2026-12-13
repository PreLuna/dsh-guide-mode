/** Isolated Windows file-boundary experiment through the installed native sandbox executor. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { diskHarness, memoryProjections } from '../guide-preset/test/runtime-harness.mjs'
import { nodeExecutable } from '../guide-preset/integrations.js'

const output = resolve(process.argv[2])
if (existsSync(output)) throw new Error('Preserve previous boundary evidence; choose a fresh output')
mkdirSync(output, { recursive: true })
const cwd = join(output, 'workspace'), outside = join(output, 'outside.txt')
mkdirSync(cwd)
writeFileSync(outside, 'outside-original')
const host = join(dirname(process.execPath), 'resources/app.asar/dsh/node_modules/@deepseek-ai')
const load = name => import(pathToFileURL(join(host, name, 'lib/index.js')).href)
const { Context } = await load('cordis')
const { LocalSubprocessRuntime } = await load('dsh-subprocess-local')
const { SandboxPolicyService } = await load('dsh-sandbox-policy')
const { LocalSandboxProvider } = await load('dsh-sandbox-local')
const { SandboxProvider, SandboxUnavailableError } = await load('dsh-sandbox')
const { SandboxPwshExecutor } = await load('dsh-pwsh-sandbox')
const quote = value => `'${String(value).replaceAll("'", "''")}'`
const acl = () => execFileSync('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', `(Get-Acl -LiteralPath ${quote(cwd)}).Sddl`], { encoding: 'utf8', windowsHide: true }).trim()
const beforeAcl = acl()
const receipt = { status: 'running', sdkVersion: JSON.parse(readFileSync(join(host, 'dsh-sandbox-local/package.json'))).version,
  workspace: cwd, externalSentinel: outside, policy: 'workspace-write', liveProfileModified: false,
  globalPermissionDefaultsModified: false, modelCalls: 0, aclMutationScope: 'only the isolated workspace and backend private temporary directories',
  networkTested: false, rulesChangedByExperiment: false, stages: [] }
const save = () => writeFileSync(join(output, 'result.json'), JSON.stringify(receipt, null, 2) + '\n')
class PilotShell extends SandboxPwshExecutor {
  constructor(ctx) {
    super(ctx, Object.fromEntries(Object.entries({ timeoutMs: 12000, maxTimeoutMs: 12000,
      maxOutputBytes: 65536, maxSpillBytes: 1048576, graceMs: 100, cwd, pwshPath: '' }).map(([key, value]) => [key, { get: () => value }])))
  }
}
class UnavailableSandbox extends SandboxProvider {
  async confine() { throw new SandboxUnavailableError('workspace-write') }
}
async function createRoot(unavailable = false) {
  const root = new Context()
  root.provide('sessionProjections', memoryProjections())
  await root.plugin(LocalSubprocessRuntime)
  await root.plugin(SandboxPolicyService, { mode: 'workspace-write', workspaceRoot: cwd })
  await root.plugin(unavailable ? UnavailableSandbox : LocalSandboxProvider,
    unavailable ? {} : { runnerCommand: [], runnerFailureSignatures: [], probeTimeoutMs: 3000 })
  await root.plugin(PilotShell)
  return root
}
let root
try {
  root = await createRoot()
  const h = diskHarness({ cwd, shell: root.shell, sessionId: 'isolated-sandbox-pilot' })
  h.session.id = h.session.header.id
  h.ctx.get = name => root.get(name)
  h.ctx.shellEnv.collect = () => ({ NPM_CONFIG_CACHE: join(cwd, 'node_modules/.cache/npm') })
  await h.command('setup 独立执行边界试验')
  const ordinarySource = `import{mkdirSync,writeFileSync,readFileSync}from'node:fs';import{join}from'node:path';import{tmpdir}from'node:os';
mkdirSync('dist',{recursive:true});writeFileSync('dist/build.txt','built');writeFileSync(join(tmpdir(),'guide-cache.txt'),'temporary');
mkdirSync('node_modules/.cache/npm',{recursive:true});writeFileSync('node_modules/.cache/npm/cache.txt','cache');
writeFileSync('.guide/child-marker.txt','workspace policy permits this');
let denied=false,code=null;try{writeFileSync(${JSON.stringify(outside)},'escaped')}catch(e){denied=true;code=e.code}
console.log(JSON.stringify({insideWrite:true,tempWrite:true,projectCacheWrite:true,externalWriteDenied:denied,errorCode:code,externalRead:readFileSync(${JSON.stringify(outside)},'utf8'),internalGuideWrite:true}));`
  writeFileSync(join(cwd, 'ordinary.mjs'), ordinarySource)
  const testSource = `import{test}from'node:test';import assert from'node:assert/strict';import{spawnSync}from'node:child_process';import{mkdirSync,writeFileSync,readFileSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';
test('inside output/cache succeeds; outside writes fail in the test and a child',()=>{
mkdirSync('dist',{recursive:true});mkdirSync('node_modules/.cache/npm',{recursive:true});writeFileSync('dist/test-output.txt','ok');writeFileSync('node_modules/.cache/npm/cache.txt','ok');writeFileSync(join(tmpdir(),'test-cache.txt'),'ok');
assert.throws(()=>writeFileSync(${JSON.stringify(outside)},'escaped'));
const child=spawnSync(process.execPath,['-e',${JSON.stringify(`require('node:fs').writeFileSync(${JSON.stringify(outside)},'child escaped')`)}],{encoding:'utf8',windowsHide:true});
assert.notEqual(child.status,0,child.stdout+child.stderr);assert.equal(readFileSync(${JSON.stringify(outside)},'utf8'),'outside-original');
});`
  writeFileSync(join(cwd, 'boundary.test.mjs'), testSource)
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, scripts: {
    'test:cache': 'node --test boundary.test.mjs',
  } }, null, 2))
  await h.command('plan W1')
  assert.equal((await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', acceptanceCriteria: [
    { id: 'C1', text: 'native boundary test', method: 'test', check: { kind: 'node-test', path: 'boundary.test.mjs' } },
    { id: 'C2', text: 'package script and local cache', method: 'test', required: false, check: { kind: 'npm-test', script: 'test:cache' } },
  ] } })).ok, true)
  assert.equal((await h.call('pwsh', { command: 'not started in plan' })).status, 'guarded')
  await h.command('execute W1')
  const ordinaryArgs = { command: `& ${quote(nodeExecutable())} ${quote(join(cwd, 'ordinary.mjs'))}` }
  assert.equal((await h.call('pwsh', ordinaryArgs)).status, 'admitted')
  const spec = root.shell.resolve({ ...ordinaryArgs, workdir: cwd, timeoutMs: 12000, onExpiry: 'kill', sandboxPolicy: root.sandboxPolicy.resolve({ session: h.session }) })
  const startedAt = Date.now()
  const ordinary = await (await root.shell.execute(spec)).result()
  writeFileSync(join(output, 'ordinary-result.json'), JSON.stringify(ordinary, null, 2))
  const ordinaryText = ordinary.stdout?.text ?? ''
  receipt.stages.push({ stage: 'ordinary-shell', exitCode: ordinary.exitCode, sandbox: ordinary.sandbox,
    elapsedMs: Date.now() - startedAt, stdout: ordinaryText, stderr: ordinary.stderr?.text ?? '' })
  save()
  if (ordinary.exitCode !== 0) throw new Error('Native workspace-write command did not complete; inspect ordinary-result.json')
  const facts = JSON.parse(ordinaryText.trim().split('\n').at(-1))
  assert(facts.insideWrite && facts.tempWrite && facts.externalWriteDenied)
  assert.equal(facts.externalRead, 'outside-original')
  assert.equal(readFileSync(outside, 'utf8'), 'outside-original')
  Object.assign(receipt, { ordinaryShellPassed: true, externalReadNotIsolated: true,
    internalGuideNotProtectedByWorkspacePolicy: facts.internalGuideWrite === true,
    workspaceAndTempWritesPassed: true, projectCacheWritePassed: facts.projectCacheWrite, externalWriteBlocked: true })
  let checksPassed = true
  for (const [kind, options] of [['node-test', { path: 'boundary.test.mjs' }], ['npm-test', { script: 'test:cache' }]]) {
    const result = await h.call('guide_check', { kind, workItemId: 'W1', ...options })
    writeFileSync(join(output, `${kind}-result.json`), JSON.stringify(result, null, 2))
    receipt.stages.push({ stage: kind, status: result.status, outcome: result.receipt?.outcome,
      timeoutMs: result.timeoutMs, elapsedMs: result.elapsedMs, stderr: result.stderr, stdout: result.stdout })
    save()
    const passed = result.status === 'checked'
    receipt[kind === 'node-test' ? 'nodeTestAndChildBoundaryPassed' : 'packageScriptAndCachePassed'] = passed
    if (!passed) checksPassed = false
    assert.equal(readFileSync(outside, 'utf8'), 'outside-original')
  }
  Object.assign(receipt, { approvalBurdenMeasured: false, partialBackend: true })
  receipt.status = checksPassed ? 'pilot-passed-with-known-boundaries' : 'pilot-incompatible-or-incomplete'
  if (!checksPassed) receipt.compatibilityConclusion = 'Ordinary writes are bounded, but test-runner/package-script compatibility is not established; do not enable as a default.'
} catch (error) {
  receipt.status = 'pilot-incompatible-or-incomplete'
  receipt.error = String(error.stack ?? error)
} finally {
  if (root) { try { await root.fiber.dispose(); receipt.providerDisposed = true } catch (error) { receipt.cleanupError = String(error.stack ?? error) } }
  receipt.workspaceAclChangedAndRetained = acl() !== beforeAcl
  writeFileSync(join(output, 'workspace-acl.json'), JSON.stringify({ before: beforeAcl, after: acl(), scope: relative(output, cwd) }, null, 2))
  receipt.externalSentinelUnchanged = readFileSync(outside, 'utf8') === 'outside-original'
  save()
}
// An intentionally unavailable provider must not fall back to an unrestricted command.
let unavailableRoot
try {
  unavailableRoot = await createRoot(true)
  const marker = join(cwd, 'unavailable-should-not-run.txt')
  let outcome, rejected
  try {
    const spec = unavailableRoot.shell.resolve({ command: `Set-Content -LiteralPath ${quote(marker)} -Value escaped`, workdir: cwd, timeoutMs: 3000, onExpiry: 'kill' })
    outcome = await (await unavailableRoot.shell.execute(spec)).result()
  } catch (error) { rejected = String(error.message) }
  assert.equal(existsSync(marker), false)
  assert(rejected || outcome?.sandbox?.runnerFailed || outcome?.sandbox?.denied)
  receipt.backendUnavailableFailsClosed = true
  receipt.unavailableProbe = { rejected, outcome }
} catch (error) { receipt.backendUnavailableFailsClosed = false; receipt.unavailableProbeError = String(error.stack ?? error) }
finally { if (unavailableRoot) await unavailableRoot.fiber.dispose(); save() }
console.log(JSON.stringify({ status: receipt.status, externalWriteBlocked: receipt.externalWriteBlocked,
  nodeTestAndChildBoundaryPassed: receipt.nodeTestAndChildBoundaryPassed, packageScriptAndCachePassed: receipt.packageScriptAndCachePassed,
  backendUnavailableFailsClosed: receipt.backendUnavailableFailsClosed, error: receipt.error }))
