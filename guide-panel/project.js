/**
 * Read-only project brief summary for the panel authorization entry.
 *
 * The panel host must not depend on the guidance preset package (the preset is
 * mounted only inside the guide child), so the `<!-- guide-state … -->` JSON
 * block is parsed locally. This is deliberately NOT the preset's validator:
 * only the few fields the panel displays are checked, and malformed input
 * degrades to an error code instead of throwing. No file body, evidence or
 * absolute path ever leaves this module.
 */
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** Fixed, workspace-relative path the panel reads. */
export const STATE_PATH = '.guide/PROJECT.md'

/** Hard cap on the document read (a brief, not an artifact store). */
export const MAX_PROJECT_BYTES = 2 * 1024 * 1024

const BLOCK_START = '<!-- guide-state'
const BLOCK_END = '-->'

const CURRENT = 'current'
const GOAL_RELEVANCE = new Set([CURRENT, 'future', 'out-of-scope'])

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function stringOf(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * Parse the machine block of one project brief.
 *
 * Minimum, defensive contract: the block exists and closes, its JSON is an
 * object with an object `project` and an array `workItems`. Everything else is
 * normalized per field. A missing block, unterminated block, invalid JSON or
 * wrong top-level shape all report `GUIDE_STATE_INVALID`.
 *
 * @param {string} text project brief document.
 * @returns {{state: object} | {error: string}}
 */
export function parseGuideState(text) {
  if (typeof text !== 'string') return { error: 'GUIDE_STATE_INVALID' }
  const start = text.indexOf(BLOCK_START)
  if (start < 0) return { error: 'GUIDE_STATE_INVALID' }
  const end = text.indexOf(BLOCK_END, start + BLOCK_START.length)
  if (end < 0) return { error: 'GUIDE_STATE_INVALID' }
  let state
  try {
    state = JSON.parse(text.slice(start + BLOCK_START.length, end).trim())
  } catch {
    return { error: 'GUIDE_STATE_INVALID' }
  }
  if (!isObject(state) || !isObject(state.project) || !Array.isArray(state.workItems)) {
    return { error: 'GUIDE_STATE_INVALID' }
  }
  return { state }
}

/**
 * Whether `/guide-mode execute` would be accepted for this work item, from the
 * brief fields alone.
 *
 * Order mirrors the preset command gate: deferred is refused for every mode,
 * then blocked / unmet preconditions / non-current goal relevance. Runtime
 * conditions (live grant, cleanup confirmation, retry budget) are deliberately
 * not claimed here: the command remains the authority.
 *
 * @returns {{allowed: boolean, reason: string|null}}
 */
function executeVerdict(status, goalRelevance, preconditionsMet) {
  if (status === 'deferred') return { allowed: false, reason: 'deferred' }
  if (status === 'blocked') return { allowed: false, reason: 'blocked' }
  if (!preconditionsMet) return { allowed: false, reason: 'preconditions-unmet' }
  if (goalRelevance !== CURRENT) {
    return { allowed: false, reason: goalRelevance === 'future' ? 'goal-future' : 'goal-out-of-scope' }
  }
  return { allowed: true, reason: null }
}

/**
 * Summarize one valid-looking work item. Unknown extra fields are ignored.
 * @param {object} item
 */
export function summarizeWorkItem(item) {
  const id = typeof item.id === 'string' ? item.id.trim() : ''
  const status = typeof item.status === 'string' && item.status !== '' ? item.status : 'unknown'
  const goalRelevance = GOAL_RELEVANCE.has(item.goalRelevance) ? item.goalRelevance : CURRENT
  const preconditions = Array.isArray(item.preconditions) ? item.preconditions : []
  const preconditionsMet = preconditions.every(condition => isObject(condition) && condition.status === 'met')
  const verdict = executeVerdict(status, goalRelevance, preconditionsMet)
  return {
    id,
    title: typeof item.title === 'string' && item.title !== '' ? item.title : id,
    why: stringOf(item.why),
    status,
    verification: typeof item.verification?.status === 'string' ? item.verification.status : 'none',
    goalRelevance,
    preconditionsMet,
    executeAllowed: verdict.allowed,
    executeReason: verdict.reason,
    // The confirmation card must show the completion criteria; this is a
    // display summary, not the preset's task digest.
    completionCriteria: stringOf(item.completionCriteria),
    acceptanceCriteria: Array.isArray(item.acceptanceCriteria)
      ? item.acceptanceCriteria.filter(entry => isObject(entry) && typeof entry.id === 'string')
        .map(entry => ({ id: entry.id, text: stringOf(entry.text), method: stringOf(entry.method),
          required: entry.required !== false,
          ...(Array.isArray(item.evidence) && item.evidence.some(e => e?.kind === 'confirmation' && e.sessionId &&
            e.evidenceEpoch === (item.evidenceEpoch ?? 0) && Array.isArray(e.criterionIds) && e.criterionIds.includes(entry.id))
            ? { recorded: true } : {}),
          ...(isObject(entry.check) ? { check: {
            kind: stringOf(entry.check.kind), path: stringOf(entry.check.path), script: stringOf(entry.check.script),
          } } : {}) }))
      : [],
  }
}

/**
 * Summarize a parsed state for the panel. No evidence, reasons or file body.
 * @param {object} state parsed guide state.
 */
export function summarizeGuideState(state) {
  const items = state.workItems
    .filter(item => isObject(item) && typeof item.id === 'string' && item.id.trim() !== '')
    .map(summarizeWorkItem)
  const declaredFocus = typeof state.currentFocus === 'string' && state.currentFocus.trim() !== ''
    ? state.currentFocus.trim()
    : null
  const focusItem = declaredFocus === null ? undefined : items.find(item => item.id === declaredFocus)
  return {
    version: Number.isSafeInteger(state.version) ? state.version : null,
    name: stringOf(state.project.name),
    goal: stringOf(state.project.goal),
    currentFocus: focusItem === undefined ? null : focusItem.id,
    current: focusItem === undefined ? null : { id: focusItem.id, title: focusItem.title, status: focusItem.status },
    workItems: items,
  }
}

/**
 * Read exactly `<cwd>/.guide/PROJECT.md` and return the panel summary.
 *
 * The path is fixed and the call is read-only. Failures are error codes, never
 * thrown host paths:
 * - missing file (or a non-directory `.guide`) -> `{exists:false}`;
 * - unreadable entry / not a regular file -> `GUIDE_STATE_UNREADABLE`;
 * - over the 2 MiB cap -> `GUIDE_STATE_TOO_LARGE`;
 * - missing/invalid state block -> `GUIDE_STATE_INVALID`.
 *
 * @param {string} cwd workspace directory.
 * @returns {Promise<object>} the JSON body value.
 */
export async function readProjectSummary(cwd) {
  if (typeof cwd !== 'string' || cwd === '') throw new TypeError('readProjectSummary requires a cwd string')
  const target = join(cwd, '.guide', 'PROJECT.md')
  let info
  try {
    info = await stat(target)
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return { exists: false, statePath: STATE_PATH }
    return { exists: true, statePath: STATE_PATH, error: 'GUIDE_STATE_UNREADABLE' }
  }
  if (!info.isFile()) return { exists: true, statePath: STATE_PATH, error: 'GUIDE_STATE_UNREADABLE' }
  if (info.size > MAX_PROJECT_BYTES) return { exists: true, statePath: STATE_PATH, error: 'GUIDE_STATE_TOO_LARGE' }
  let text
  try {
    text = await readFile(target, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return { exists: false, statePath: STATE_PATH }
    return { exists: true, statePath: STATE_PATH, error: 'GUIDE_STATE_UNREADABLE' }
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_PROJECT_BYTES) {
    return { exists: true, statePath: STATE_PATH, error: 'GUIDE_STATE_TOO_LARGE' }
  }
  const parsed = parseGuideState(text)
  if (parsed.error !== undefined) return { exists: true, statePath: STATE_PATH, error: parsed.error }
  return { exists: true, statePath: STATE_PATH, ...summarizeGuideState(parsed.state) }
}
