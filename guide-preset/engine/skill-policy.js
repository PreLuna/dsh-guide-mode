/** Skill policy: separate skill permission, task fitness, and task authorization. Pure. */

import { TASK_FIT } from './constants.js'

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

/** Names still under review; fall back to the invocation policy. */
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

function permissionOf(name, model, user) {
  if (/^(bmad-|gds-)/.test(name) && !AUTO_SKILLS.includes(name) && !USER_SKILLS.includes(name)) return user ? 'user' : 'unavailable'
  if (USER_SKILLS.includes(name)) {
    // The guide policy wins for high-impact skills: user start, even if the
    // skill itself also allows model invocation. If the skill is not
    // user-invocable, only then fall back to model invocation with review.
    return user ? 'user' : model ? 'auto' : 'unavailable'
  }
  if (CONSENT_SKILLS.includes(name)) return model || user ? 'consent' : 'unavailable'
  if (AUTO_SKILLS.includes(name)) return model ? 'auto' : (user ? 'user' : 'unavailable')
  if (PENDING_SKILLS.includes(name)) return model ? 'auto' : (user ? 'user' : 'unavailable')
  return model ? 'auto' : (user ? 'user' : 'unavailable')
}

function authorizationCovers(authorization, sideEffect) {
  if (authorization?.granted !== true) return false
  const scope = authorization.scope
  if (sideEffect) return scope === 'write' || scope === 'execute'
  return scope === 'read' || scope === 'write' || scope === 'execute'
}

/**
 * Classify one skill along independent axes:
 * - availability: does the skill exist in the merged registry?
 * - permission: auto / consent / user / unavailable (what the skill policy allows)
 * - fit: whether this skill suits the current task (`options.fit`)
 * - authorization: whether the task itself has been authorized (`options.authorization`)
 *
 * `canLoad` reflects only loading the instructions. `canExecute` additionally
 * requires task authorization when the action has side effects.
 *
 * @param {{name: string, invocation?: {modelInvocable?: boolean, userInvocable?: boolean}}|null} summary
 * @param {{fit?: 'recommended'|'possible'|'poor'|'unknown', authorization?: {granted?: boolean, scope?: string}|null, skillConsent?: 'none'|'once'|'standing', skillConsentGranted?: boolean, userStarted?: boolean, sideEffect?: boolean}} [options]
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
  const sideEffect = options.sideEffect === true
  const coversTask = authorizationCovers(authorization, sideEffect)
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
      review: false,
      reasons: ['既不可模型调用，也不可用户调用'],
    }
  }
  const permission = permissionOf(name, model, user)
  const policyConflict = USER_SKILLS.includes(name) && model && !user
  const review = policyConflict || PENDING_SKILLS.includes(name) || (!USER_SKILLS.includes(name)
    && !CONSENT_SKILLS.includes(name) && !AUTO_SKILLS.includes(name))
  const requiresConsent = permission === 'consent' && skillConsent === 'none'
  const requiresUserStart = permission === 'user'
  const canLoad = fit !== 'poor' && (permission === 'auto'
    || (permission === 'consent' && skillConsent !== 'none'))
  const requiresTaskAuthorization = sideEffect && !coversTask
  const canExecute = coversTask && fit !== 'poor' && !requiresConsent && permission !== 'unavailable' && (!requiresUserStart || userStarted)
  if (permission === 'user') reasons.push('技能需要用户启动（准备 /name）')
  if (policyConflict) reasons.push('高影响策略优先：技能自身仅允许模型调用，无法降级为用户启动')
  if (requiresConsent) reasons.push('技能级同意未给出；任务授权不能替代这个选择')
  if (permission === 'consent' && authorized === true && skillConsent === 'none') {
    reasons.push('任务已授权，但技能级同意仍需单独给出')
  }
  if (fit === 'poor') reasons.push('当前任务不适合使用该技能')
  if (sideEffect && !coversTask) {
    reasons.push(authorized !== true
      ? '任务尚未授权执行副作用'
      : `授权范围不足：${authorizationScope ?? 'none'}，需要 write 或 execute`)
  }
  if (sideEffect && coversTask) reasons.push('任务副作用已授权')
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
