import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, lstatSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { diskHarness } from './runtime-harness.mjs'

const shell = { resolve: value => value, async execute(spec) {
  return { result: () => new Promise((resolve, reject) => {
    const child = spawn('pwsh', ['-NoProfile', '-Command', spec.command], { cwd: spec.workdir, windowsHide: true })
    let stdout = '', stderr = ''
    child.stdout.on('data', bytes => stdout += bytes); child.stderr.on('data', bytes => stderr += bytes)
    child.on('error', reject); child.on('exit', exitCode => resolve({ exitCode, stdout: { text: stdout }, stderr: { text: stderr } }))
  }) }
} }
const fingerprint = root => {
  const rows = []
  function walk(dir) { for (const name of readdirSync(dir).sort()) {
    const file = join(dir, name), stat = lstatSync(file)
    if (stat.isDirectory()) walk(file)
    else rows.push([relative(root, file), stat.isSymbolicLink() ? 'link' : createHash('sha256').update(readFileSync(file)).digest('hex')])
  } }
  walk(root); return JSON.stringify(rows)
}
function repository() {
  const cwd = mkdtempSync(join(tmpdir(), 'guide-probe-git-'))
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' })
  const git = args => execFileSync('git', args, { cwd, env, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git(['init', '-q'])
  writeFileSync(join(cwd, 'file.txt'), 'before\n')
  writeFileSync(join(cwd, '.gitattributes'), '*.txt diff=hostile filter=hostile\n')
  git(['add', 'file.txt', '.gitattributes'])
  writeFileSync(join(cwd, 'file.txt'), 'after\n')
  return { cwd, git }
}

test('project facts need no grant or brief and never execute declared scripts or claim a detected project runtime', async () => {
  let executed = false
  const h = diskHarness({ shell: { execute() { executed = true; throw new Error('must not run') } } })
  writeFileSync(join(h.cwd, 'package.json'), JSON.stringify({ name: 'probe', engines: { node: '>=20' }, scripts: { test: 'do not execute' } }))
  const before = fingerprint(h.cwd), result = await h.call('guide_probe', { kind: 'project' })
  assert.equal(result.status, 'observed')
  assert.equal(result.project.manifest.declaredEngines.node, '>=20')
  assert(result.project.hostRuntime.scope.includes('not a measurement'))
  assert.equal(result.evidenceRole, 'diagnostic-only')
  assert.equal(result.persisted, false)
  assert.equal(executed, false)
  assert.equal(existsSync(join(h.cwd, '.guide')), false)
  assert.equal(fingerprint(h.cwd), before)
  assert.equal(h.state().grant, null)
  assert.equal((await h.call('write', { file_path: 'oops' })).status, 'guarded')
})

test('free commands, environment, invalid combinations and parent repository discovery are rejected', async () => {
  const h = diskHarness()
  for (const args of [{ kind: 'project', command: 'echo bad' }, { kind: 'project', path: '..' },
    { kind: 'changes', view: 'summary', path: '..' }, { kind: 'changes', view: 'diff' },
    { kind: 'changes', view: 'anything' }, { kind: 'changes', env: { GIT_DIR: 'elsewhere' } }]) {
    assert.equal((await h.call('guide_probe', args)).status, 'unavailable')
  }
  const { cwd } = repository(); mkdirSync(join(cwd, 'nested'))
  const nested = diskHarness({ cwd: join(cwd, 'nested'), shell })
  assert.equal((await nested.call('guide_probe', { kind: 'changes' })).status, 'not-git-root')
})

test('Git probes disable external handlers and inherited routing/trace variables without modifying worktree or index', async () => {
  const { cwd, git } = repository(), h = diskHarness({ cwd, shell })
  const marker = join(cwd, 'handler-ran'), hook = join(cwd, 'handler.mjs')
  writeFileSync(hook, `import{writeFileSync}from'node:fs';writeFileSync(${JSON.stringify(marker)},'bad')\n`)
  const command = `"${process.execPath.replaceAll('\\', '/')}" "${hook.replaceAll('\\', '/')}"`
  git(['config', 'core.fsmonitor', command]); git(['config', 'diff.external', command]); git(['config', 'diff.hostile.textconv', command])
  git(['config', 'filter.hostile.clean', command]); git(['config', 'filter.hostile.process', command]); git(['config', 'filter.hostile.required', 'true'])
  const saved = Object.fromEntries(['GIT_DIR', 'GIT_TRACE', 'GIT_EXTERNAL_DIFF'].map(key => [key, process.env[key]]))
  process.env.GIT_DIR = join(cwd, 'wrong-repository')
  process.env.GIT_TRACE = join(cwd, 'unexpected-trace')
  process.env.GIT_EXTERNAL_DIFF = command
  const before = fingerprint(cwd)
  try {
    const status = await h.call('guide_probe', { kind: 'changes' })
    assert.equal(status.status, 'observed', JSON.stringify(status))
    assert(status.entries.some(entry => entry.path === 'file.txt'))
    const diff = await h.call('guide_probe', { kind: 'changes', view: 'diff', path: 'file.txt' })
    assert.equal(diff.status, 'observed', JSON.stringify(diff))
    assert.equal(diff.disabledContentFilters, 1)
    assert(diff.diff.includes('-before') && diff.diff.includes('+after'))
    const staged = await h.call('guide_probe', { kind: 'changes', view: 'diff', stage: 'index', path: 'file.txt' })
    assert.equal(staged.status, 'observed', JSON.stringify(staged))
    assert.equal(existsSync(marker), false)
    assert.equal(fingerprint(cwd), before)
    assert.equal(h.state().receipts.length, 0)
    assert.equal(h.state().grant, null)
  } finally { for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value }
})

test('diff rejects escaping paths, directories, Git internals and junction targets', async () => {
  const { cwd } = repository(), h = diskHarness({ cwd, shell })
  mkdirSync(join(cwd, 'directory'))
  const outside = mkdtempSync(join(tmpdir(), 'guide-probe-outside-'))
  symlinkSync(outside, join(cwd, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  for (const path of ['../outside.txt', cwd, 'directory', '.git/config', 'linked/file.txt', 'bad\npath']) {
    const result = await h.call('guide_probe', { kind: 'changes', view: 'diff', path })
    assert.equal(result.status, 'unavailable', JSON.stringify(result))
  }
})

test('unsupported manifests and excessive output stay explicit rather than becoming successful verification', async () => {
  const h = diskHarness()
  writeFileSync(join(h.cwd, 'package.json'), 'not json')
  assert.equal((await h.call('guide_probe', { kind: 'project' })).status, 'unavailable')
  writeFileSync(join(h.cwd, 'package.json'), JSON.stringify({ scripts: 'not a script map' }))
  assert.equal((await h.call('guide_probe', { kind: 'project' })).status, 'unavailable')
  const { cwd } = repository()
  const scripted = diskHarness({ cwd, shell: { resolve: value => value, async execute(spec) {
    const configQuery = spec.command.includes('--get-regexp')
    return { result: async () => ({ exitCode: configQuery ? 1 : 0, stdout: { text: spec.command.includes('--version') ? 'git version 2.49.0' : spec.command.includes('rev-parse') ? cwd : configQuery ? '' : ' M file.txt\0'.repeat(5000) }, stderr: { text: '' } }) }
  } } })
  const result = await scripted.call('guide_probe', { kind: 'changes' })
  assert.equal(result.status, 'partial')
  assert.equal(result.incomplete, true)
  assert(result.entries.length <= 100)
  assert.equal(scripted.state().receipts.length, 0)
})
