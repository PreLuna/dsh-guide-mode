import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'
import { foldRuntime, initialRuntime } from '../runtime.js'
import {
  SNAPSHOT_DIR,
  SNAPSHOT_MAX_ENTRIES,
  SNAPSHOT_MAX_FILE_BYTES,
  SNAPSHOT_MAX_SESSION_BYTES,
  capture,
  list,
  preview,
  restore,
} from '../snapshot.js'

const SESSION = 'session-a'
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

function workspace(t, prefix = 'guide-snapshot-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  return cwd
}

function execFor(cwd, id = SESSION) {
  return { agent: { session: { header: { cwd, id } } } }
}

function harness(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'guide-snapshot-harness-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  return diskHarness({ cwd })
}

function rowsOf(cwd, sessionId = SESSION) {
  return list(cwd, { sessionId })
}

function entryFile(cwd, sessionId, id) {
  return join(cwd, SNAPSHOT_DIR, sessionId, `${id}.json`)
}

function entryJson(cwd, sessionId, id) {
  return JSON.parse(readFileSync(entryFile(cwd, sessionId, id), 'utf8'))
}

function rewriteEntry(cwd, sessionId, id, patch) {
  const dir = join(cwd, SNAPSHOT_DIR, sessionId)
  const entry = { ...JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8')), ...patch }
  writeFileSync(join(dir, `${entry.id}.json`), JSON.stringify(entry))
  if (entry.id !== id) rmSync(join(dir, `${id}.json`))
  return entry
}

function totalBytes(cwd, sessionId) {
  const dir = join(cwd, SNAPSHOT_DIR, sessionId)
  if (!existsSync(dir)) return 0
  return readdirSync(dir).filter(name => name.endsWith('.json'))
    .reduce((sum, name) => sum + statSync(join(dir, name)).size, 0)
}

test('capture records new and existing files as bounded JSON entries', async t => {
  const cwd = workspace(t)
  const exec = execFor(cwd)

  const created = capture(exec, { path: 'openspec/new.md', workItemId: 'W1', mode: 'plan', tool: 'write' })
  assert.equal(created.existed, false)
  assert.equal(created.hash, null)
  assert.equal(created.size, 0)
  assert.equal(created.path, 'openspec/new.md')
  assert.equal(created.sessionId, SESSION)
  assert.equal(created.workItemId, 'W1')
  assert.equal(created.mode, 'plan')
  assert.equal(created.tool, 'write')
  assert.match(created.id, /^[0-9a-f]{8}$/)

  const files = readdirSync(join(cwd, SNAPSHOT_DIR, SESSION))
  assert.deepEqual(files, [`${created.id}.json`])
  const raw = entryJson(cwd, SESSION, created.id)
  assert.equal(raw.schema, 1)
  assert.equal(raw.existed, false)
  assert.equal(raw.bytesBase64, undefined, 'new-file snapshots carry no bytes')
  assert.equal(raw.sessionId, SESSION)

  await delay(5)
  mkdirSync(join(cwd, '设计'), { recursive: true })
  writeFileSync(join(cwd, '设计', '说明.md'), 'hello 快照\n')
  const existing = capture(exec, { path: '设计/说明.md', workItemId: 'W1', mode: 'execute', tool: 'edit' })
  assert.equal(existing.existed, true)
  assert.equal(existing.path, '设计/说明.md', 'unicode path is preserved')
  const existingRaw = entryJson(cwd, SESSION, existing.id)
  assert.equal(Buffer.from(existingRaw.bytesBase64, 'base64').toString('utf8'), 'hello 快照\n')
  assert.equal(existingRaw.size, Buffer.byteLength('hello 快照\n'))
  assert.match(existingRaw.hash, /^sha256:[0-9a-f]{64}$/)

  // Windows separators normalize to the same workspace-relative POSIX path.
  await delay(5)
  const backslash = capture(exec, { path: '设计\\win.md' })
  assert.equal(backslash.path, '设计/win.md')

  const rows = rowsOf(cwd)
  assert.equal(rows.length, 3)
  assert.equal(rows[0].id, backslash.id, 'newest first')
  assert.equal(rows.some(row => row.bytesBase64 !== undefined), false, 'list never returns bytes')
  assert.deepEqual(rowsOf(cwd, 'session-b'), [])
  assert.equal(list(cwd, { sessionId: SESSION }).length, 3)
  assert.equal(list(cwd, { sessionId: SESSION, limit: 1 }).length, 1)
})

test('capture refuses escapes, protected roots, links, directories and oversized files', t => {
  const cwd = workspace(t)
  const exec = execFor(cwd)

  assert.throws(() => capture(exec, { path: '../escape.md' }), /GUIDE_SNAPSHOT_PATH/)
  assert.throws(() => capture(exec, { path: join(tmpdir(), `guide-snapshot-outside-${Date.now()}.md`) }), /GUIDE_SNAPSHOT_PATH/)
  assert.throws(() => capture(exec, { path: '' }), /GUIDE_SNAPSHOT_PATH/)
  assert.throws(() => capture(exec, { path: '.guide/PROJECT.md' }), /GUIDE_SNAPSHOT_PROTECTED/)
  assert.throws(() => capture(exec, { path: '.git/config' }), /GUIDE_SNAPSHOT_PROTECTED/)
  assert.throws(() => capture(exec, { path: 'OpenSpec/.GIT/config' }), /GUIDE_SNAPSHOT_PROTECTED/)

  mkdirSync(join(cwd, 'openspec', 'dir'), { recursive: true })
  assert.throws(() => capture(exec, { path: 'openspec/dir' }), /GUIDE_SNAPSHOT_NOT_FILE/)

  writeFileSync(join(cwd, 'boundary.bin'), Buffer.alloc(SNAPSHOT_MAX_FILE_BYTES, 'a'))
  assert.equal(capture(exec, { path: 'boundary.bin' }).size, SNAPSHOT_MAX_FILE_BYTES)
  writeFileSync(join(cwd, 'too-big.bin'), Buffer.alloc(SNAPSHOT_MAX_FILE_BYTES + 1, 'b'))
  assert.throws(() => capture(exec, { path: 'too-big.bin' }), /GUIDE_SNAPSHOT_TOO_LARGE/)

  const outside = mkdtempSync(join(tmpdir(), 'guide-snapshot-link-'))
  t.after(() => rmSync(outside, { recursive: true, force: true }))
  try {
    symlinkSync(outside, join(cwd, 'escape-link'), 'junction')
  } catch (error) {
    t.diagnostic(`directory links unavailable on this host: ${error.code ?? error.message}`)
    return
  }
  assert.throws(() => capture(exec, { path: 'escape-link/x.md' }), /GUIDE_SNAPSHOT_LINK/)
  t.diagnostic('directory links are available: escape refused')

  mkdirSync(join(cwd, 'inside', 'real'), { recursive: true })
  writeFileSync(join(cwd, 'inside', 'real', 'file.md'), 'inside')
  symlinkSync(join(cwd, 'inside', 'real'), join(cwd, 'inside-link'), 'junction')
  const linked = capture(exec, { path: 'inside-link/file.md' })
  assert.equal(linked.path, 'inside-link/file.md')
  assert.equal(linked.existed, true, 'links that stay inside the workspace are allowed')
})

test('capture prunes to the entry and byte bounds per session', async t => {
  const cwd = workspace(t)
  const exec = execFor(cwd, 'session-prune')
  for (let index = 0; index < SNAPSHOT_MAX_ENTRIES + 1; index += 1) {
    capture(exec, { path: `new-${index}.md`, workItemId: 'W1', mode: 'plan', tool: 'write' })
    // Distinct mtimes make "oldest first" deterministic instead of tie-broken.
    await delay(2)
  }
  const rows = rowsOf(cwd, 'session-prune')
  assert.equal(rows.length, SNAPSHOT_MAX_ENTRIES)
  assert.equal(rows.some(row => row.path === 'new-0.md'), false, 'oldest entry was pruned')
  assert.equal(rows.some(row => row.path === `new-${SNAPSHOT_MAX_ENTRIES}.md`), true)

  const byteSession = 'session-bytes'
  const byteExec = execFor(cwd, byteSession)
  for (let index = 0; index < 24; index += 1) {
    const name = `big-${index}.bin`
    writeFileSync(join(cwd, name), Buffer.alloc(300 * 1024, 'x'))
    capture(byteExec, { path: name })
  }
  assert(totalBytes(cwd, byteSession) <= SNAPSHOT_MAX_SESSION_BYTES)
  assert(rowsOf(cwd, byteSession).length < 24, 'byte-bound pruning removed oldest entries')
})

test('preview is read-only; restore and delete undo real files and fail closed on corrupt or ambiguous ids', t => {
  const cwd = workspace(t)
  const exec = execFor(cwd)
  mkdirSync(join(cwd, 'app'), { recursive: true })

  writeFileSync(join(cwd, 'app/main.js'), 'v1')
  const v1 = capture(exec, { path: 'app/main.js' })
  writeFileSync(join(cwd, 'app/main.js'), 'v2')

  const beforeFiles = readdirSync(join(cwd, SNAPSHOT_DIR, SESSION)).sort()
  const info = preview(v1.id, cwd)
  assert.equal(info.action, 'restore')
  assert.equal(info.target, 'app/main.js')
  assert.equal(info.confirmToken, v1.id)
  assert.equal(info.changedSinceSnapshot, true)
  assert.notEqual(info.currentHash, info.snapshotHash)
  assert.match(info.summary, /覆盖/)
  assert.equal(readFileSync(join(cwd, 'app/main.js'), 'utf8'), 'v2', 'preview must not write')
  assert.deepEqual(readdirSync(join(cwd, SNAPSHOT_DIR, SESSION)).sort(), beforeFiles, 'preview must not touch snapshot entries')

  const restored = restore(v1.id, cwd)
  assert.equal(restored.action, 'restore')
  assert.equal(readFileSync(join(cwd, 'app/main.js'), 'utf8'), 'v1')
  assert.equal(preview(v1.id, cwd).changedSinceSnapshot, false)
  assert.equal(preview(v1.id, cwd).currentState, 'file')

  const created = capture(exec, { path: 'app/new.js' })
  writeFileSync(join(cwd, 'app/new.js'), 'brand new')
  const deletion = preview(created.id, cwd)
  assert.equal(deletion.action, 'delete')
  assert.match(deletion.summary, /删除/)
  assert.equal(restore(created.id, cwd).action, 'delete')
  assert.equal(existsSync(join(cwd, 'app/new.js')), false)
  assert.equal(restore(created.id, cwd).removed, false, 'delete undo is idempotent')

  const later = capture(exec, { path: 'app/later.js' })
  mkdirSync(join(cwd, 'app/later.js'))
  assert.throws(() => restore(later.id, cwd), /GUIDE_SNAPSHOT_DIRECTORY/)

  rewriteEntry(cwd, SESSION, v1.id, { bytesBase64: Buffer.from('tampered').toString('base64') })
  assert.throws(() => restore(v1.id, cwd), /GUIDE_SNAPSHOT_CORRUPT/)

  rewriteEntry(cwd, SESSION, later.id, { path: '../escape.md' })
  assert.throws(() => preview(later.id, cwd), /GUIDE_SNAPSHOT_PATH/)

  const ambA = capture(exec, { path: 'amb-a.js' })
  const ambB = capture(exec, { path: 'amb-b.js' })
  rewriteEntry(cwd, SESSION, ambA.id, { id: 'deadbeef' })
  rewriteEntry(cwd, SESSION, ambB.id, { id: 'deadc0de' })
  assert.throws(() => preview('dead', cwd), /GUIDE_SNAPSHOT_AMBIGUOUS/)
  assert.equal(preview('deadbeef', cwd).id, 'deadbeef', 'exact id wins over the shared prefix')
  assert.equal(preview('deadbe', cwd).id, 'deadbeef', 'a unique prefix is accepted')
  assert.throws(() => preview('ffffffff', cwd), /GUIDE_SNAPSHOT_NOT_FOUND/)
  assert.throws(() => preview('', cwd), /GUIDE_SNAPSHOT_ID/)
})

test('guard captures before admitted write/edit only and denies the write when capture fails', async t => {
  const h = harness(t)
  await h.command('setup 快照守卫')
  assert.equal((await h.call('write', { file_path: 'openspec/x.md' })).status, 'guarded', 'discuss write is denied before snapshotting')
  assert.deepEqual(rowsOf(h.cwd, 'runtime-test'), [])

  await h.command('plan W1')
  const first = await h.call('write', { file_path: 'openspec/x.md' })
  assert.equal(first.status, 'admitted', JSON.stringify(first))
  let rows = rowsOf(h.cwd, 'runtime-test')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].existed, false)
  assert.equal(rows[0].path, 'openspec/x.md')
  assert.equal(rows[0].tool, 'write')
  assert.equal(rows[0].mode, 'plan')
  assert.equal(rows[0].workItemId, 'W1')

  mkdirSync(join(h.cwd, 'openspec'), { recursive: true })
  writeFileSync(join(h.cwd, 'openspec/x.md'), 'v1')
  assert.equal((await h.call('edit', { file_path: 'openspec/x.md' })).status, 'admitted')
  rows = rowsOf(h.cwd, 'runtime-test')
  assert.equal(rows.length, 2)
  const editEntry = rows.find(row => row.tool === 'edit')
  assert(editEntry, 'edit produced a snapshot')
  assert.equal(Buffer.from(entryJson(h.cwd, 'runtime-test', editEntry.id).bytesBase64, 'base64').toString('utf8'), 'v1')

  assert.equal((await h.call('write', { file_path: 'app.js' })).status, 'guarded', 'plan still forbids code writes')
  assert.equal(rowsOf(h.cwd, 'runtime-test').length, 2, 'denied writes are not snapshotted')
  assert.match((await h.call('apply_patch', { file_path: 'app.js' })).message, /PATCH_UNSUPPORTED/)
  assert.equal(rowsOf(h.cwd, 'runtime-test').length, 2, 'apply_patch is never snapshotted')

  await h.command('execute W1')
  assert.equal((await h.call('write', { file_path: 'app.js' })).status, 'admitted')
  rows = rowsOf(h.cwd, 'runtime-test')
  assert.equal(rows.length, 3)
  assert.equal(rows[0].path, 'app.js')
  assert.equal(rows[0].existed, false)
  assert.equal((await h.call('pwsh', { command: 'echo hi' })).status, 'admitted')
  assert.equal(rowsOf(h.cwd, 'runtime-test').length, 3, 'shell is not snapshotted')

  writeFileSync(join(h.cwd, 'openspec/big.md'), Buffer.alloc(SNAPSHOT_MAX_FILE_BYTES + 1, 'z'))
  const oversized = await h.call('edit', { file_path: 'openspec/big.md' })
  assert.equal(oversized.status, 'guarded')
  assert.match(oversized.message, /^GUIDE_SNAPSHOT_TOO_LARGE:/)
  assert.equal(rowsOf(h.cwd, 'runtime-test').length, 3, 'oversized write is denied without a snapshot')
})

test('snapshot infrastructure failure fails closed and denies the write', async t => {
  const h = harness(t)
  await h.command('setup 快照失败')
  await h.command('plan W1')
  writeFileSync(join(h.cwd, '.guide', 'snapshots'), 'not a directory')
  const denied = await h.call('write', { file_path: 'openspec/y.md' })
  assert.equal(denied.status, 'guarded')
  assert.match(denied.message, /^GUIDE_SNAPSHOT_(?:IO|FAILED):/)
})

test('undo command previews without writing, restores/deletes, and keeps mode/grant/budget', async t => {
  const h = harness(t)
  await h.command('setup 撤销命令')
  await h.command('plan W1')
  assert.equal((await h.call('write', { file_path: 'openspec/x.md' })).status, 'admitted')
  mkdirSync(join(h.cwd, 'openspec'), { recursive: true })
  writeFileSync(join(h.cwd, 'openspec/x.md'), 'one')
  assert.equal((await h.call('edit', { file_path: 'openspec/x.md' })).status, 'admitted')
  writeFileSync(join(h.cwd, 'openspec/x.md'), 'two')

  // Simulate a non-zero budget so "undo does not reset the failure budget" is testable.
  await h.deps.runtime.record(h.exec, state => ({ ...state, failures: { ...state.failures, W1: 2 } }))
  const grantBefore = structuredClone(h.state().grant)
  const failuresBefore = structuredClone(h.state().failures)
  assert.deepEqual(failuresBefore, { W1: 2 })
  const countBefore = rowsOf(h.cwd, 'runtime-test').length
  const listed = await h.command('undo')
  assert.equal(listed.kind, 'success')
  assert.match(listed.text, /仅预览/)
  assert.match(listed.text, /不改变模式、授权和失败预算/)
  assert.equal(readFileSync(join(h.cwd, 'openspec/x.md'), 'utf8'), 'two', 'undo preview must not write')
  assert.equal(rowsOf(h.cwd, 'runtime-test').length, countBefore)

  const editId = rowsOf(h.cwd, 'runtime-test').find(row => row.tool === 'edit').id
  const undone = await h.command(`undo ${editId}`)
  assert.equal(undone.kind, 'success', JSON.stringify(undone))
  assert.match(undone.text, /已撤销/)
  assert.match(undone.text, /覆盖/)
  assert.equal(readFileSync(join(h.cwd, 'openspec/x.md'), 'utf8'), 'one')
  assert.equal(h.state().mode, 'plan')
  assert.deepEqual(h.state().grant, grantBefore)
  assert.deepEqual(h.state().failures, failuresBefore)
  assert.equal(h.state().lastUndo.id, editId)
  assert.equal(h.state().lastUndo.action, 'restore')
  assert.equal(h.state().lastUndo.path, 'openspec/x.md')

  const createdId = rowsOf(h.cwd, 'runtime-test').find(row => row.existed === false).id
  const deleted = await h.command(`undo ${createdId}`)
  assert.equal(deleted.kind, 'success')
  assert.equal(existsSync(join(h.cwd, 'openspec/x.md')), false)
  assert.equal(h.state().lastUndo.id, createdId)
  assert.equal(h.state().lastUndo.action, 'delete')
  const replay = h.session.events.reduce(foldRuntime, initialRuntime(h.session.header))
  assert.equal(replay.lastUndo.id, createdId, 'lastUndo survives event replay')
  assert.equal(initialRuntime({ id: 'x' }).lastUndo, null)

  const wrong = await h.command('undo ffffffff')
  assert.equal(wrong.kind, 'error')
  assert.match(wrong.text, /GUIDE_SNAPSHOT_NOT_FOUND/)
  const usage = await h.command(`undo ${editId} extra`)
  assert.equal(usage.kind, 'error')
  assert.match(usage.text, /用法/)

  writeFileSync(join(h.cwd, 'openspec/amb-a.md'), 'a')
  assert.equal((await h.call('edit', { file_path: 'openspec/amb-a.md' })).status, 'admitted')
  writeFileSync(join(h.cwd, 'openspec/amb-b.md'), 'b')
  assert.equal((await h.call('edit', { file_path: 'openspec/amb-b.md' })).status, 'admitted')
  const ambRows = rowsOf(h.cwd, 'runtime-test').filter(row => /amb-[ab]\.md$/.test(row.path))
  assert.equal(ambRows.length, 2)
  rewriteEntry(h.cwd, 'runtime-test', ambRows[0].id, { id: 'feedbeef' })
  rewriteEntry(h.cwd, 'runtime-test', ambRows[1].id, { id: 'feedc0de' })
  const ambiguous = await h.command('undo feed')
  assert.equal(ambiguous.kind, 'error')
  assert.match(ambiguous.text, /GUIDE_SNAPSHOT_AMBIGUOUS/)
  assert.equal((await h.command('undo feedbeef')).kind, 'success')

  writeFileSync(join(h.cwd, 'openspec/y.md'), 'y1')
  assert.equal((await h.call('edit', { file_path: 'openspec/y.md' })).status, 'admitted')
  const yId = rowsOf(h.cwd, 'runtime-test').find(row => row.path === 'openspec/y.md').id
  await h.command('pause')
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().grant, null)
  writeFileSync(join(h.cwd, 'openspec/y.md'), 'y2')
  const inDiscuss = await h.command(`undo ${yId}`)
  assert.equal(inDiscuss.kind, 'success', JSON.stringify(inDiscuss))
  assert.equal(readFileSync(join(h.cwd, 'openspec/y.md'), 'utf8'), 'y1')
  assert.equal(h.state().mode, 'discuss', 'undo does not change the mode')
  assert.equal(h.state().paused, true)
  assert.equal(h.state().grant, null, 'undo does not create or change a grant')
  assert.equal(h.state().lastUndo.id, yId)
})

test('guide_control status renders the latest undo summary without dropping existing fields', async t => {
  const h = harness(t)
  await h.command('setup 撤销摘要')
  await h.command('plan W1')
  assert.equal((await h.call('write', { file_path: 'openspec/z.md' })).status, 'admitted')
  mkdirSync(join(h.cwd, 'openspec'), { recursive: true })
  writeFileSync(join(h.cwd, 'openspec/z.md'), 'first')
  assert.equal((await h.call('edit', { file_path: 'openspec/z.md' })).status, 'admitted')
  const editId = rowsOf(h.cwd, 'runtime-test').find(row => row.tool === 'edit').id
  assert.equal((await h.command(`undo ${editId}`)).kind, 'success')

  const status = await h.call('guide_control', { action: 'status' })
  assert.equal(status.ok, true)
  assert.equal(status.lastUndo.id, editId)
  assert(Array.isArray(status.permissions) && status.permissions.length > 0, 'permission matrix summary is kept')
  assert.equal(typeof status.currentState.execution.mode, 'string')
  const rendered = h.tools.get('guide_control').output.render({ action: 'status' }, status)
  const text = rendered.map(block => block.text).join('\n')
  assert.match(text, /最近撤销/)
  assert.match(text, /权限分层/)
  assert.match(text, /最新状态/)
})
