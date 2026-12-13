/* The generated bundle must load, expose the panel face, take over the task
 * tab and restore it on dispose. Pure registry behavior lives in core.test.mjs;
 * the rendered band lives in filter.test.mjs. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const fakeReact = {
  Component: class Component { constructor(props) { this.props = props; this.state = {} } },
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
  useMemo: factory => factory(),
  useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
}
let plugin
globalThis.window = {
  __ModuleLoader__: {
    load({ factory }) {
      plugin = factory((name) => {
        assert.equal(name, 'react')
        return fakeReact
      })
    },
  },
}
new Function('window', readFileSync(new URL('../client.js', import.meta.url), 'utf8'))(window)
assert.ok(plugin, 'the bundle registers a factory')

function environment({ late = false } = {}) {
  const services = new Map()
  const listeners = new Set()
  const descriptor = { component: function Original() {} }
  services.set('sessions', { list: { getSnapshot: () => ({ byId: {}, ids: [] }), subscribe: () => () => {} } })
  services.set('betterSidebar', {
    getTab: id => (id === 'subagent' && (!late || descriptor.registered === true) ? descriptor : undefined),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    announce() { for (const listener of [...listeners]) listener() },
  })
  const ctx = {
    provide(name, value) { services.set(name, value) },
    get(name) { return services.get(name) },
    inject(_deps, callback) { return { dispose: callback({ get: name => services.get(name) }) ?? (() => {}) } },
    effect(callback) { const cleanup = callback(); return { dispose: typeof cleanup === 'function' ? cleanup : () => {} } },
  }
  return { ctx, services, descriptor }
}

test('apply provides the panel face and wraps the subagent tab', () => {
  const { ctx, services, descriptor } = environment()
  const dispose = plugin.apply(ctx)
  const adapter = services.get('guideSidebarAdapter')
  assert.ok(adapter, 'guideSidebarAdapter is provided')
  assert.equal(adapter.getState().mode, 'active')
  assert.equal(descriptor.component[plugin.__internals.WRAPPER], true)

  const offFilter = adapter.registerTaskFilter((entry, summary) => (entry?.label ?? summary?.displayTitle ?? '').startsWith('指导: '))
  const offSection = adapter.registerTaskSection({ id: 'guide:threads', order: 10, component: function Section() {} })
  assert.deepEqual(adapter.getTaskSections().map(row => row.id), ['guide:threads'])
  offSection()
  offFilter()

  dispose()
  assert.equal(descriptor.component.name, 'Original', 'dispose restores the original component')
})

test('a late subagent registration still activates the takeover', () => {
  const { ctx, services, descriptor } = environment({ late: true })
  const dispose = plugin.apply(ctx)
  const adapter = services.get('guideSidebarAdapter')
  assert.equal(adapter.getState().mode, 'native')
  assert.equal(adapter.getState().reason, 'subagent-tab-unavailable')
  descriptor.registered = true
  services.get('betterSidebar').announce()
  assert.equal(adapter.getState().mode, 'active')
  assert.equal(descriptor.component[plugin.__internals.WRAPPER], true)
  dispose()
  assert.equal(descriptor.component.name, 'Original')
})

test('a missing better-sidebar service reports native rather than crashing', () => {
  const services = new Map()
  services.set('sessions', { list: { getSnapshot: () => ({ byId: {}, ids: [] }), subscribe: () => () => {} } })
  const ctx = {
    provide(name, value) { services.set(name, value) },
    get(name) { return services.get(name) },
    inject(_deps, callback) { return { dispose: callback({ get: name => services.get(name) }) ?? (() => {}) } },
    effect(callback) { const cleanup = callback(); return { dispose: typeof cleanup === 'function' ? cleanup : () => {} } },
  }
  plugin.apply(ctx)
  const state = services.get('guideSidebarAdapter').getState()
  assert.equal(state.mode, 'native')
  assert.equal(state.reason, 'better-sidebar-unavailable')
})
