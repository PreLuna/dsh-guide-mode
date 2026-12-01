import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { diskHarness } from './runtime-harness.mjs'
import * as feedbackHost from '../feedback-host.js'

test('root feedback entry has no model services and preset retains its own engine entry', () => {
  assert.equal(feedbackHost.inject, undefined)
  const forbidden = new Proxy({}, { get() { throw Error('feedback root accessed an agent service') } })
  feedbackHost.apply(forbidden)
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  assert.equal(manifest.exports['.'], './feedback-host.js')
  assert.equal(manifest.exports['./engine'], './index.js')
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(patch, /- id: guide-command-feedback\s+name: '@local\/dsh-guide-preset'/)
  assert.match(patch, /- id: guide-engine\s+name: '@local\/dsh-guide-preset\/engine'/)
})

function client() {
  let plugin, definition, renderer
  const window = { __ModuleLoader__: { load({ factory }) { plugin = factory(name => {
    assert.equal(name, 'react')
    return { createElement: (tag, props, ...children) => ({ tag, props, children }) }
  }) } } }
  new Function('window', readFileSync(new URL('../client.js', import.meta.url), 'utf8'))(window)
  plugin.apply({ uiConversation: { events: { register(value) { definition = value } } },
    slots: { inject(_name, register) { register() }, register(_spec, value) { renderer = value } } })
  return { definition, renderer }
}

test('guide command history heading replays from durable events without model messages', () => {
  const { definition, renderer } = client()
  const matches = [11, 16].map(seq => {
    const event = { seq, type: 'command/run', data: { name: 'guide-mode', commandId: `c-${seq}`, args: ' plan W5 核对当前项目' } }
    return { event, location: { kind: 'session' }, ...definition.match['command/run'](event) }
  })
  assert.equal(matches[0].id, matches[1].id)
  const context = { key: 'guide-history', id: 'guide-mode', matches, state: definition.start() }
  assert.deepEqual(definition.update(context), context.state)
  const node = definition.buildViewNode(context)
  assert.equal(node.kind, 'guide-command-history')
  assert.equal(node.visibility, 'visible')
  assert(node.anchorSeq < 11)
  assert.equal(definition.match['command/run']({ type: 'command/run', data: { name: 'goal' } }), null)
  assert.match(JSON.stringify(renderer()), /下方显示你发送的指令及处理结果/)
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  assert.equal(manifest.exports['./client'], './client.js')
  assert(manifest.files.includes('client.js'))
  assert(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-chat'))
})

test('unknown work item reports actual workspace and choices without granting or forwarding', async () => {
  const h = diskHarness()
  await h.command('setup 求和测试项目')
  const project = join(h.cwd, '.guide/PROJECT.md'), bytes = readFileSync(project)
  const result = await h.command('plan W5 说明已完成什么，不要改代码')
  assert.equal(result.kind, 'error')
  assert(result.text.includes(h.cwd))
  assert.match(result.text, /W5 不存在/)
  assert.match(result.text, /W1：/)
  assert.match(result.text, /没有新增授权/)
  assert.deepEqual(readFileSync(project), bytes)
  assert.equal(h.state().grant, null)
  assert.equal(h.followups.length, 0)
})

test('invalid command cannot migrate a legacy project or create a new project', async () => {
  const h = diskHarness()
  assert.match((await h.command('plan W5 核对')).text, /当前目录没有指导项目/)
  assert.equal(existsSync(join(h.cwd, '.guide')), false)
  await h.command('setup 旧格式测试')
  const file = join(h.cwd, '.guide/PROJECT.md')
  const text = readFileSync(file, 'utf8').replace('"schema": 2', '"schema": 1')
  assert.match(text, /"schema": 1/)
  writeFileSync(file, text)
  const before = readdirSync(join(h.cwd, '.guide'))
  assert.equal((await h.command('plan W5 附带任务')).kind, 'error')
  assert.equal(readFileSync(file, 'utf8'), text)
  assert.deepEqual(readdirSync(join(h.cwd, '.guide')), before)
  assert.equal(h.followups.length, 0)
})
