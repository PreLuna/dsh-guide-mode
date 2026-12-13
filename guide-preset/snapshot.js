/**
 * Pre-write file snapshots and user-only undo (W2 C3 compensation).
 *
 * PURE NODE: only `node:*` imports, no `@deepseek-ai/*` and no `ctx.fs`. The
 * tool guard is synchronous, so capture/list/preview/restore are synchronous
 * too; a snapshot failure must be able to deny the write in the same tick.
 *
 * Boundaries are deliberate:
 * - snapshots live under `<cwd>/.guide/snapshots/<sessionId>/` (host-managed,
 *   gitignored; the model cannot reach them because `.guide/` is protected);
 * - only `write`/`edit` in a human-authorized plan/execute turn are captured;
 * - `.guide/`/`.git/`, paths outside the workspace and links escaping the
 *   workspace are refused (defense in depth on top of the guard);
 * - one file ≤ 512 KiB, at most 40 entries and 8 MiB per session, oldest
 *   entries pruned;
 * - undo only touches files, never mode/grant/failure budget, and never
 *   pretends to be an authorization.
 */

import { createHash, randomBytes } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'

export const SNAPSHOT_SCHEMA = 1
export const SNAPSHOT_DIR = '.guide/snapshots'
export const SNAPSHOT_MAX_FILE_BYTES = 512 * 1024
export const SNAPSHOT_MAX_ENTRIES = 40
export const SNAPSHOT_MAX_SESSION_BYTES = 8 * 1024 * 1024

/** Fail-closed snapshot error with a stable `GUIDE_SNAPSHOT_*` code. */
export function snapshotError(code, message) {
  const error = new Error(`${code}: ${message}`)
  error.code = code
  return error
}

function wrapIo(context, error) {
  const code = error?.code
  if (typeof code === 'string' && code.startsWith('GUIDE_SNAPSHOT_')) return error
  return snapshotError('GUIDE_SNAPSHOT_IO', `${context}：${error?.message ?? String(error)}`)
}

function digestBytes(bytes) {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

/** Same containment rule as guard.within; kept local to avoid an import cycle. */
function within(root, target) {
  const path = relative(resolve(root), resolve(target))
  return path === '' || path !== '..'
    && !path.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`)
    && !isAbsolute(path)
}

function cwdOf(execLike) {
  const cwd = execLike?.agent?.session?.header?.cwd
  if (typeof cwd !== 'string' || cwd.trim() === '') {
    throw snapshotError('GUIDE_SNAPSHOT_CONTEXT', '缺少会话工作目录，无法记录写前快照')
  }
  return resolve(cwd)
}

function sessionIdOf(execLike) {
  const id = execLike?.agent?.session?.header?.id
  if (typeof id !== 'string' || id.trim() === '') {
    throw snapshotError('GUIDE_SNAPSHOT_SESSION', '缺少会话 id，无法隔离写前快照')
  }
  return id
}

function workspaceCwd(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw snapshotError('GUIDE_SNAPSHOT_CONTEXT', '缺少工作区目录，无法使用写前快照')
  }
  return resolve(value)
}

function realCwdOf(cwd) {
  try {
    return realpathSync(cwd)
  } catch (error) {
    throw snapshotError('GUIDE_SNAPSHOT_PATH', `无法核实工作区路径：${error?.message ?? String(error)}`)
  }
}

function protectedSegments(relativePath) {
  return relativePath.replaceAll('\\', '/').toLowerCase().split('/').filter(Boolean)
}

function assertNotProtected(relativePath) {
  if (protectedSegments(relativePath).some(segment => segment === '.guide' || segment === '.git')) {
    throw snapshotError('GUIDE_SNAPSHOT_PROTECTED', '写前快照不覆盖 .guide/ 或 .git/ 内部路径')
  }
}

/**
 * Resolve one target against the workspace and re-check every boundary.
 * Returns `{ absolute, relativePath, realCwd }`.
 */
function resolveTarget(cwd, raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw snapshotError('GUIDE_SNAPSHOT_PATH', '写入目标不能为空')
  }
  const absolute = resolve(cwd, raw)
  if (!within(cwd, absolute)) {
    throw snapshotError('GUIDE_SNAPSHOT_PATH', '写入目标必须位于当前工作区')
  }
  const relativePath = relative(cwd, absolute).replaceAll('\\', '/')
  if (relativePath === '') {
    throw snapshotError('GUIDE_SNAPSHOT_PATH', '写入目标不能是工作区根目录')
  }
  assertNotProtected(relativePath)
  const realCwd = realCwdOf(cwd)

  // Walk up to the nearest existing ancestor (the target may be a new file),
  // then verify its real location. A link escaping the workspace fails closed,
  // including a dangling link whose destination cannot be verified.
  let probe = absolute
  for (;;) {
    let info
    try {
      info = lstatSync(probe)
    } catch {
      info = undefined
    }
    if (info) {
      let real
      try {
        real = realpathSync(probe)
      } catch {
        throw snapshotError('GUIDE_SNAPSHOT_LINK', `写入路径 ${relativePath} 是链接，且无法核实其真实位置`)
      }
      if (!within(realCwd, real)) {
        throw snapshotError('GUIDE_SNAPSHOT_LINK', `写入路径 ${relativePath} 通过链接越过工作区`)
      }
      const realRelative = relative(realCwd, real).replaceAll('\\', '/')
      if (realRelative !== '') assertNotProtected(realRelative)
      return { absolute, relativePath, realCwd }
    }
    const parent = dirname(probe)
    if (parent === probe) {
      throw snapshotError('GUIDE_SNAPSHOT_PATH', `无法核实写入路径 ${relativePath}`)
    }
    probe = parent
  }
}

function sessionDirectory(cwd, sessionId) {
  const safe = String(sessionId).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80)
  if (safe === '' || safe === '.' || safe === '..') {
    throw snapshotError('GUIDE_SNAPSHOT_SESSION', '会话 id 不能用于快照目录')
  }
  return join(cwd, '.guide', 'snapshots', safe)
}

function nullable(value) {
  return typeof value === 'string' && value !== '' ? value : null
}

function entryPath(dir, id) {
  return join(dir, `${id}.json`)
}

function newEntryId(dir) {
  try {
    mkdirSync(dir, { recursive: true })
  } catch (error) {
    throw wrapIo('无法创建快照目录', error)
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = randomBytes(4).toString('hex')
    if (!existsSync(entryPath(dir, id))) return id
  }
  throw snapshotError('GUIDE_SNAPSHOT_IO', '无法分配快照 id')
}

function writeEntry(dir, entry) {
  const file = entryPath(dir, entry.id)
  const temp = join(dir, `.${entry.id}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`)
  try {
    writeFileSync(temp, JSON.stringify(entry))
    renameSync(temp, file)
  } catch (error) {
    try {
      rmSync(temp, { force: true })
    } catch {
      // A leftover temp file is ignored by every reader (only `*.json` counts).
    }
    throw wrapIo(`无法写入快照 ${entry.id}`, error)
  }
}

function validEntry(entry, id) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false
  if (entry.schema !== SNAPSHOT_SCHEMA || entry.id !== id) return false
  if (typeof entry.at !== 'string' || !Number.isFinite(Date.parse(entry.at))) return false
  if (typeof entry.sessionId !== 'string' || typeof entry.path !== 'string' || entry.path === '') return false
  if (typeof entry.existed !== 'boolean') return false
  if (entry.existed && !(typeof entry.bytesBase64 === 'string' && typeof entry.hash === 'string'
    && Number.isInteger(entry.size) && entry.size >= 0)) return false
  return true
}

/** Read every `*.json` entry in one session directory; corrupt rows are flagged. */
function readEntries(dir) {
  let names
  try {
    names = readdirSync(dir)
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw wrapIo('无法读取快照目录', error)
  }
  const rows = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const file = join(dir, name)
    const id = name.slice(0, -'.json'.length)
    let info
    try {
      info = lstatSync(file)
    } catch {
      continue
    }
    if (!info.isFile()) continue
    let entry
    try {
      entry = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      rows.push({ file, id, bytes: info.size, corrupt: true })
      continue
    }
    if (!validEntry(entry, id)) {
      rows.push({ file, id, bytes: info.size, corrupt: true })
      continue
    }
    rows.push({ file, id, entry, bytes: info.size })
  }
  return rows
}

function scanWorkspace(cwd) {
  const root = join(cwd, '.guide', 'snapshots')
  let children
  try {
    children = readdirSync(root)
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw wrapIo('无法读取快照根目录', error)
  }
  const rows = []
  for (const child of children) {
    const dir = join(root, child)
    let info
    try {
      info = lstatSync(dir)
    } catch {
      continue
    }
    if (!info.isDirectory()) continue
    for (const row of readEntries(dir)) rows.push(row)
  }
  return rows
}

function publicEntry(entry) {
  return {
    id: entry.id,
    at: entry.at,
    sessionId: entry.sessionId,
    workItemId: entry.workItemId ?? null,
    mode: entry.mode ?? null,
    tool: entry.tool ?? null,
    path: entry.path,
    existed: entry.existed,
    hash: entry.hash ?? null,
    size: entry.size ?? 0,
  }
}

/**
 * Keep one session bounded: at most 40 entries and 8 MiB, oldest pruned first.
 * Uses file metadata only so a capture never re-parses every stored payload.
 */
function pruneSession(dir) {
  let names
  try {
    names = readdirSync(dir)
  } catch (error) {
    if (error?.code === 'ENOENT') return
    throw wrapIo('无法读取快照目录', error)
  }
  const rows = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const file = join(dir, name)
    let info
    try {
      info = lstatSync(file)
    } catch {
      continue
    }
    if (!info.isFile()) continue
    rows.push({ file, name, bytes: info.size, mtime: info.mtimeMs })
  }
  rows.sort((left, right) => left.mtime - right.mtime || left.name.localeCompare(right.name))
  let count = rows.length
  let bytes = rows.reduce((total, row) => total + row.bytes, 0)
  for (const row of rows) {
    if (count <= SNAPSHOT_MAX_ENTRIES && bytes <= SNAPSHOT_MAX_SESSION_BYTES) break
    try {
      unlinkSync(row.file)
      count -= 1
      bytes -= row.bytes
    } catch (error) {
      throw wrapIo('无法清理过期快照', error)
    }
  }
}

/**
 * Capture the pre-write state of one target path.
 *
 * @param {{agent?: {session?: {header?: {cwd?: string, id?: string}}}}} execLike tool execution snapshot.
 * @param {{path: string, workItemId?: string, mode?: string, tool?: string}} options
 * @returns {object} public entry metadata (never the bytes themselves).
 */
export function capture(execLike, options = {}) {
  const cwd = cwdOf(execLike)
  const sessionId = sessionIdOf(execLike)
  const target = resolveTarget(cwd, options.path)

  let info
  try {
    info = statSync(target.absolute, { throwIfNoEntry: false })
  } catch (error) {
    throw wrapIo(`无法读取写入目标 ${target.relativePath}`, error)
  }
  let existed = false
  let bytes = null
  if (info) {
    if (info.isDirectory()) {
      throw snapshotError('GUIDE_SNAPSHOT_NOT_FILE', `写入目标 ${target.relativePath} 是目录，无法记录写前快照`)
    }
    if (!info.isFile()) {
      throw snapshotError('GUIDE_SNAPSHOT_NOT_FILE', `写入目标 ${target.relativePath} 不是普通文件，无法记录写前快照`)
    }
    if (info.size > SNAPSHOT_MAX_FILE_BYTES) {
      throw snapshotError('GUIDE_SNAPSHOT_TOO_LARGE', `文件 ${target.relativePath} 为 ${info.size} 字节，超过 ${SNAPSHOT_MAX_FILE_BYTES / 1024} KiB 单文件上限；写前快照无法完成，本次写入已拒绝`)
    }
    try {
      bytes = readFileSync(target.absolute)
    } catch (error) {
      throw wrapIo(`无法读取写入目标 ${target.relativePath}`, error)
    }
    if (bytes.length > SNAPSHOT_MAX_FILE_BYTES) {
      throw snapshotError('GUIDE_SNAPSHOT_TOO_LARGE', `文件 ${target.relativePath} 超过 ${SNAPSHOT_MAX_FILE_BYTES / 1024} KiB 单文件上限；写前快照无法完成，本次写入已拒绝`)
    }
    existed = true
  }

  const dir = sessionDirectory(cwd, sessionId)
  const id = newEntryId(dir)
  const entry = {
    schema: SNAPSHOT_SCHEMA,
    id,
    at: new Date().toISOString(),
    sessionId,
    workItemId: nullable(options.workItemId),
    mode: nullable(options.mode),
    tool: nullable(options.tool),
    path: target.relativePath,
    existed,
    ...(existed ? { bytesBase64: bytes.toString('base64') } : {}),
    hash: existed ? digestBytes(bytes) : null,
    size: existed ? bytes.length : 0,
  }
  writeEntry(dir, entry)
  pruneSession(dir)
  return publicEntry(entry)
}

/**
 * List snapshot entries in one workspace, newest first.
 *
 * @param {string} cwd workspace root.
 * @param {{sessionId?: string, limit?: number}} [options]
 */
export function list(cwd, options = {}) {
  const rows = scanWorkspace(workspaceCwd(cwd)).filter(row => !row.corrupt)
  const sessionId = typeof options.sessionId === 'string' && options.sessionId !== '' ? options.sessionId : null
  const filtered = sessionId ? rows.filter(row => row.entry.sessionId === sessionId) : rows
  filtered.sort((left, right) => right.entry.at.localeCompare(left.entry.at)
    || right.entry.id.localeCompare(left.entry.id))
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : filtered.length
  return filtered.slice(0, limit).map(row => publicEntry(row.entry))
}

/** Find one entry by exact id or unique prefix; ambiguous/unknown ids fail closed. */
function findEntry(cwd, requested) {
  if (typeof requested !== 'string' || requested.trim() === '') {
    throw snapshotError('GUIDE_SNAPSHOT_ID', '需要快照 id；先发送 /guide-mode undo 预览')
  }
  const needle = requested.trim().toLowerCase()
  const rows = scanWorkspace(cwd)
  const exact = rows.find(row => !row.corrupt && row.entry.id.toLowerCase() === needle)
  if (exact) return exact.entry
  const corrupt = rows.filter(row => row.corrupt && row.id.toLowerCase().startsWith(needle))
  if (corrupt.length) {
    throw snapshotError('GUIDE_SNAPSHOT_CORRUPT', `快照 ${corrupt[0].id} 记录损坏，不能撤销`)
  }
  const matches = rows.filter(row => !row.corrupt && row.entry.id.toLowerCase().startsWith(needle))
  if (matches.length === 0) {
    throw snapshotError('GUIDE_SNAPSHOT_NOT_FOUND', `当前工作区没有快照 ${requested.trim()}；先发送 /guide-mode undo 预览`)
  }
  if (matches.length > 1) {
    throw snapshotError('GUIDE_SNAPSHOT_AMBIGUOUS', `快照 id ${requested.trim()} 匹配 ${matches.length} 条记录，请给出更长的唯一前缀`)
  }
  return matches[0].entry
}

function currentFileState(target) {
  let info
  try {
    info = statSync(target.absolute, { throwIfNoEntry: false })
  } catch (error) {
    throw wrapIo(`无法读取当前文件 ${target.relativePath}`, error)
  }
  if (!info) return { state: 'missing', hash: null }
  if (info.isDirectory()) return { state: 'directory', hash: null }
  if (!info.isFile()) return { state: 'other', hash: null }
  if (info.size > SNAPSHOT_MAX_FILE_BYTES) return { state: 'large', hash: null }
  try {
    return { state: 'file', hash: digestBytes(readFileSync(target.absolute)) }
  } catch {
    return { state: 'unreadable', hash: null }
  }
}

function previewSummary(entry, action, current, changed) {
  const head = `#${entry.id} ${entry.at} ${entry.path}`
  if (action === 'delete') {
    return current.state === 'missing'
      ? `${head}：撤销会删除快照后新建的文件；该文件当前已不存在，撤销是空操作。`
      : `${head}：撤销会删除快照之后新建的文件，当前内容会丢失。`
  }
  if (current.state === 'missing') return `${head}：撤销会把文件重建为写入前内容。`
  if (changed) return `${head}：撤销会用写入前快照覆盖当前文件（快照后内容已变化，当前内容会丢失）。`
  return `${head}：撤销不会改变当前内容（与写入前快照一致）。`
}

/**
 * Read-only preview of one undo action.
 *
 * @param {string} requested exact id or unique prefix.
 * @param {string} cwd workspace root.
 */
export function preview(requested, cwd) {
  const space = workspaceCwd(cwd)
  const entry = findEntry(space, requested)
  const target = resolveTarget(space, entry.path)
  const current = currentFileState(target)
  const action = entry.existed ? 'restore' : 'delete'
  const changedSinceSnapshot = entry.existed
    ? current.state !== 'file' || current.hash !== entry.hash
    : current.state !== 'missing'
  return {
    id: entry.id,
    at: entry.at,
    sessionId: entry.sessionId,
    workItemId: entry.workItemId ?? null,
    mode: entry.mode ?? null,
    tool: entry.tool ?? null,
    path: entry.path,
    action,
    target: entry.path,
    currentState: current.state,
    currentHash: current.hash,
    snapshotHash: entry.hash ?? null,
    snapshotSize: entry.size ?? 0,
    changedSinceSnapshot,
    confirmToken: entry.id,
    summary: previewSummary(entry, action, current, changedSinceSnapshot),
  }
}

function decodedEntryBytes(entry) {
  const bytes = Buffer.from(entry.bytesBase64 ?? '', 'base64')
  if (bytes.length !== entry.size || bytes.length > SNAPSHOT_MAX_FILE_BYTES || digestBytes(bytes) !== entry.hash) {
    throw snapshotError('GUIDE_SNAPSHOT_CORRUPT', `快照 ${entry.id} 的内容校验失败，不能撤销`)
  }
  return bytes
}

/**
 * Restore one snapshot: write the original bytes back, or delete the file that
 * did not exist at capture time. The snapshot entry is kept (undo is repeatable).
 *
 * @param {string} requested exact id or unique prefix.
 * @param {string} cwd workspace root.
 */
export function restore(requested, cwd) {
  const space = workspaceCwd(cwd)
  const entry = findEntry(space, requested)
  const target = resolveTarget(space, entry.path)
  let info
  try {
    info = statSync(target.absolute, { throwIfNoEntry: false })
  } catch (error) {
    throw wrapIo(`无法读取撤销目标 ${target.relativePath}`, error)
  }
  if (info?.isDirectory()) {
    throw snapshotError('GUIDE_SNAPSHOT_DIRECTORY', `撤销目标 ${target.relativePath} 现在是目录，不能用快照覆盖或删除`)
  }
  if (!entry.existed) {
    if (info) {
      try {
        unlinkSync(target.absolute)
      } catch (error) {
        throw wrapIo(`无法删除 ${target.relativePath}`, error)
      }
    }
    return { ok: true, id: entry.id, action: 'delete', path: entry.path, removed: Boolean(info), at: new Date().toISOString() }
  }
  const bytes = decodedEntryBytes(entry)
  let writeTarget = target.absolute
  let link
  try {
    link = lstatSync(writeTarget)
  } catch {
    link = undefined
  }
  if (link?.isSymbolicLink()) {
    try {
      writeTarget = realpathSync(writeTarget)
    } catch (error) {
      throw snapshotError('GUIDE_SNAPSHOT_LINK', `撤销目标 ${target.relativePath} 是链接，且无法核实其真实位置`)
    }
    if (!within(target.realCwd, writeTarget)) {
      throw snapshotError('GUIDE_SNAPSHOT_LINK', `撤销目标 ${target.relativePath} 通过链接越过工作区`)
    }
  }
  try {
    mkdirSync(dirname(writeTarget), { recursive: true })
  } catch (error) {
    throw wrapIo(`无法准备 ${target.relativePath} 的父目录`, error)
  }
  const temp = join(dirname(writeTarget), `.${basename(writeTarget)}.guide-snapshot-${process.pid}-${randomBytes(3).toString('hex')}.tmp`)
  try {
    writeFileSync(temp, bytes)
    renameSync(temp, writeTarget)
  } catch (error) {
    try {
      rmSync(temp, { force: true })
    } catch {
      // Best effort; the rename is the operation that matters.
    }
    throw wrapIo(`无法恢复 ${target.relativePath}`, error)
  }
  return { ok: true, id: entry.id, action: 'restore', path: entry.path, restoredBytes: bytes.length, at: new Date().toISOString() }
}

/** One-line model/log rendering of the runtime `lastUndo` fact; '' when absent. */
export function renderLastUndo(lastUndo) {
  if (!lastUndo || typeof lastUndo !== 'object') return ''
  const action = lastUndo.action === 'delete' ? '删除快照后新建的文件'
    : lastUndo.action === 'restore' ? '恢复写入前内容' : '撤销文件'
  const at = typeof lastUndo.at === 'string' ? lastUndo.at : '时间未知'
  const path = typeof lastUndo.path === 'string' ? lastUndo.path : '路径未知'
  const id = typeof lastUndo.id === 'string' ? lastUndo.id : '未知'
  return `最近撤销：${at} #${id} ${action} ${path}（只改文件，模式、授权和失败预算未改变）`
}
