/**
 * Client composer slash source: candidate/insert/Enter contract without a
 * browser. The real menu rendering is a UI acceptance item; this test pins the
 * data and Host-route behavior.
 */
import assert from 'node:assert'
import { readFileSync } from 'node:fs'

const requests = []
globalThis.window = {
  document: { baseURI: 'http://host/' },
  __ModuleLoader__: undefined,
}
globalThis.fetch = async (url, init) => {
  requests.push({ url: String(url), body: JSON.parse(init.body) })
  if (String(url).endsWith('/guide/api/skills')) {
    return { ok: true, json: async () => ({ ok: true, value: { skills: [
      { name: 'guide', description: '项目陪同者', modelInvocable: true },
      { name: 'openspec-propose', description: '提案', modelInvocable: true },
    ] } }) }
  }
  return { ok: true, json: async () => ({ ok: true, value: { kind: 'success' } }) }
}

let plugin
window.__ModuleLoader__ = {
  load({ factory }) {
    plugin = factory((name) => {
      assert.equal(name, 'react')
      return { createElement: (tag, props, ...children) => ({ tag, props, children }) }
    })
  },
}
new Function('window', readFileSync(new URL('../client.js', import.meta.url), 'utf8'))(window)
assert.ok(plugin, 'the client bundle must register')

let consumed = 0
let registered = null
const guideSession = 'guide-1'
const ctx = {
  effect(fn) { const dispose = fn(); return () => dispose?.() },
  inputTriggers: { registerSource(source) { registered = source; return () => { registered = null } } },
  uiConversation: { events: { register() {} } },
  slots: { inject(_name, callback) { callback() }, register() { return () => {} } },
  sessions: {
    subagentAddress(id) {
      return id === guideSession
        ? { parentSessionId: 'parent-1', childSessionId: id, mode: 'continuable' } : undefined
    },
    list: { getSnapshot: () => ({ byId: { [guideSession]: { displayTitle: '指导: 测试' } } }) },
    binding(id) { return id === guideSession ? {} : undefined },
    scope(id) { return id === guideSession ? { bail() { consumed += 1; return true } } : undefined },
    using(_id, _options, callback) {
      return callback({ binding: { session: { getSnapshot: () => ({ openState: 'open' }) } } })
    },
  },

}
plugin.apply(ctx)
assert.ok(registered, 'apply must register the guide slash source')

const rows = await registered.candidates({ sessionId: guideSession }, { query: '', signal: AbortSignal.timeout(1000) })
assert(rows.some(row => row.name === 'guide-mode'), 'the guide-mode row must be offered')
assert(rows.some(row => row.name === 'guide' && row.value === 'skill:guide'), 'user-invocable skills must be offered')
assert.equal(requests[0].body.childId, guideSession)
assert.match(requests[0].url, /\/guide\/api\/skills$/)
assert.deepEqual(registered.onPick({ candidate: { value: 'command:discuss' } }), { text: '/guide-mode discuss ' })
assert.deepEqual(registered.onPick({ candidate: { value: 'skill:guide' } }), { text: '/guide ' })

const foreign = await registered.candidates({ sessionId: 'other' }, { query: '', signal: AbortSignal.timeout(1000) })
assert.deepEqual(foreign, [], 'non-guide sessions must not see the guide source')

assert.equal(await registered.matchEnter({ sessionId: guideSession }, '/guide-mode discuss', new AbortController().signal, { attachments: 0 }), 'handled')
assert.equal(consumed, 1, 'the source must consume the command draft')
assert.equal(requests.length, 2)
assert.match(requests[1].url, /\/guide\/api\/command$/)
assert.deepEqual(requests[1].body, { sessionId: 'parent-1', childId: guideSession, line: '/guide-mode discuss' })
assert.equal(await registered.matchEnter({ sessionId: guideSession }, '/help', new AbortController().signal), undefined)
assert.equal(await registered.matchEnter({ sessionId: 'other' }, '/guide-mode discuss', new AbortController().signal), undefined)

// A rejected route is a visible command failure, not a silent fallback to the
// model prompt path; it must not consume the input.
globalThis.fetch = async () => ({ ok: false, json: async () => ({ ok: false }) })
await assert.rejects(registered.matchEnter({ sessionId: guideSession }, '/guide-mode discuss', new AbortController().signal), /没有送达宿主|命令未执行/)
assert.equal(consumed, 1, 'a rejected route must not consume the command draft')

console.log('guide-preset composer slash source: all checks passed')
