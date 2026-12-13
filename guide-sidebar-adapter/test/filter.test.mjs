/**
 * Task-page render contract: filtering, descriptor wrapping and the section
 * band. The real task page remains a GUI acceptance item; this pins the DOM
 * shape and the data the upstream component (and each section) receives.
 */
import assert from 'node:assert'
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
assert.ok(plugin)
const {
  createTaskRegistry, taskSnapshot, sessionFacade, patchSubagentTab, WRAPPER,
} = plugin.__internals

const LABEL_PREFIX = '指导: '
const labelFilter = (entry, summary) => (entry?.label ?? summary?.displayTitle ?? '').startsWith(LABEL_PREFIX)

const snapshot = {
  ids: ['main', 'guide', 'guide-child', 'worker'],
  byId: {
    main: { id: 'main', displayTitle: '主会话' },
    guide: { id: 'guide', displayTitle: '指导: 测试', parentId: 'main' },
    'guide-child': { id: 'guide-child', displayTitle: '普通子代理', parentId: 'guide', origin: 'subagent' },
    worker: { id: 'worker', displayTitle: '普通子代理', parentId: 'main', origin: 'subagent' },
  },
  projectionsBySession: {
    main: { values: { subagentCatalog: [{ id: 'guide', label: '指导: 测试' }, { id: 'worker', label: '普通子代理' }] } },
    guide: { values: { subagentCatalog: [{ id: 'guide-child', label: '普通子代理' }] } },
    'guide-child': {},
    worker: {},
  },
}

const registry = createTaskRegistry()
assert.equal(taskSnapshot(snapshot, registry), snapshot, 'no filters returns the original snapshot')
const offFilter = registry.registerTaskFilter(labelFilter)
const filtered = taskSnapshot(snapshot, registry)
assert.deepEqual(filtered.ids, ['main', 'worker'])
assert.deepEqual(Object.keys(filtered.byId).sort(), ['main', 'worker'])
assert.deepEqual(Object.keys(filtered.projectionsBySession).sort(), ['main', 'worker'])
assert.deepEqual(filtered.projectionsBySession.main.values.subagentCatalog.map(entry => entry.id), ['worker'])
assert.equal(filtered.byId.guide.displayTitle, '指导: 测试', 'direct session lookup stays addressable')
assert.equal(snapshot.projectionsBySession.main.values.subagentCatalog.length, 2, 'the source snapshot is untouched')
assert.throws(() => { filtered.byId.main = null }, /read-only/)

const list = { getSnapshot: () => snapshot, subscribe: () => () => {} }
const sessions = sessionFacade({ list, binding() { return this } }, registry)
assert.deepEqual(sessions.list.getSnapshot().ids, ['main', 'worker'])
assert.equal(typeof sessions.list.subscribe(() => {}), 'function')

const descriptor = { component: function Original() {} }
const service = { getTab: id => (id === 'subagent' ? descriptor : undefined) }
const rawContext = { locale: { bind: () => () => '指导对话' } }
assert.equal(typeof patchSubagentTab(service, registry, rawContext), 'function')
const wrapped = descriptor.component
assert.equal(wrapped[WRAPPER], true)

const props = { ctx: { sessions: { list }, keep: 'raw' }, scope: { sessionId: 'main' } }
let node = wrapped(props)
assert.equal(node.props['data-guide-tasks-adapter'], '')
const boundary = node.children[0].children[0]
const page = boundary.children[0]
assert.equal(page.type.name, 'Original')
assert.notEqual(page.props.ctx, props.ctx, 'the original task page receives a scoped context')
assert.deepEqual(page.props.ctx.sessions.list.getSnapshot().ids, ['main', 'worker'])
assert.equal(page.props.ctx.keep, 'raw')
const sectionsElement = node.children[1]
assert.equal(sectionsElement.type.name, 'GuidanceSections')
assert.equal(sectionsElement.type(sectionsElement.props), null, 'no sections, no band')

function Section() { return null }
const offSection = registry.registerTaskSection({ id: 'guide:threads', order: 10, title: () => '指导对话', component: Section })
node = wrapped(props)
const band = node.children[1].type(node.children[1].props)
assert.equal(band.props['data-guide-task-sections'], '')
assert.equal(band.children.length, 1)
const sectionEl = band.children[0].children[0]
assert.equal(sectionEl.props['data-task-section'], 'guide:threads')
assert.equal(sectionEl.children[0].children[0], '指导对话')
const contribution = sectionEl.children[1]
assert.equal(contribution.type, Section)
assert.equal(contribution.props.ctx, rawContext, 'sections see the unfiltered context')
assert.equal(contribution.props.scope, props.scope)

offSection()
assert.equal(wrapped(props).children[1].type(wrapped(props).children[1].props), null, 'unregistering removes the band')

const adopt = patchSubagentTab(service, registry, rawContext)
assert.equal(typeof adopt, 'function', 'a repeated patch adopts the existing wrapper')
assert.equal(descriptor.component, wrapped, 'the same registry never double-wraps')
adopt()
assert.equal(descriptor.component.name, 'Original')

offFilter()
assert.equal(taskSnapshot(snapshot, registry), snapshot)
console.log('guide-sidebar-adapter render contract: all checks passed')
