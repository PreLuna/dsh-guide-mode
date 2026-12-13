import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diskHarness } from './runtime-harness.mjs'
import { effectEntryFor } from '../engine/index.js'
import { isProtectedSearchRoot } from '../skill-access.js'

const presetRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

function summary(name, options = {}) {
  return {
    name,
    description: `${name} description`,
    ...options.whenToUse === undefined ? {} : { whenToUse: options.whenToUse },
    invocation: { modelInvocable: options.model ?? true, userInvocable: options.user ?? true },
    source: options.source ?? 'user-dsh',
    provider: options.provider ?? 'dsh-skills-manager-external',
    path: `C:/skills/${name}/SKILL.md`,
  }
}

function catalog(entries) {
  const gets = []
  return {
    gets,
    skills: {
      async list() { return entries.map((entry) => ({ ...entry })) },
      async get(name) {
        gets.push(name)
        const entry = entries.find((candidate) => candidate.name === name)
        if (!entry) throw new Error(`missing ${name}`)
        return { ...entry, content: entry.content ?? `# ${name}\n\nmethod body` }
      },
    },
  }
}

function bodyOf(text) {
  const match = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
  const body = match ? text.slice(match[0].length) : text
  return body.trim()
}

function hashOf(content) {
  return `sha256:${createHash('sha256').update(content).digest('hex')}`
}

async function setup(skills) {
  const h = diskHarness({ skills })
  await h.command('setup 技能适配')
  return h
}

test('a reviewed read-only skill loads in discuss and keeps the host summary fields', async () => {
  const entry = summary('codebase-design', { whenToUse: '设计术语' })
  const { skills, gets } = catalog([entry])
  const h = await setup(skills)
  const loaded = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'codebase-design', fit: 'recommended' })
  assert.equal(loaded.status, 'loaded', JSON.stringify(loaded))
  assert.deepEqual(gets, ['codebase-design'])
  assert.equal(loaded.skill.whenToUse, '设计术语')
  assert.equal(loaded.skill.source, 'user-dsh')
  assert.equal(loaded.skill.provider, 'dsh-skills-manager-external')
  assert.equal(loaded.skill.requiredMode, 'discuss')
  assert.equal(loaded.skill.effectReview.reviewed, true)
})

test('a side-effect skill without its authorization level returns authorization-required and never loads', async () => {
  const { skills, gets } = catalog([summary('research')])
  const h = await setup(skills)
  const denied = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'research', fit: 'recommended' })
  assert.equal(denied.status, 'authorization-required', JSON.stringify(denied))
  assert.match(denied.nextCommand, /\/guide-mode plan W1/)
  assert.equal(denied.skill.canLoad, false)
  assert.deepEqual(gets, [])
  const retried = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'research', fit: 'recommended' })
  assert.equal(retried.status, 'fallback')
  assert.deepEqual(gets, [])
})

test('plan authorization admits a reviewed plan skill and execute authorization admits tdd', async () => {
  const { skills, gets } = catalog([summary('research'), summary('tdd')])
  const h = await setup(skills)
  await h.command('plan W1')
  const research = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'research', fit: 'recommended' })
  assert.equal(research.status, 'loaded', JSON.stringify(research))
  const tddInPlan = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'tdd', fit: 'recommended' })
  assert.equal(tddInPlan.status, 'authorization-required')
  await h.command('execute W1')
  const tdd = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'tdd', fit: 'recommended' })
  assert.equal(tdd.status, 'loaded', JSON.stringify(tdd))
  assert.deepEqual(gets, ['research', 'tdd'])
})

test('an unknown skill fails closed to consent and user /name remains the escape hatch', async () => {
  const { skills, gets } = catalog([summary('mystery')])
  const h = await setup(skills)
  const denied = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'mystery', fit: 'recommended' })
  assert.equal(denied.status, 'consent-required', JSON.stringify(denied))
  assert.deepEqual(gets, [])
  h.session.events.push({ seq: h.session.events.length, type: 'user/message', data: { source: { kind: 'skill-invocation', name: 'mystery' } } })
  const loaded = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'mystery', fit: 'recommended' })
  assert.equal(loaded.status, 'loaded', JSON.stringify(loaded))
  assert.deepEqual(gets, ['mystery'])
})

test('a same-name skill from another source fails closed before loading', async () => {
  const { skills, gets } = catalog([summary('research', { source: 'project-agents' })])
  const h = await setup(skills)
  await h.command('plan W1')
  const denied = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'research', fit: 'recommended' })
  assert.equal(denied.status, 'review-required', JSON.stringify(denied))
  assert.match(JSON.stringify(denied.skill.reasons), /同名覆盖/)
  assert.deepEqual(gets, [])
})

test('a vendored OpenSpec skill loads only when its reviewed hash matches', async () => {
  const text = readFileSync(join(presetRoot, 'skills', 'openspec', 'openspec-propose', 'SKILL.md'), 'utf8')
  const body = bodyOf(text)
  assert.equal(effectEntryFor('openspec-propose').contentHash, hashOf(body))

  const good = catalog([{ ...summary('openspec-propose', { source: 'bundled', provider: 'guide-openspec' }), content: body }])
  const h1 = await setup(good.skills)
  await h1.command('plan W1')
  const loaded = await h1.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'openspec-propose', fit: 'recommended' })
  assert.equal(loaded.status, 'loaded', JSON.stringify(loaded))

  const bad = catalog([{ ...summary('openspec-propose', { source: 'bundled', provider: 'guide-openspec' }), content: `${body}\ntampered` }])
  const h2 = await setup(bad.skills)
  await h2.command('plan W1')
  const denied = await h2.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'openspec-propose', fit: 'recommended' })
  assert.equal(denied.status, 'review-required', JSON.stringify(denied))
  assert.match(JSON.stringify(denied), /正文与审查版本不同/)
  assert.equal((await h2.project()).skillEvents.length, 0)
})

test('poor fit refuses before loading and prepare does not consume the single attempt', async () => {
  const { skills, gets } = catalog([summary('research')])
  const h = await setup(skills)
  const poor = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'research', fit: 'poor' })
  assert.equal(poor.status, 'fit-poor')
  assert.deepEqual(gets, [])
  const h2 = await setup(catalog([summary('research')]).skills)
  const prepared = await h2.call('guide_prepare', { action: 'prepare', workItemId: 'W1', skillName: 'research' })
  assert.equal(prepared.status, 'prepared')
  const denied = await h2.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'research' })
  assert.equal(denied.status, 'authorization-required')
})

test('skillName omitted returns at most three reviewed candidates with catalog counts', async () => {
  const entries = [
    summary('code-review'),
    summary('research'),
    summary('tdd'),
    summary('mystery'),
    summary('codebase-design', { source: 'project-dsh' }),
  ]
  const h = await setup(catalog(entries).skills)
  const result = await h.call('guide_prepare', {
    action: 'prepare',
    workItemId: 'W1',
    context: '审查这次改动并检查回归测试',
  })
  assert.equal(result.status, 'skill-required', JSON.stringify(result))
  assert.ok(result.available.length > 0 && result.available.length <= 3)
  assert.equal(result.available[0].name, 'code-review')
  assert.ok(result.available.every((candidate) => candidate.reviewed === true))
  assert.equal(result.catalog.visible, 5)
  assert.ok(result.catalog.reviewed < result.catalog.visible)
  assert.equal(result.catalog.unreviewed, result.catalog.visible - result.catalog.reviewed)
})

test('the raw skill tool cannot bypass the effect table or the authorization gate', async () => {
  const h = await setup(catalog([summary('research')]).skills)
  const blocked = await h.call('skill', { name: 'research' })
  assert.equal(blocked.status, 'guarded')
  assert.match(blocked.message, /GUIDE_SKILL_USE_PREPARE/)
})

test('an unreviewed skill body cannot be read directly; a loaded skill becomes readable', async () => {
  const home = homedir().replaceAll('\\', '/')
  const entry = { ...summary('research'), path: `${home}/.dsh/skills/research/SKILL.md` }
  const h = await setup(catalog([entry]).skills)
  await h.command('plan W1')
  const blocked = await h.call('read', { file_path: entry.path })
  assert.equal(blocked.status, 'guarded')
  assert.match(blocked.message, /GUIDE_SKILL_READ_BLOCKED/)
  assert.equal((await h.call('read', { file_path: 'README.md' })).status, 'admitted')
  assert.equal((await h.call('read', { file_path: `${home}/.dsh//skills/research/SKILL.md` })).status, 'guarded')
  assert.equal((await h.call('glob', { path: `${home}/.dsh/skills`, pattern: '**/*.md' })).status, 'guarded')
  assert.equal((await h.call('grep', { path: `${home}/.dsh`, pattern: 'name' })).status, 'guarded')
  assert.equal((await h.call('grep', { path: home, pattern: 'name' })).status, 'guarded')
  assert.equal((await h.call('read', { file_path: join(presetRoot, 'skills', 'openspec', 'openspec-propose', 'SKILL.md') })).status, 'guarded')
  const loaded = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'research', fit: 'recommended' })
  assert.equal(loaded.status, 'loaded', JSON.stringify(loaded))
  assert.equal((await h.call('read', { file_path: entry.path })).status, 'admitted')
  assert.equal((await h.call('read', { file_path: `${home}/.dsh/skills/research/references/notes.md` })).status, 'admitted')
})

test('a loaded flat skill does not widen the whole skill root', async () => {
  const home = homedir().replaceAll('\\', '/')
  const flatPath = `${home}/.dsh/skills/research.md`
  const h = await setup(catalog([{ ...summary('research'), path: flatPath }]).skills)
  await h.command('plan W1')
  const loaded = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'research', fit: 'recommended' })
  assert.equal(loaded.status, 'loaded', JSON.stringify(loaded))
  assert.equal((await h.call('read', { file_path: flatPath })).status, 'admitted')
  assert.equal((await h.call('read', { file_path: `${home}/.dsh/skills/tdd/SKILL.md` })).status, 'guarded')
})

test('a pathless search checks its default cwd instead of silently reading skill roots', async () => {
  const h = await setup(catalog([]).skills)
  // The harness cwd is a fresh temp directory, not an ancestor of any skill root.
  assert.equal((await h.call('grep', { pattern: 'name' })).status, 'admitted')
  assert.equal((await h.call('glob', { pattern: '**/*.md' })).status, 'admitted')
  assert.equal(isProtectedSearchRoot(presetRoot), true)
  assert.equal(isProtectedSearchRoot(join(homedir(), 'Downloads')), false)
})

test('a missing skill is unavailable and a user-only skill asks for a /name start', async () => {
  const { skills } = catalog([summary('to-spec', { model: false, user: true })])
  const h = await setup(skills)
  assert.equal((await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'nope' })).status, 'unavailable')
  const userOnly = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'to-spec', fit: 'recommended' })
  assert.equal(userOnly.status, 'user-start-required', JSON.stringify(userOnly))
  h.session.events.push({ seq: h.session.events.length, type: 'user/message', data: { source: { kind: 'skill-invocation', name: 'to-spec' } } })
  const loaded = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'to-spec', fit: 'recommended' })
  assert.equal(loaded.status, 'loaded', JSON.stringify(loaded))
})

test('/name is a same-turn escape hatch; a later user turn needs a new explicit start', async () => {
  const h = await setup(catalog([summary('mystery')]).skills)
  h.session.events.push({ seq: h.session.events.length, type: 'user/message', data: { source: { kind: 'skill-invocation', name: 'mystery' } } })
  const started = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'mystery', fit: 'recommended' })
  assert.equal(started.status, 'loaded', JSON.stringify(started))
  h.session.events.push({ seq: h.session.events.length, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '继续' }] } })
  const later = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'mystery', fit: 'recommended' })
  assert.equal(later.status, 'consent-required', JSON.stringify(later))
})

test('a grant invalidated by a criteria change cannot load a side-effect skill', async () => {
  const h = await setup(catalog([summary('research')]).skills)
  await h.command('plan W1')
  await h.call('guide_update', { action: 'revise_work_item', payload: { id: 'W1', completionCriteria: '新的完成标准' } })
  const denied = await h.call('guide_prepare', { action: 'load', workItemId: 'W1', skillName: 'research', fit: 'recommended' })
  assert.equal(denied.status, 'authorization-required', JSON.stringify(denied))
  assert.match(denied.message, /GUIDE_AUTH_REQUIRED/)
})

test('turnSeq advances for every user message including /name injection', async () => {
  const h = await setup(catalog([]).skills)
  const start = h.state().turnSeq
  h.session.events.push({ seq: h.session.events.length, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '继续' }] } })
  const afterUser = h.state().turnSeq
  assert.ok(afterUser > start)
  h.session.events.push({ seq: h.session.events.length, type: 'user/message', data: { source: { kind: 'skill-invocation', name: 'research' } } })
  assert.ok(h.state().turnSeq > afterUser)
})
