import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AUTO_SKILLS,
  buildCommand,
  classifySkill,
  requiresConsent,
} from '../core/index.js'

function skill(name, modelInvocable, userInvocable, overrides = {}) {
  const base = { name, invocation: { modelInvocable, userInvocable } }
  if (name.startsWith('bmad-')) return { ...base, source: 'bundled', provider: 'bmad', ...overrides }
  if (name.startsWith('openspec-')) return { ...base, source: 'bundled', provider: 'guide-openspec', ...overrides }
  return { ...base, source: 'user-dsh', provider: 'dsh-skills-manager-external', ...overrides }
}

test('model-invocable auto skills are auto', () => {
  assert.equal(classifySkill(skill('research', true, true)).mode, 'auto')
  assert.equal(classifySkill(skill('grilling', true, true)).mode, 'auto')
})

test('manual interactive skills are consent', () => {
  assert.equal(classifySkill(skill('grill-me', false, true)).mode, 'consent')
  assert.equal(classifySkill(skill('wait-what', false, true)).mode, 'consent')
})

test('high-impact manual skills are user-start only', () => {
  assert.equal(classifySkill(skill('to-spec', false, true)).mode, 'user')
  assert.equal(classifySkill(skill('implement', false, true)).mode, 'user')
  assert.equal(classifySkill(skill('grill-with-docs', false, true)).mode, 'user')
})

test('unavailable skills are unavailable', () => {
  assert.equal(classifySkill(skill('to-spec', false, false)).mode, 'unavailable')
})

test('unknown skills fail closed to consent instead of auto', () => {
  assert.equal(classifySkill(skill('mystery', true, true)).mode, 'consent')
  assert.equal(classifySkill(skill('mystery', true, false)).mode, 'unavailable')
  assert.equal(classifySkill(skill('mystery', false, true)).mode, 'user')
})

test('verify satisfies plan-level skills but not execute-level skills', () => {
  const planLevel = classifySkill(skill('code-review', true, true), { mode: 'verify' })
  assert.equal(planLevel.modeSatisfied, true)
  const executeLevel = classifySkill(skill('diagnosing-bugs', true, true), { mode: 'verify' })
  assert.equal(executeLevel.modeSatisfied, false)
})

test('pending skills never auto-load and stay marked for review', () => {
  const result = classifySkill(skill('executing-plans', true, true))
  assert.equal(result.mode, 'consent')
  assert.equal(result.review, true)
})

test('buildCommand includes the task and requires a name', () => {
  assert.equal(buildCommand('research'), '/research')
  assert.equal(buildCommand('research', '  查 sessionQuery  '), '/research 查 sessionQuery')
  assert.throws(() => buildCommand('', 'x'), TypeError)
})

test('consent only applies to the consent mode', () => {
  assert.equal(requiresConsent('consent'), true)
  assert.equal(requiresConsent('auto'), false)
  assert.equal(requiresConsent('user'), false)
})

test('poor fit blocks loading even when the skill permits it', () => {
  const result = classifySkill(skill('codebase-design', true, true), { fit: 'poor', mode: 'discuss' })
  assert.equal(result.canLoad, false)
  assert.ok(result.reasons.some((reason) => /不适合/.test(reason)))
})

test('task authorization is separate from skill permission', () => {
  const unauthorized = classifySkill(skill('research', true, true), { fit: 'recommended', sideEffect: true, mode: 'plan' })
  assert.equal(unauthorized.requiresTaskAuthorization, true)
  assert.equal(unauthorized.canExecute, false)

  const readOnlyScope = classifySkill(skill('research', true, true), {
    fit: 'recommended',
    sideEffect: true,
    mode: 'plan',
    authorization: { granted: true, scope: 'read' },
  })
  assert.equal(readOnlyScope.requiresTaskAuthorization, true)
  assert.equal(readOnlyScope.canExecute, false)

  const authorized = classifySkill(skill('research', true, true), {
    fit: 'recommended',
    sideEffect: true,
    mode: 'execute',
    authorization: { granted: true, scope: 'write' },
  })
  assert.equal(authorized.requiresTaskAuthorization, false)
  assert.equal(authorized.canExecute, true)
  assert.ok(authorized.reasons.some((reason) => /任务副作用已授权/.test(reason)))
})

test('task authorization does not replace skill consent', () => {
  const authorizedOnly = classifySkill(skill('grill-me', false, true), {
    fit: 'recommended',
    mode: 'execute',
    authorization: { granted: true, scope: 'write' },
  })
  assert.equal(authorizedOnly.requiresConsent, true)
  assert.equal(authorizedOnly.canLoad, false)
  assert.equal(authorizedOnly.canExecute, false)

  const consented = classifySkill(skill('grill-me', false, true), {
    fit: 'recommended',
    mode: 'execute',
    authorization: { granted: true, scope: 'write' },
    skillConsent: 'standing',
  })
  assert.equal(consented.requiresConsent, false)
  assert.equal(consented.canLoad, true)
  assert.equal(consented.consentScope, 'standing')
})

test('selected BMAD is reusable while autonomous builds require a real user entry', () => {
  assert.equal(classifySkill(skill('bmad-prd', true, true)).permission, 'auto')
  assert.equal(classifySkill(skill('bmad-build-auto', true, true)).permission, 'user')
  assert.equal(classifySkill(skill('bmad-future-autonomous-action', true, true)).permission, 'user')
  assert.equal(classifySkill(skill('grill-me', true, true)).permission, 'consent')
})

test('high-impact policy wins over model-invocable frontmatter', () => {
  const implement = classifySkill(skill('implement', true, true), { fit: 'recommended' })
  assert.equal(implement.mode, 'user')
  assert.equal(implement.canLoad, false)

  const modelOnly = classifySkill(skill('implement', true, false), { fit: 'recommended' })
  assert.equal(modelOnly.mode, 'unavailable')
  assert.equal(modelOnly.canLoad, false)
  assert.equal(modelOnly.review, true)
})

test('a manual skill still needs a user start', () => {
  const notStarted = classifySkill(skill('to-spec', false, true), {
    fit: 'recommended',
    mode: 'execute',
    authorization: { granted: true, scope: 'write' },
  })
  assert.equal(notStarted.requiresUserStart, true)
  assert.equal(notStarted.canLoad, false)
  assert.equal(notStarted.canExecute, false)

  const started = classifySkill(skill('to-spec', false, true), {
    fit: 'recommended',
    mode: 'execute',
    authorization: { granted: true, scope: 'write' },
    userStarted: true,
  })
  assert.equal(started.canExecute, true)
})

test('a missing skill is unavailable', () => {
  const result = classifySkill(null)
  assert.equal(result.mode, 'unavailable')
  assert.equal(result.availability, 'missing')
  assert.equal(result.canLoad, false)
})

test('W3 list keeps disabled writing-plans out and codebase-design in auto', () => {
  assert.equal(AUTO_SKILLS.includes('codebase-design'), true)
  assert.equal(AUTO_SKILLS.includes('writing-plans'), false)
  assert.equal(classifySkill(null).availability, 'missing')
})
