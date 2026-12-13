/** Replay real DSH client assembly, including the reported command-only session. No model calls. */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { createHash } from 'node:crypto'

const [sdkArg, logArg, outputArg] = process.argv.slice(2)
const sdk = resolve(sdkArg), output = resolve(outputArg)
mkdirSync(output, { recursive: true })
const hashes = {}
const React = { memo: value => value, forwardRef: value => value, createContext: () => ({}),
  createElement: (tag, props, ...children) => ({ tag, props, children }), Component: class {} }
const store = { notifySubscribers(listeners) { for (const fn of listeners) fn() },
  createSnapshotStore(value) { return { getSnapshot: () => value, set(next) { value = next }, subscribe() { return () => {} } } } }
const require = name => name === 'react' ? React : name === '@deepseek-ai/cordis' ? { Service: class {} }
  : name === 'react/jsx-runtime' ? { jsx: React.createElement, jsxs: React.createElement }
  : name === '@deepseek-ai/dsh-client-store' ? store : {}
function loadClient(name, transform = source => source) {
  const source = readFileSync(join(sdk, `${name}-lib-client.js`), 'utf8')
  hashes[name] = createHash('sha256').update(source).digest('hex')
  let factory
  new Function('window', transform(source))({ __ModuleLoader__: { load(value) { factory = value.factory } } })
  return factory(require)
}
// Only the assembly layer is exercised; no editor, DOM, provider, RPC or UI input mocks.
const core = loadClient('dsh-client-ui-conversation', source => {
  const end = source.indexOf('const referenceSchema =')
  assert(end > 0)
  return source.slice(0, end) + 'return { ConversationNodeAssembler, ConversationEventRegistry, ConversationViewRegistry }; } });'
})
const chat = loadClient('dsh-client-ui-chat', source => source.replace('exports.EMPTY_CHAT_SNAPSHOT =',
  'exports.chatViewDefinition = chatViewDefinition; exports.commandDefinition = commandDefinition; exports.EMPTY_CHAT_SNAPSHOT ='))
const effects = []
const ctx = { effect(fn) { const cleanup = fn(); effects.push(cleanup); return () => cleanup?.() } }
function assembler(extra) {
  const events = new core.ConversationEventRegistry(ctx), views = new core.ConversationViewRegistry(ctx)
  events.register(chat.commandDefinition)
  if (extra) events.register(extra)
  views.register(chat.chatViewDefinition)
  const assembly = new core.ConversationNodeAssembler(events, views)
  assembly.activateTarget('chat')
  return assembly
}
let plugin, definition
new Function('window', readFileSync(new URL('../guide-preset/client.js', import.meta.url), 'utf8'))({ __ModuleLoader__: {
  load(value) { plugin = value.factory(require) },
} })
plugin.apply({ uiConversation: { events: { register(value) { definition = value } } },
  slots: { inject(_name, fn) { fn() }, register() {} } })
const rows = readFileSync(resolve(logArg), 'utf8').trim().split('\n').map(JSON.parse)
const entries = rows.filter(event => Number.isSafeInteger(event.seq)).map(event => ({ event }))
const original = assembler()
original.replaceWindow(entries, false); original.flush()
assert.equal(original.activityTargets().has('chat'), false, 'must reproduce the installed host empty-view bug')
const fixed = assembler(definition)
fixed.replaceWindow(entries, false); fixed.flush()
assert.equal(fixed.activityTargets().has('chat'), true)
const snapshot = fixed.snapshot('chat')
const visible = snapshot.order.map(key => snapshot.nodes.get(key))
assert.equal(visible.filter(node => node.kind === 'guide-command-history').length, 1)
const commands = visible.filter(node => node.kind === 'command')
const expectedRuns = entries.map(entry => entry.event).filter(event => event.type === 'command/run')
assert.equal(commands.length, expectedRuns.length)
for (const run of expectedRuns) {
  const command = commands.find(node => node.data.commandId === run.data.commandId)
  const done = entries.map(entry => entry.event).find(event => event.type === 'command/done' && event.data.commandId === run.data.commandId)
  assert.equal(command.data.args, run.data.args)
  assert.equal(command.data.outcome.kind, done.data.kind)
  assert.equal(command.data.outcome.text, done.data.text)
}
assert(commands.some(node => node.data.outcome.text.includes('W5 不存在')))
// Same output on a live append and after replay; unrelated commands keep native behavior.
const live = assembler(definition)
for (const entry of entries) { live.append(entry); live.flush() }
assert.equal(live.activityTargets().has('chat'), true)
assert.deepEqual(live.snapshot('chat').order, snapshot.order)
const other = assembler(definition)
other.replaceWindow([{ event: { type: 'command/run', seq: 0, time: 0, data: { name: 'goal', commandId: 'other', args: '' } } }], false)
other.flush()
assert.equal(other.activityTargets().has('chat'), false)
const result = { status: 'passed', source: resolve(logArg), nativeHashes: hashes,
  reproducedBlankBeforeFix: true, replayVisibleAfterFix: true, liveVisibleAfterFix: true,
  originalCommandsVisible: commands.length, unrelatedCommandsUnchanged: true, modelCalls: 0,
  note: 'Actual installed assembly and Chat builder; rendering functions are registered, DOM is checked separately.' }
writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result))
