/** Public surface of the pure guide core. */

export { GuideStateError, fail } from './errors.js'
export {
  COVERAGE,
  DECIDED_BY,
  EVIDENCE_KINDS,
  SKILL_MODES,
  SKILL_STATES,
  STATE_SCHEMA,
  UNKNOWN_STATUSES,
  VERIFICATION_STATUSES,
  WORK_ITEM_STATUSES,
  WRITER_KINDS,
} from './constants.js'
export {
  assertValidState,
  isIsoTimestamp,
  parseDocument,
  renderDocument,
  validateState,
} from './state.js'
export { applyUpdate, mergeStates } from './merge.js'
export { rankCandidates, selectNext, reconcileNext } from './next.js'
export { computeFreshness, markStale } from './freshness.js'
export { CURRENT_SCHEMA, CHANGE_NAME, CRITERION_METHODS, criterionCheckKey, evaluateAcceptance, migrateProject, persistedProject } from './contract.js'
export {
  AUTO_SKILLS,
  CONSENT_SKILLS,
  PENDING_SKILLS,
  USER_SKILLS,
  buildCommand,
  classifySkill,
  requiresConsent,
} from './skill-policy.js'
export {
  MODE_LEVELS,
  SKILL_EFFECTS,
  SKILL_EFFECT_TABLE,
  SKILL_FIT_TAGS,
  effectEntryFor,
  inferTaskTags,
  modeAtLeast,
  rankSkillCandidates,
  reviewSkill,
} from './skill-effects.js'
