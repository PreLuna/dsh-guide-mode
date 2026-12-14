import assert from 'node:assert/strict'
import { linkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'

const write = { tool: 'write', path: '资料/一 页.md' }
const shell = { tool: 'pwsh', command: 'Write-Output  123' }
async function setup(ask) {
  const cards = []
  const h = diskHarness({ questions: {
    async ask(card) {
      cards.push(card)
      return ask ? ask(card) : { status: 'answered', choiceId: 'continue' }
    },
  } })
  await h.command('setup 第一个项目')
  await h.command('delegate execute W1')
  const show = (actions, extra) => h.call('guide_ask', { kind: 'checkpoint', question: '准备一份说明。', actions, ...extra })
  return { h, show, cards }
}

test('card and guard bind the same file, method, shell and command, without logging command arguments', async () => {
  const { h, show, cards } = await setup()
  const result = await show([write, shell], { options: [{ id: 'continue', label: '取消' }], allowCustom: true })
  assert.equal(result.status, 'answered')
  assert.ok(cards[0].question.includes(write.path))
  assert.ok(cards[0].question.includes(shell.command))
  assert.deepEqual(cards[0].options.map(x => x.label), ['继续', '先讨论'])
  assert.equal(cards[0].allowCustom, false)
  assert.equal(JSON.stringify(h.session.events).includes(shell.command), false)
  assert.equal(JSON.stringify(result).includes(shell.command), false)
  assert.equal((await h.call('write', { file_path: join(h.cwd, write.path) })).status, 'admitted')
  assert.equal((await h.call('write', { path: write.path })).status, 'admitted')
  assert.equal((await h.call(shell.tool, { command: shell.command })).status, 'admitted')
  for (const [name, args] of [
    ['edit', { file_path: write.path }],
    ['write', { file_path: '资料/别的文件.md' }],
    ['bash', { command: shell.command }],
    ['pwsh', { command: shell.command.replace('  ', ' ') }],
    ['pwsh', { command: shell.command, workdir: '..' }],
    ['pwsh', { command: shell.command, env: {} }],
    ['pwsh', {}],
  ]) assert.match((await h.call(name, args)).message, /GUIDE_CHECKPOINT_SCOPE/)
})

test('missing, mixed, protected, ambiguous or credential-bearing actions never reach the card', async () => {
  const { h, show, cards } = await setup()
  for (const actions of [
    undefined, null, [], Array(13).fill(write), [null], [{ tool: 'run' }],
    [{ ...write, command: 'echo hi' }], [{ tool: 'pwsh', path: 'file' }],
    [{ ...shell, command: 'example --password=example' }],
    [{ ...shell, command: 'echo hi\nother' }], [{ ...shell, command: 'echo \u202Efoo' }],
    [{ ...shell, command: 'a'.repeat(2000) }],
    ...['../file', 'x/../file', 'data/*', '.guide/PROJECT.md', '.git/config', 'name:stream', join(h.cwd, 'file')]
      .map(path => [{ tool: 'edit', path }]),
  ]) assert.match((await show(actions)).message, /GUIDE_CHECKPOINT_ACTIONS/)
  assert.equal(cards.length, 0)
  assert.equal(h.state().checkpoint, null)
  assert.match((await h.call('write', { path: write.path })).message, /GUIDE_CHECKPOINT_REQUIRED/)
})

test('a replacement clears the old list and stale replies cannot confirm a new turn', async () => {
  const { h, show } = await setup(async () => {
    assert.equal(h.state().checkpoint, null)
    return { status: 'answered', choiceId: 'continue' }
  })
  await show([write])
  assert.equal((await h.call('write', { path: write.path })).status, 'admitted')
  await show([shell])
  assert.match((await h.call('write', { path: write.path })).message, /GUIDE_CHECKPOINT_SCOPE/)
  const changed = await setup(async () => {
    const { events } = changed.h.session
    events.push({ type: 'user/message', seq: events.length, data: { source: { kind: 'user' }, content: [] } })
    return { status: 'answered', choiceId: 'continue' }
  })
  assert.equal((await changed.show([write])).status, 'checkpoint-failed')
  assert.equal(changed.h.state().checkpoint, null)
})

test('a link introduced after approval cannot redirect a file operation', async () => {
  const { h, show } = await setup()
  await show([{ tool: 'edit', path: 'page.md' }])
  writeFileSync(join(h.cwd, 'other.md'), 'original')
  linkSync(join(h.cwd, 'other.md'), join(h.cwd, 'page.md'))
  assert.match((await h.call('edit', { file_path: 'page.md' })).message, /GUIDE_CHECKPOINT_SCOPE/)
})

test('delegated discuss retains the delegation but requires a new card. Ordinary execute has no list', async () => {
  const { h, show } = await setup(() => ({ status: 'answered', choiceId: 'discuss' }))
  await show([write])
  assert.equal(h.state().mode, 'discuss')
  assert.equal(h.state().delegation.scope, 'execute')
  assert.equal(h.state().paused, false)
  await h.call('guide_mode', { to: 'execute' })
  assert.match((await h.call('write', { path: write.path })).message, /GUIDE_CHECKPOINT_REQUIRED/)
  await h.command('execute W1')
  assert.match((await show([write])).message, /GUIDE_CHECKPOINT_ACTIONS/)
  assert.equal((await h.call('write', { path: 'other.md' })).status, 'admitted')
})
