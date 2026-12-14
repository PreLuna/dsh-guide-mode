/** Durable `.guide/PROJECT.md` access for one preset-scoped guide session. */

import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { workspaceDigest } from './integrations.js'
import {
  GuideStateError,
  applyUpdate,
  assertValidState,
  computeFreshness,
  mergeStates,
  parseDocument,
  reconcileNext,
  renderDocument,
  migrateProject,
  persistedProject,
} from './engine/index.js'

/** @param {object} exec tool execution snapshot. */
export function cwdOf(exec) {
  const cwd = exec?.agent?.session?.header?.cwd
  return typeof cwd === 'string' && cwd !== '' ? cwd : process.cwd()
}

/** @param {object} exec tool execution snapshot. */
export function sessionOf(exec) {
  return exec?.agent?.session ?? null
}

/** @param {object} exec tool execution snapshot. */
export function writerIdOf(exec) {
  const id = sessionOf(exec)?.header?.id ?? sessionOf(exec)?.id
  return typeof id === 'string' && id !== '' ? `guide:${id}` : 'guide:unknown'
}

/** @param {object} exec tool execution snapshot. */
export function sessionIdOf(exec) {
  const id = sessionOf(exec)?.header?.id ?? sessionOf(exec)?.id
  return typeof id === 'string' && id !== '' ? id : null
}

/**
 * Current session's real creation time. DSH headers use epoch milliseconds;
 * tests and other hosts may provide an ISO string. Never fall back to the
 * brief's recorded thread time here: that is the previous writer's metadata.
 * @param {object} exec tool execution snapshot.
 * @returns {string|null}
 */
export function sessionCreatedAtOf(exec) {
  const raw = sessionOf(exec)?.header?.createdAt
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return new Date(raw).toISOString()
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Date.parse(raw)
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString()
  }
  return null
}

function humanPart(state) {
  const text = renderDocument(state)
  const index = text.indexOf('<!-- guide-state')
  return (index < 0 ? text : text.slice(0, index)).trim()
}

/**
 * Create the file/adapter store.
 * @param {object} ctx preset-scoped context with `ctx.fs`.
 * @param {{statePath: string}} config
 */
export function createStore(ctx, config) {
  if (ctx?.fs === undefined) throw new Error('guide adapter requires ctx.fs')

  async function read(exec) {
    const cwd = cwdOf(exec)
    const target = await ctx.fs.resolve(config.statePath, { cwd })
    const info = await ctx.fs.stat(target)
    if (info === undefined) {
      return { exists: false, state: null, human: '', target, info: null, cwd }
    }
    const text = await ctx.fs.readText(target)
    const parsed = parseDocument(text)
    assertValidState(parsed.state)
    let state = parsed.state.schema === 2 ? parsed.state : reconcileNext(parsed.state)
    if (state.schema === 2 && state.workItems.some(item => item.verification.status === 'passed' && item.verification.snapshot)) {
      state = structuredClone(state)
      let snapshot
      try { snapshot = workspaceDigest(cwd) } catch { /* Unsupported snapshots cannot display current verification. */ }
      for (const item of state.workItems) if (item.verification.status === 'passed' && item.verification.snapshot && snapshot !== item.verification.snapshot) {
        item.verification = { ...item.verification, status: snapshot ? 'stale' : 'needs-review' }
        if (item.status === 'verified') item.status = 'done'
      }
    }
    const human = state === parsed.state ? parsed.human : humanPart(state)
    return { exists: true, state, human, text, target, info, cwd }
  }

  function sandboxPolicyFor(exec) {
    const policy = typeof ctx.get === 'function' ? ctx.get('sandboxPolicy') : undefined
    return policy?.resolve?.({ session: exec?.agent?.session })
  }

  async function write(record, state, exec) {
    if (record.exists && record.state.schema === 1) {
      const hash = createHash('sha256').update(record.text).digest('hex').slice(0, 16)
      const backup = await ctx.fs.resolve(`.guide/migrations/schema-1-v${record.state.version}-${hash}.md`, { cwd: record.cwd })
      const present = await ctx.fs.stat(backup)
      if (present) {
        if (await ctx.fs.readText(backup) !== record.text) throw new Error('GUIDE_MIGRATION_BACKUP: 备份内容冲突，未迁移项目')
      } else await ctx.fs.writeText(backup, record.text, { kind: 'createIfAbsent' }, exec?.signal, sandboxPolicyFor(exec))
    }
    const text = renderDocument(persistedProject(state))
    const expected = record.exists
      ? { kind: 'replaceIfVersion', version: record.info.version }
      : { kind: 'createIfAbsent' }
    const result = await ctx.fs.writeText(record.target, text, expected, exec?.signal, sandboxPolicyFor(exec))
    return result
  }

  async function preview(exec, updateInput) {
    const record = await read(exec)
    if (!record.exists) throw new GuideStateError('GUIDE_STATE_MISSING', `project brief not found: ${config.statePath}`, 'statePath')
    const expected = updateInput.expectedVersion
    if (expected !== undefined && expected !== null && record.state.version !== expected) {
      throw new GuideStateError('GUIDE_STALE_STATE', `project brief is at version ${record.state.version}, expected ${expected}; read it again`, 'expectedVersion')
    }
    const now = new Date().toISOString()
    const writerId = writerIdOf(exec)
    const base = migrateProject(record.state)
    const mine = applyUpdate(base, {
      action: updateInput.action,
      payload: updateInput.payload ?? {},
      userApproved: updateInput.userApproved === true,
    }, { now, writerId })
    return { state: persistedProject(mine), expectedVersion: record.state.version, baseVersion: record.state.version }
  }

  async function update(exec, updateInput) {
    const record = await read(exec)
    if (!record.exists) throw new GuideStateError('GUIDE_STATE_MISSING', `project brief not found: ${config.statePath}`, 'statePath')
    const expected = updateInput.expectedVersion
    if (expected !== undefined && expected !== null && record.state.version !== expected) {
      throw new GuideStateError(
        'GUIDE_STALE_STATE',
        `project brief is at version ${record.state.version}, expected ${expected}; read it again`,
        'expectedVersion',
      )
    }
    const now = new Date().toISOString()
    const writerId = writerIdOf(exec)
    const observed = updateInput.action === 'record_observation'
      ? { at: now, sessionId: sessionIdOf(exec), threadCreatedAt: sessionCreatedAtOf(exec) }
      : undefined
    const base = migrateProject(record.state)
    const mine = applyUpdate(base, {
      action: updateInput.action,
      payload: updateInput.payload ?? {},
      userApproved: updateInput.userApproved === true,
    }, { now, writerId, observed })
    const reconciled = persistedProject(mine)
    try {
      await write(record, reconciled, exec)
      return { state: reconciled, merged: false, conflicts: reconciled.conflicts ?? [] }
    } catch (error) {
      if (error?.code !== 'FS_STALE_VERSION' || updateInput.strictVersion) throw error
      const latest = await read(exec)
      if (!latest.exists) throw new GuideStateError('GUIDE_STATE_MISSING', 'project brief disappeared during update', 'statePath')
      const merged = persistedProject(mergeStates(base, reconciled, migrateProject(latest.state), { now, writerId }))
      await write(latest, merged, exec)
      return { state: merged, merged: true, conflicts: merged.conflicts ?? [] }
    }
  }

  async function create(exec, input = {}) {
    const existing = await read(exec)
    if (existing.exists) {
      return { created: false, record: existing, state: existing.state, human: existing.human }
    }
    const now = new Date().toISOString()
    const writerId = writerIdOf(exec)
    const sessionId = sessionIdOf(exec)
    const projectName = typeof input.name === 'string' && input.name.trim() !== ''
      ? input.name.trim()
      : basename(existing.cwd) || 'project'
    const goal = typeof input.goal === 'string' && input.goal.trim() !== ''
      ? input.goal.trim()
      : '待明确：先和用户确认目标与第一版范围'
    const state = {
      schema: 2,
      version: 1,
      updatedAt: now,
      updatedBy: writerId,
      project: {
        name: projectName,
        goal,
        nonGoals: [],
        constraints: [],
      },
      currentFocus: 'W1',
      workItems: [{
        id: 'W1',
        title: '明确目标与第一版范围',
        why: '典型用户只有一个模糊想法，需要先形成可确认的草案',
        outcome: '用一句话说清目标、第一版范围和下一步',
        completionCriteria: '用户整体确认目标、范围和第一版工作项',
        acceptanceCriteria: [{ id: 'C1', text: '用户整体确认目标、范围和第一版工作项', method: 'user', required: true }],
        changeRefs: [], evidenceEpoch: 0, scopeRevision: 0,
        goalRelevance: 'current',
        status: 'todo',
        evidence: [],
        verification: { status: 'none' },
        updatedAt: now,
        updatedBy: writerId,
      }],
      decisions: [],
      unknowns: [],
      next: {
        workItemId: 'W1',
        action: '澄清目标与第一版范围',
        why: '先把模糊想法变成可确认的草案，再决定下一步',
        criteria: '用户整体确认目标、范围和第一版工作项',
        decision: { needed: false },
        skill: { name: null, mode: 'none', state: 'none' },
      },
      basis: {
        threadId: sessionId ?? 'unknown',
        writerKind: 'guide',
        threadCreatedAt: sessionCreatedAtOf(exec) ?? now,
        inheritedEventCount: Number.isInteger(sessionOf(exec)?.seq) ? sessionOf(exec).seq : 0,
        observedThrough: {
          at: now,
          sessionId,
          turnEndSeq: null,
          sources: ['guide_brief init'],
        },
        evidenceCheckedAt: null,
        stale: false,
        staleReason: null,
        coverage: 'current',
      },
      conflicts: [],
      skillEvents: [],
    }
    if (input.item) {
      const { title, why, completionCriteria, acceptanceText } = input.item
      Object.assign(state.workItems[0], { title, why, outcome: completionCriteria, completionCriteria })
      state.workItems[0].acceptanceCriteria[0].text = acceptanceText
    }
    assertValidState(state)
    const record = { exists: false, state: null, human: '', target: existing.target, info: null, cwd: existing.cwd }
    try {
      await write(record, state, exec)
    } catch (error) {
      if (error?.code === 'FS_NOT_OBSERVED') {
        const latest = await read(exec)
        if (latest.exists) return { created: false, record: latest, state: latest.state, human: latest.human }
      }
      throw error
    }
    return { created: true, record: { ...record, exists: true }, state, human: humanPart(state) }
  }

  async function ensureCurrent(exec) {
    const record = await read(exec)
    if (!record.exists || record.state.schema === 2) return record
    const state = migrateProject(record.state)
    state.version += 1
    state.updatedAt = new Date().toISOString()
    state.updatedBy = writerIdOf(exec)
    await write(record, state, exec)
    return read(exec)
  }

  async function evidenceHashes(record) {
    const hashes = {}
    for (const item of record.state.workItems) {
      for (const evidence of item.evidence) {
        if (evidence.kind !== 'file' || typeof evidence.ref !== 'string' || evidence.ref.trim() === '') continue
        try {
          const target = await ctx.fs.resolve(evidence.ref, { cwd: record.cwd })
          const info = await ctx.fs.stat(target)
          if (info === undefined || info.type !== 'file') continue
          const bytes = typeof ctx.fs.readBytes === 'function'
            ? await ctx.fs.readBytes(target, undefined, 16 * 1024 * 1024)
            : Buffer.from(await ctx.fs.readText(target))
          hashes[evidence.ref] = `sha256:${createHash('sha256').update(bytes).digest('hex')}`
        } catch {
          // A missing/unreadable evidence file does not crash the brief.
        }
      }
    }
    return hashes
  }

  async function freshness(record, exec) {
    const hashes = await evidenceHashes(record)
    const refs = new Set(record.state.workItems.flatMap(item => item.evidence)
      .filter(entry => entry.kind === 'file' && typeof entry.ref === 'string' && typeof entry.hash === 'string').map(entry => entry.ref))
    const checkedCount = [...refs].filter(ref => typeof hashes[ref] === 'string').length
    return { ...computeFreshness(record.state, {
      evidenceHashes: hashes,
      threadCreatedAt: sessionCreatedAtOf(exec),
      sessionId: sessionIdOf(exec),
    }), computedAt: new Date().toISOString(),
    fileEvidence: { indexedCount: refs.size, checkedCount, unavailableCount: refs.size - checkedCount } }
  }

  return { read, write, update, preview, create, ensureCurrent, freshness, humanPart }
}
