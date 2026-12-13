/** Skill policy: separate skill permission, task fitness, and task authorization. Pure. */

import { TASK_FIT } from './constants.js'
import { MODE_LEVELS, modeAtLeast, reviewSkill } from './skill-effects.js'

/** Model-invocable and safe to load directly. */
export const AUTO_SKILLS = Object.freeze([
  'code-review',
  'codebase-design',
  'diagnosing-bugs',
  'domain-modeling',
  'grilling',
  'research',
  'tdd',
  'verification-before-completion',
  'openspec-explore',
  'openspec-propose',
  'openspec-update-change',
  'bmad-product-brief',
  'bmad-prd',
  'bmad-architecture',
  'bmad-create-epics-and-stories',
  'bmad-correct-course',
  'bmad-code-review',
  'bmad-qa-generate-e2e-tests',
  'bmad-project-context',
])

/** Interactive/manual but low impact; ask the user, then load with consent. */
export const CONSENT_SKILLS = Object.freeze([
  'grill-me',
  'wait-what',
  'ask-matt',
  'to-questionnaire',
  'retro',
])

/** High impact or must be started by the user; only prepare `/name`. */
export const USER_SKILLS = Object.freeze([
  'to-spec',
  'to-tickets',
  'wayfinder',
  'handoff',
  'triage',
  'setup-matt-pocock-skills',
  'implement',
  'implement-spec',
  'improve-codebase-architecture',
  'grill-with-docs',
  'openspec-apply-change',
  'openspec-sync-specs',
  'openspec-archive-change',
  'bmad-build',
  'bmad-build-auto',
  'bmad-agent-dev',
])

/** Names still under review; they never auto-load until reviewed into the effect table. */
export const PENDING_SKILLS = Object.freeze([
  'executing-plans',
  'subagent-driven-development',
  'brainstorming',
  'teach',
])

function scopesOf(summary) {
  return {
    model: summary?.invocation?.modelInvocable === true,
    user: summary?.invocation?.userInvocable === true,
  }
}

/**
 * Decide the skill-level permission. Unknown and unreviewed skills fail closed:
 * a model-invocable skill outside the effect table becomes `consent`, not `auto`.
 */
function permissionOf(name, model, user, review) {
  if (/^(bmad-|gds-)/.test(name) && !AUTO_SKILLS.includes(name) && !USER_SKILLS.includes(name)) return user ? 'user' : 'unavailable'
  if (USER_SKILLS.includes(name)) {
    // High-impact policy wins: a user-start skill stays user-start even if it
    // also allows model invocation. A model-only high-impact skill cannot be
    // user-started and must not silently become an auto-loadable skill.
    return user ? 'user' : 'unavailable'
  }
  if (CONSENT_SKILLS.includes(name)) return model || user ? 'consent' : 'unavailable'
  if (AUTO_SKILLS.includes(name)) {
    if (!model) return user ? 'user' : 'unavailable'
    // Reviewed identity only; a same-name override is a different skill until
    // the user re-reviews it or starts it explicitly with /name.
    return review.reviewed ? 'auto' : user ? 'consent' : 'unavailable'
  }
  // Pending skills and names outside every list never auto-load.
  if (PENDING_SKILLS.includes(name)) return user ? 'consent' : 'unavailable'
  return model ? (user ? 'consent' : 'unavailable') : (user ? 'user' : 'unavailable')
}

function authorizationCovers(authorization, sideEffect) {
  if (authorization?.granted !== true) return false
  const scope = authorization.scope
  if (sideEffect) return scope === 'write' || scope === 'execute'
  return scope === 'read' || scope === 'write' || scope === 'execute'
}

/** Infer the current authorization level from the grant when the caller omitted an explicit mode. */
function inferMode(authorization) {
  if (authorization?.granted !== true) return 'discuss'
  if (authorization.scope === 'execute') return 'execute'
  if (authorization.scope === 'write') return 'plan'
  return 'discuss'
}

/**
 * Classify one skill along independent axes:
 * - availability: does the skill exist in the merged registry?
 * - permission: auto / consent / user / unavailable (what the skill policy allows)
 * - fit: whether this skill suits the current task (`options.fit`)
 * - effect: reviewed effect categories and required authorization level
 * - authorization: whether the task itself has been authorized (`options.authorization`)
 *
 * `canLoad` reflects only loading the instructions and the reviewed minimum
 * authorization level. `canExecute` additionally requires task authorization
 * when the action has side effects.
 *
 * @param {{name: string, invocation?: {modelInvocable?: boolean, userInvocable?: boolean}, source?: string, provider?: string}|null} summary
 * @param {{fit?: 'recommended'|'possible'|'poor'|'unknown', authorization?: {granted?: boolean, scope?: string}|null, skillConsent?: 'none'|'once'|'standing', skillConsentGranted?: boolean, userStarted?: boolean, sideEffect?: boolean, mode?: 'discuss'|'plan'|'execute', contentHashMatches?: boolean}} [options]
 */
export function classifySkill(summary, options = {}) {
  const fit = TASK_FIT.includes(options.fit) ? options.fit : 'unknown'
  const authorization = options.authorization ?? null
  const authorized = typeof authorization?.granted === 'boolean' ? authorization.granted : null
  const authorizationScope = typeof authorization?.scope === 'string' ? authorization.scope : null
  const skillConsent = ['once', 'standing'].includes(options.skillConsent)
    ? options.skillConsent
    : options.skillConsentGranted === true ? 'once' : 'none'
  const userStarted = options.userStarted === true
  const effectReview = reviewSkill(summary)
  const entry = effectReview.entry
  const tableSideEffect = (entry?.effects ?? []).some(effect => effect !== 'read-only')
  const sideEffect = options.sideEffect === true || tableSideEffect
  const coversTask = authorizationCovers(authorization, sideEffect)
  const currentMode = MODE_LEVELS.includes(options.mode) ? options.mode : inferMode(authorization)
  const requiredMode = entry?.mode ?? 'discuss'
  const modeSatisfied = modeAtLeast(currentMode, requiredMode)
  const contentHash = entry?.contentHash ?? null
  const contentHashMismatch = options.contentHashMatches === false
  const reasons = []
  if (!summary || typeof summary.name !== 'string' || summary.name === '') {
    return {
      mode: 'unavailable',
      permission: 'unavailable',
      availability: 'missing',
      fit,
      authorized,
      authorizationScope,
      consentScope: skillConsent,
      canLoad: false,
      canExecute: false,
      requiresConsent: false,
      requiresUserStart: false,
      requiresTaskAuthorization: sideEffect,
      requiresMode: false,
      modeSatisfied: false,
      requiredMode: 'discuss',
      currentMode,
      effect: [],
      effectReview: { reviewed: false, identity: effectReview.identity },
      contentHash: null,
      review: false,
      reasons: ['技能不存在或未启用'],
    }
  }
  const name = summary.name
  const { model, user } = scopesOf(summary)
  if (!model && !user) {
    return {
      mode: 'unavailable',
      permission: 'unavailable',
      availability: 'unavailable',
      fit,
      authorized,
      authorizationScope,
      consentScope: skillConsent,
      canLoad: false,
      canExecute: false,
      requiresConsent: false,
      requiresUserStart: false,
      requiresTaskAuthorization: sideEffect,
      requiresMode: !modeSatisfied,
      modeSatisfied,
      requiredMode,
      currentMode,
      effect: entry ? [...entry.effects] : [],
      effectReview: { reviewed: effectReview.reviewed, identity: effectReview.identity },
      contentHash,
      review: false,
      reasons: ['既不可模型调用，也不可用户调用'],
    }
  }
  const permission = permissionOf(name, model, user, effectReview)
  const policyConflict = USER_SKILLS.includes(name) && model && !user
  const listedManual = USER_SKILLS.includes(name) || CONSENT_SKILLS.includes(name)
  const review = policyConflict || PENDING_SKILLS.includes(name)
    || (!listedManual && effectReview.identity === 'override')
    || (!listedManual && effectReview.identity === 'unknown')
  const requiresConsent = permission === 'consent' && skillConsent === 'none' && !userStarted
  const requiresUserStart = permission === 'user'
  // Defence in depth: an auto permission without a reviewed identity (e.g. a
  // same-name override) never loads, even after an earlier /name.
  const identityReviewed = permission !== 'auto' || effectReview.reviewed
  const identityOverride = effectReview.identity === 'override'
  const canLoad = fit !== 'poor' && permission !== 'unavailable' && !requiresConsent
    && (!requiresUserStart || userStarted) && (modeSatisfied || userStarted) && !contentHashMismatch
    && identityReviewed && !identityOverride
  const requiresTaskAuthorization = sideEffect && !coversTask
  const canExecute = coversTask && fit !== 'poor' && !requiresConsent && permission !== 'unavailable'
    && (!requiresUserStart || userStarted) && (modeSatisfied || userStarted) && !contentHashMismatch
    && identityReviewed && !identityOverride
  if (permission === 'user') reasons.push('技能需要用户启动（准备 /name）')
  if (policyConflict) reasons.push('高影响策略优先：技能自身仅允许模型调用，不能降级为用户启动，也不能自动加载')
  if (requiresConsent) reasons.push('技能级同意未给出；任务授权不能替代这个选择')
  if (permission === 'consent' && authorized === true && skillConsent === 'none') {
    reasons.push('任务已授权，但技能级同意仍需单独给出')
  }
  if (effectReview.identity === 'override') reasons.push(...effectReview.reasons)
  if (effectReview.identity === 'unknown') reasons.push(...effectReview.reasons)
  if (PENDING_SKILLS.includes(name) && effectReview.identity === 'reviewed') reasons.push('技能仍在待审查名单，默认不自动加载')
  if (!modeSatisfied && permission !== 'unavailable') {
    reasons.push(`需要 ${requiredMode} 授权；当前为 ${currentMode}`)
  }
  if (fit === 'poor') reasons.push('当前任务不适合使用该技能')
  if (sideEffect && !coversTask) {
    reasons.push(authorized !== true
      ? '任务尚未授权执行副作用'
      : `授权范围不足：${authorizationScope ?? 'none'}，需要 write 或 execute`)
  }
  if (sideEffect && coversTask) reasons.push('任务副作用已授权')
  if (contentHashMismatch) reasons.push('技能正文与审查版本不同，需重新审查或由用户 /name 启动')
  if (contentHash !== null && options.contentHashMatches === undefined) reasons.push('加载后需校验审查哈希')
  if (fit === 'recommended') reasons.push('技能与当前任务匹配')
  return {
    mode: permission,
    permission,
    availability: 'available',
    fit,
    authorized,
    authorizationScope,
    consentScope: skillConsent,
    canLoad,
    canExecute,
    requiresConsent,
    requiresUserStart,
    requiresTaskAuthorization,
    requiresMode: !modeSatisfied,
    modeSatisfied,
    requiredMode,
    currentMode,
    effect: entry ? [...entry.effects] : [],
    effectReview: { reviewed: effectReview.reviewed, identity: effectReview.identity },
    contentHash,
    review,
    reasons,
  }
}

/**
 * Build a copy-pasteable `/name` command.
 * @param {string} name
 * @param {string} [task]
 * @returns {string}
 */
export function buildCommand(name, task = '') {
  if (typeof name !== 'string' || name.trim() === '') throw new TypeError('skill name is required')
  const trimmed = typeof task === 'string' ? task.trim() : ''
  return `/${name}${trimmed === '' ? '' : ` ${trimmed}`}`
}

/**
 * Whether loading this mode needs an explicit user approval before `ctx.skills.get`.
 * @param {string} mode
 * @returns {boolean}
 */
export function requiresConsent(mode) {
  return mode === 'consent'
}
