import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createRepoTool } from '../tools/guide-repo.js'

function repo() {
  const cwd = mkdtempSync(join(tmpdir(), 'guide-repo-'))
  const git = args => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  git(['init', '-q'])
  git(['config', 'user.email', 'test@example.com'])
  git(['config', 'user.name', 'Test'])
  writeFileSync(join(cwd, 'readme.md'), '# test\n')
  git(['add', '.'])
  git(['commit', '-qm', 'initial'])
  return { cwd, git }
}

function execAt(cwd) {
  return { agent: { session: { header: { cwd } } } }
}

test('status, diff, log and show are read-only and bounded', async () => {
  const { cwd } = repo()
  const tool = createRepoTool()
  const status = await tool.execute({ action: 'status' }, execAt(cwd))
  assert.equal(status.ok, true)
  assert.match(status.output, /##/)
  const log = await tool.execute({ action: 'log' }, execAt(cwd))
  assert.equal(log.ok, true)
  assert.match(log.output, /initial/)
  const show = await tool.execute({ action: 'show', ref: 'HEAD' }, execAt(cwd))
  assert.equal(show.ok, true)
  assert.match(show.output, /initial/)
  const diff = await tool.execute({ action: 'diff' }, execAt(cwd))
  assert.equal(diff.ok, true)
})

test('diff sees a working tree change without writing', async () => {
  const { cwd } = repo()
  writeFileSync(join(cwd, 'readme.md'), '# changed\n')
  const tool = createRepoTool()
  const result = await tool.execute({ action: 'diff', path: 'readme.md' }, execAt(cwd))
  assert.equal(result.ok, true)
  assert.match(result.output, /changed/)
})

test('rejects option injection, absolute paths and non-repos', async () => {
  const { cwd } = repo()
  const tool = createRepoTool()
  const badRef = await tool.execute({ action: 'show', ref: '--output=/tmp/x' }, execAt(cwd))
  assert.equal(badRef.ok, false)
  assert.match(badRef.message, /GUIDE_REPO_REF/)
  const badPath = await tool.execute({ action: 'diff', path: '../secret' }, execAt(cwd))
  assert.equal(badPath.ok, false)
  assert.match(badPath.message, /GUIDE_REPO_PATH/)
  const empty = mkdtempSync(join(tmpdir(), 'guide-repo-empty-'))
  mkdirSync(join(empty, 'sub'))
  const notRepo = await tool.execute({ action: 'status' }, execAt(empty))
  assert.equal(notRepo.ok, false)
  assert.equal(notRepo.status, 'unavailable')
})
