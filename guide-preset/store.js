/** Durable `.guide/PROJECT.md` access for one preset-scoped guide session. */

import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import {
  GuideStateError,
  applyUpdate,
  assertValidState,
  computeFreshness,
  mergeStates,
  parseDocument,
  reconcileNext,
  renderDocument,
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
    const state = reconcileNext(parsed.state)
    const human = state === parsed.state ? parsed.human : humanPart(state)
    return { exists: true, state, human, text, target, info, cwd }
  }

  function sandboxPolicyFor(exec) {
    const policy = typeof ctx.get === 'function' ? ctx.get('sandboxPolicy') : undefined
    return policy?.resolve?.({ session: exec?.agent?.session })
  }

  async function write(record, state, exec) {
    const text = renderDocument(state)
    const expected = record.exists
      ? { kind: 'replaceIfVersion', version: record.info.version }
      : { kind: 'createIfAbsent' }
    const result = await ctx.fs.writeText(record.target, text, expected, exec?.signal, sandboxPolicyFor(exec))
    return result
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
    const mine = applyUpdate(record.state, {
      action: updateInput.action,
      payload: updateInput.payload ?? {},
      userApproved: updateInput.userApproved === true,
    }, { now, writerId, observed })
    const reconciled = reconcileNext(mine)
    try {
      await write(record, reconciled, exec)
      return { state: reconciled, merged: false, conflicts: reconciled.conflicts ?? [] }
    } catch (error) {
      if (error?.code !== 'FS_STALE_VERSION') throw error
      const latest = await read(exec)
      if (!latest.exists) throw new GuideStateError('GUIDE_STATE_MISSING', 'project brief disappeared during update', 'statePath')
      const merged = mergeStates(record.state, reconciled, latest.state, { now, writerId })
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
      schema: 1,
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
    return computeFreshness(record.state, {
      evidenceHashes: await evidenceHashes(record),
      threadCreatedAt: sessionCreatedAtOf(exec),
      sessionId: sessionIdOf(exec),
    })
  }

  async function refresh(exec) {
    const record = await read(exec)
    if (!record.exists) throw new GuideStateError('GUIDE_STATE_MISSING', `project brief not found: ${config.statePath}`, 'statePath')
    const fresh = await freshness(record, exec)
    const now = new Date().toISOString()
    const next = structuredClone(record.state)
    next.version += 1
    next.updatedAt = now
    next.updatedBy = writerIdOf(exec)
    next.basis.stale = fresh.stale
    next.basis.staleReason = fresh.staleReason
    next.basis.evidenceCheckedAt = now
    // refresh only re-reads this file and re-hashes file evidence: it does not read the
    // parent session (D4). Advancing `observedThrough.at` here would let a thread that
    // read nothing claim it knows the latest work (D16, GUIDE-PROJECT-TEMPLATE.md 4.1).
    next.basis.coverage = fresh.coverage
    try {
      await write(record, next, exec)
    } catch (error) {
      if (error?.code !== 'FS_STALE_VERSION') throw error
      const latest = await read(exec)
      if (!latest.exists) throw new GuideStateError('GUIDE_STATE_MISSING', 'project brief disappeared during refresh', 'statePath')
      const merged = mergeStates(record.state, next, latest.state, { now, writerId: writerIdOf(exec) })
      await write(latest, merged, exec)
      return { state: merged, freshness: fresh, merged: true }
    }
    return { state: next, freshness: fresh, merged: false }
  }

  return { read, write, update, create, freshness, refresh, humanPart }
}
