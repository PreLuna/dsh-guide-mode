import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AUTO_SKILLS,
  MODE_LEVELS,
  SKILL_EFFECTS,
  SKILL_EFFECT_TABLE,
  SKILL_FIT_TAGS,
  classifySkill,
  effectEntryFor,
  inferTaskTags,
  rankSkillCandidates,
  reviewSkill,
} from '../core/index.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

function userSkill(name, options = {}) {
  return {
    name,
    description: `${name} description`,
    invocation: { modelInvocable: options.model ?? true, userInvocable: options.user ?? true },
    source: options.source ?? 'user-dsh',
    provider: options.provider ?? 'dsh-skills-manager-external',
    path: `C:/skills/${name}/SKILL.md`,
  }
}

function bmadSkill(name) {
  return userSkill(name, { source: 'bundled', provider: 'bmad' })
}

function openspecSkill(name) {
  return userSkill(name, { source: 'bundled', provider: 'guide-openspec' })
}

function bodyHash(text) {
  const match = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
  const body = match ? text.slice(match[0].length) : text
  return `sha256:${createHash('sha256').update(body.trim()).digest('hex')}`
}

test('the effect table covers exactly the auto candidates', () => {
  assert.deepEqual(SKILL_EFFECT_TABLE.map((entry) => entry.name).sort(), [...AUTO_SKILLS].sort())
  assert.equal(new Set(SKILL_EFFECT_TABLE.map((entry) => entry.name)).size, SKILL_EFFECT_TABLE.length)
  for (const entry of SKILL_EFFECT_TABLE) {
    assert.ok(MODE_LEVELS.includes(entry.mode), `${entry.name} mode`)
    assert.ok(entry.effects.length > 0, `${entry.name} effects`)
    for (const effect of entry.effects) assert.ok(SKILL_EFFECTS.includes(effect), `${entry.name} effect ${effect}`)
    for (const tag of entry.fit) assert.ok(SKILL_FIT_TAGS.includes(tag), `${entry.name} fit ${tag}`)
    assert.ok(entry.reviewedAt && entry.reviewedBy, `${entry.name} review metadata`)
  }
})

test('vendored OpenSpec entries pin the body the host loader returns', () => {
  for (const name of ['openspec-explore', 'openspec-propose', 'openspec-update-change']) {
    const entry = effectEntryFor(name)
    assert.deepEqual([...entry.sources], ['bundled'])
    assert.deepEqual([...entry.providers], ['guide-openspec'])
    const text = readFileSync(join(repoRoot, 'guide-preset', 'skills', 'openspec', name, 'SKILL.md'), 'utf8')
    assert.equal(entry.contentHash, bodyHash(text), `${name} reviewed hash`)
  }
})

test('a reviewed read-only skill loads in discuss', () => {
  const result = classifySkill(userSkill('codebase-design'), { fit: 'recommended', mode: 'discuss' })
  assert.equal(result.permission, 'auto')
  assert.equal(result.effectReview.identity, 'reviewed')
  assert.equal(result.requiredMode, 'discuss')
  assert.equal(result.canLoad, true)
  assert.equal(result.canExecute, false)
})

test('plan and execute skills require their reviewed authorization level', () => {
  const researchDiscuss = classifySkill(userSkill('research'), { fit: 'recommended', mode: 'discuss' })
  assert.equal(researchDiscuss.canLoad, false)
  assert.equal(researchDiscuss.requiresMode, true)
  assert.ok(researchDiscuss.reasons.some((reason) => /需要 plan 授权/.test(reason)))

  const researchPlan = classifySkill(userSkill('research'), { fit: 'recommended', mode: 'plan' })
  assert.equal(researchPlan.canLoad, true)

  const tddPlan = classifySkill(userSkill('tdd'), { fit: 'recommended', mode: 'plan' })
  assert.equal(tddPlan.canLoad, false)
  assert.ok(tddPlan.reasons.some((reason) => /需要 execute 授权/.test(reason)))

  const tddExecute = classifySkill(userSkill('tdd'), { fit: 'recommended', mode: 'execute' })
  assert.equal(tddExecute.canLoad, true)
})

test('the effect table supplies side effects even when the model omits sideEffect', () => {
  const result = classifySkill(userSkill('research'), { fit: 'recommended', mode: 'plan' })
  assert.deepEqual(result.effect, ['plan-write', 'delegate', 'network'])
  assert.equal(result.requiresTaskAuthorization, true)
  assert.equal(result.canExecute, false)
})

test('unknown model-invocable skills fail closed to consent', () => {
  const result = classifySkill(userSkill('mystery'), { fit: 'recommended', mode: 'execute' })
  assert.equal(result.permission, 'consent')
  assert.equal(result.canLoad, false)
  assert.equal(result.effectReview.identity, 'unknown')
  assert.ok(result.reasons.some((reason) => /不在已审查效果表/.test(reason)))
})

test('a same-name skill from another source fails closed', () => {
  const overridden = classifySkill(userSkill('research', { source: 'project-agents' }), { fit: 'recommended', mode: 'plan' })
  assert.equal(overridden.permission, 'consent')
  assert.equal(overridden.canLoad, false)
  assert.equal(overridden.effectReview.identity, 'override')
  assert.ok(overridden.reasons.some((reason) => /同名覆盖/.test(reason)))
  assert.equal(reviewSkill(userSkill('research', { source: 'project-agents' })).reviewed, false)
})

test('the reviewed provider must match for bundled skills', () => {
  const otherProvider = classifySkill(userSkill('openspec-propose', { source: 'bundled', provider: 'filesystem' }), {
    fit: 'recommended',
    mode: 'plan',
  })
  assert.equal(otherProvider.permission, 'consent')
  assert.equal(otherProvider.effectReview.identity, 'override')
  assert.equal(otherProvider.requiredMode, 'plan')
})

test('an unreviewed provider serving a user source fails closed', () => {
  const result = classifySkill(userSkill('research', { provider: 'some-third-party-provider' }), {
    fit: 'recommended',
    mode: 'plan',
  })
  assert.equal(result.permission, 'consent')
  assert.equal(result.canLoad, false)
  assert.equal(result.effectReview.identity, 'override')
  assert.ok(result.reasons.some((reason) => /提供方/.test(reason)))
})

test('a reviewed content hash mismatch fails closed', () => {
  const result = classifySkill(openspecSkill('openspec-propose'), {
    fit: 'recommended',
    mode: 'plan',
    contentHashMatches: false,
  })
  assert.equal(result.canLoad, false)
  assert.equal(result.canExecute, false)
  assert.ok(result.reasons.some((reason) => /正文与审查版本不同/.test(reason)))
})

test('a user /name start is the escape hatch for consent and user skills', () => {
  const unknown = classifySkill(userSkill('mystery'), { fit: 'possible', mode: 'discuss', userStarted: true })
  assert.equal(unknown.permission, 'consent')
  assert.equal(unknown.requiresConsent, false)
  assert.equal(unknown.canLoad, true)

  const userOnly = classifySkill(userSkill('to-spec', { model: false, user: true }), {
    fit: 'recommended',
    mode: 'discuss',
    userStarted: true,
  })
  assert.equal(userOnly.permission, 'user')
  assert.equal(userOnly.canLoad, true)
  assert.equal(userOnly.canExecute, false)
})

test('a same-name override never loads, even after a /name start', () => {
  const overridden = classifySkill(userSkill('research', { source: 'project-agents' }), {
    fit: 'recommended',
    mode: 'plan',
    userStarted: true,
    skillConsent: 'once',
  })
  assert.equal(overridden.permission, 'consent')
  assert.equal(overridden.canLoad, false)
  assert.equal(overridden.canExecute, false)
  assert.equal(overridden.effectReview.identity, 'override')
})

test('a model-only high-impact skill cannot auto-load through the user-start list', () => {
  const result = classifySkill(userSkill('implement', { model: true, user: false }), {
    fit: 'recommended',
    mode: 'execute',
    authorization: { granted: true, scope: 'execute' },
  })
  assert.equal(result.permission, 'unavailable')
  assert.equal(result.canLoad, false)
  assert.equal(result.canExecute, false)
})

test('fit cannot turn consent or user into auto', () => {
  for (const fit of ['recommended', 'possible', 'unknown']) {
    const consent = classifySkill(userSkill('grill-me', { model: false, user: true }), { fit, mode: 'execute' })
    assert.equal(consent.permission, 'consent')
    const user = classifySkill(userSkill('to-spec', { model: false, user: true }), { fit, mode: 'execute' })
    assert.equal(user.permission, 'user')
  }
})

test('candidate preselection ranks by task tags, caps at three and excludes unknown skills', () => {
  const summaries = [
    userSkill('code-review'),
    userSkill('research'),
    userSkill('tdd'),
    userSkill('domain-modeling'),
    userSkill('mystery'),
    userSkill('codebase-design', { source: 'project-dsh' }),
  ]
  const tags = inferTaskTags('审查这次改动，并检查回归测试是否通过')
  assert.equal(tags.has('review'), true)
  assert.equal(tags.has('test'), true)

  const candidates = rankSkillCandidates(summaries, '审查这次改动，并检查回归测试是否通过', { mode: 'execute' })
  assert.ok(candidates.length > 0 && candidates.length <= 3)
  assert.equal(candidates[0].name, 'code-review')
  assert.ok(candidates.every((candidate) => candidate.reviewed === true))
  assert.ok(!candidates.some((candidate) => candidate.name === 'mystery'))
  assert.ok(!candidates.some((candidate) => candidate.name === 'codebase-design'))
})

test('candidate preselection falls back to a small generic set with no strong match', () => {
  const summaries = [userSkill('codebase-design'), userSkill('research'), userSkill('openspec-explore')]
  const candidates = rankSkillCandidates(summaries, '随便看看', { mode: 'discuss' })
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].name, 'codebase-design')
  assert.equal(candidates[0].fit, 'unknown')
  assert.equal(candidates[0].modeSatisfied, true)
})

test('candidate preselection returns nothing when every matching skill is unreviewed', () => {
  const candidates = rankSkillCandidates([userSkill('research', { source: 'project-agents' })], '研究一下', { mode: 'plan' })
  assert.deepEqual(candidates, [])
})
