/* Client half of the optional better-sidebar takeover.
 *
 * The panel owns the contributions (one label filter, one guidance section);
 * this half owns the task page. `scripts/build.mjs` inlines core.js and writes
 * client.js; edit this source, never the generated bundle.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-guide-sidebar-adapter',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    /**
 * Task-page registry and session facade for the optional better-sidebar
 * takeover.
 *
 * The panel owns the contributions (one label filter, one guide section); the
 * client half owns the task page. Keeping the model here, as plain JavaScript
 * with no browser globals, lets the unit tests exercise filtering, ordering,
 * identity and disposal without a running page. `scripts/build.mjs` inlines
 * this file into `client.js`; edit this source, never the generated bundle.
 */

/** The task-page contribution registry the panel talks to. */
function createTaskRegistry() {
  const filters = new Set(), sections = new Map(), listeners = new Set()
  let revision = 0
  const notify = () => { revision++; for (const listener of [...listeners]) { try { listener() } catch {} } }
  return {
    version: 1,
    getSnapshot: () => revision,
    touch: notify,
    subscribe(listener) {
      if (typeof listener !== 'function') return () => {}
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    registerTaskFilter(filter) {
      if (typeof filter !== 'function') throw new TypeError('Task filter must be a function')
      filters.add(filter); notify()
      return () => { if (filters.delete(filter)) notify() }
    },
    registerTaskSection(section) {
      if (!section?.id || typeof section.component !== 'function') throw new TypeError('Task section requires id and component')
      if (sections.has(section.id)) throw new Error(`Task section already registered: ${section.id}`)
      sections.set(section.id, section); notify()
      return () => { if (sections.get(section.id) === section) { sections.delete(section.id); notify() } }
    },
    getTaskSections: () => [...sections.values()].sort((a, b) => (a.order ?? 100) - (b.order ?? 100)),
    hidden(entry, summary) {
      for (const filter of filters) { try { if (filter(entry, summary) === true) return true } catch {} }
      return false
    },
    clear() { filters.clear(); sections.clear(); notify(); listeners.clear() },
  }
}

/**
 * Filter enumerable task rows, preserving direct session lookup for files and
 * side chat. Hidden rows stay addressable by id; only enumeration, catalog
 * projection and topology traversal stop seeing them.
 */
function taskSnapshot(source, registry) {
  if (!source?.byId) return source
  const hidden = new Set()
  const summaries = source.byId
  const projections = source.projectionsBySession ?? {}
  for (const summary of Object.values(summaries)) if (registry.hidden(undefined, summary)) hidden.add(summary.id)
  for (const snapshot of Object.values(projections)) {
    for (const entry of snapshot?.values?.subagentCatalog ?? []) if (registry.hidden(entry, summaries[entry.id])) hidden.add(entry.id)
  }
  // Hide the whole guidance branch from topology enumeration, not only its
  // root. Iterate to a fixed point so child order and cycles cannot leave a
  // descendant visible; the visited set bounds a cyclic parent chain.
  let changed = hidden.size > 0
  while (changed) {
    changed = false
    for (const summary of Object.values(summaries)) {
      if (hidden.has(summary.id)) continue
      if (typeof summary.parentId === 'string' && hidden.has(summary.parentId)) { hidden.add(summary.id); changed = true }
    }
  }
  if (hidden.size === 0) return source
  // Host snapshots can be frozen. Proxying a configurable mirror avoids
  // ownKeys invariants while direct indexing still resolves every real session.
  const mirror = { ...summaries }
  const byId = new Proxy(mirror, {
    ownKeys: target => Reflect.ownKeys(target).filter(id => typeof id !== 'string' || !hidden.has(id)),
    set() { throw new Error('Task snapshot is read-only') },
    deleteProperty() { throw new Error('Task snapshot is read-only') },
    defineProperty() { throw new Error('Task snapshot is read-only') },
  })
  const projectionsBySession = { ...projections }
  for (const id of hidden) delete projectionsBySession[id]
  for (const [id, snapshot] of Object.entries(projectionsBySession)) {
    const catalog = snapshot?.values?.subagentCatalog
    if (!Array.isArray(catalog)) continue
    const filtered = catalog.filter(entry => !hidden.has(entry.id))
    if (filtered.length !== catalog.length) projectionsBySession[id] = { ...snapshot, values: { ...snapshot.values, subagentCatalog: filtered } }
  }
  const ids = Array.isArray(source.ids) ? source.ids.filter(id => !hidden.has(id)) : source.ids
  return { ...source, ids, byId, projectionsBySession }
}

/**
 * A `sessions.list` view over the live list and the registry. The snapshot is
 * cached until either side moves, so React's `useSyncExternalStore` sees
 * stable identities; subscribers hear from both sources.
 */
function createTaskListView(list, registry) {
  let previous, revision = -1, snapshot
  return {
    getSnapshot() {
      const current = list.getSnapshot(), nextRevision = registry.getSnapshot()
      if (current !== previous || revision !== nextRevision) {
        previous = current; revision = nextRevision; snapshot = taskSnapshot(current, registry)
      }
      return snapshot
    },
    subscribe(listener) {
      const offList = list.subscribe(listener), offRegistry = registry.subscribe(listener)
      return () => { offList(); offRegistry() }
    },
  }
}

/** Wrap the sessions service without changing any method's receiver. */
function sessionFacade(sessions, registry) {
  if (sessions === null || typeof sessions !== 'object' || sessions.list === null || typeof sessions.list !== 'object') return sessions
  const list = createTaskListView(sessions.list, registry)
  const methods = new Map()
  return new Proxy({}, {
    get(_target, property) {
      if (property === 'list') return list
      const value = sessions[property]
      if (typeof value !== 'function') return value
      if (!methods.has(property)) methods.set(property, value.bind(sessions))
      return methods.get(property)
    },
    set() { throw new Error('Session facade is read-only') },
  })
}

    const WRAPPER = Symbol.for('@local/dsh-guide-sidebar-adapter/wrapper')
    const ORIGINAL = Symbol.for('@local/dsh-guide-sidebar-adapter/original')
    const REGISTRY = Symbol.for('@local/dsh-guide-sidebar-adapter/registry')
    const TASK_TAB = 'subagent'

    /** Keep a crashing task page usable: fall back to the untouched upstream. */
    class TaskBoundary extends React.Component {
      constructor(props) { super(props); this.state = { failed: false } }
      static getDerivedStateFromError() { return { failed: true } }
      componentDidCatch(error) { console.warn('[guide-sidebar-adapter] task page failed; showing the original page', error) }
      render() { return this.state.failed ? h(this.props.original, this.props.originalProps) : this.props.children }
    }

    /** Keep one crashing contribution from taking the whole section down. */
    class SectionBoundary extends React.Component {
      constructor(props) { super(props); this.state = { failed: false } }
      static getDerivedStateFromError() { return { failed: true } }
      componentDidCatch(error) { console.warn('[guide-sidebar-adapter] task section failed', error) }
      render() { return this.state.failed ? null : this.props.children }
    }

    function sectionTitle(section) {
      return typeof section.title === 'function' ? section.title() : section.title
    }

    /**
     * Render the registered sections below the original task page. The band
     * owns layout only; each section is another plugin's component and gets
     * the UNFILTERED context, because a section (the guidance list) must still
     * see the rows the task page hides.
     */
    function GuidanceSections({ registry, props, rawContext }) {
      React.useSyncExternalStore(registry.subscribe, registry.getSnapshot)
      const sections = registry.getTaskSections()
      if (sections.length === 0) return null
      return h('div', {
        'data-guide-task-sections': '',
        style: { flex: '0 1 auto', minHeight: 0, maxHeight: '42%', overflow: 'auto', borderTop: '1px solid var(--dsw-alias-hairline)', padding: 8 },
      }, sections.map(section => h(SectionBoundary, { key: section.id },
        h('section', { 'data-task-section': section.id },
          h('div', { style: { fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-secondary)', paddingBottom: 6 } }, sectionTitle(section)),
          h(section.component, { ...props, ctx: rawContext })))))
    }

    /** One context whose `sessions` property is the filtered task view. */
    function scopedContext(context, sessions) {
      if (context === null || typeof context !== 'object') return context
      return new Proxy(context, {
        get(target, property) {
          if (property === 'sessions') return sessions
          const value = Reflect.get(target, property, target)
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
    }

    function wrapComponent(Original, registry, rawContext) {
      function GuideTasksPage(props) {
        const sourceContext = props.ctx ?? rawContext
        const scoped = React.useMemo(
          () => scopedContext(sourceContext, sessionFacade(sourceContext?.sessions, registry)),
          [sourceContext, registry],
        )
        return h('div', {
          'data-guide-tasks-adapter': '',
          style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, flex: '1 1 auto' },
        },
        h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 96, overflow: 'hidden' } },
          h(TaskBoundary, { original: Original, originalProps: props }, h(Original, { ...props, ctx: scoped }))),
        h(GuidanceSections, { registry, props, rawContext }))
      }
      GuideTasksPage[WRAPPER] = true
      GuideTasksPage[ORIGINAL] = Original
      GuideTasksPage[REGISTRY] = registry
      return GuideTasksPage
    }

    /**
     * Wrap better-sidebar's task tab. The native sidebar surface resolves
     * `service.getTab('subagent')` on every render, so replacing the descriptor
     * component is the supported takeover seam; no upstream source is edited.
     * Returns a restore function, or null when the tab is not patchable.
     */
    function patchSubagentTab(service, registry, rawContext) {
      try {
        const descriptor = service?.getTab?.(TASK_TAB)
        if (descriptor === null || typeof descriptor !== 'object' || typeof descriptor.component !== 'function') return null
        const current = descriptor.component
        // The same registry already owns the page: adopt it so a repeated
        // patch (service re-announcement) stays one wrapper deep and can still
        // be restored. A stale wrapper from another client load is unwrapped.
        if (current[WRAPPER] === true && current[REGISTRY] === registry) {
          return () => {
            if (descriptor.component === current && typeof current[ORIGINAL] === 'function') descriptor.component = current[ORIGINAL]
          }
        }
        const original = current[WRAPPER] === true && typeof current[ORIGINAL] === 'function' ? current[ORIGINAL] : current
        const wrapped = wrapComponent(original, registry, rawContext)
        descriptor.component = wrapped
        return () => { if (descriptor.component === wrapped) descriptor.component = original }
      } catch { return null }
    }

    const plugin = {
      name: 'guide-sidebar-adapter',
      inject: ['sessions'],
      apply(ctx) {
        const registry = createTaskRegistry()
        let mode = 'loading'
        let reason = 'waiting-for-better-sidebar'
        let sidebar = null
        let restoreTask = null
        let unsubscribeSidebar = null
        let disposed = false

        const setState = (next, nextReason) => {
          if (disposed || (mode === next && reason === nextReason)) return
          mode = next
          reason = nextReason
          registry.touch()
        }

        // The panel probes this face, prefers it while active, and registers
        // its filter/section here. The registry methods keep the 0.2.1-era
        // contract so the panel needs no matching release.
        const adapter = {
          version: 1,
          ...registry,
          getState: () => ({ mode, reason, version: 1, integrated: mode === 'active' }),
        }
        try {
          if (typeof ctx.provide === 'function') ctx.provide('guideSidebarAdapter', adapter)
        } catch (error) {
          console.warn('[guide-sidebar-adapter] could not provide guideSidebarAdapter', error)
        }

        const stopTakeover = () => {
          if (typeof unsubscribeSidebar === 'function') { try { unsubscribeSidebar() } catch {} }
          unsubscribeSidebar = null
          if (typeof restoreTask === 'function') { try { restoreTask() } catch {} }
          restoreTask = null
          sidebar = null
        }

        const attempt = () => {
          if (disposed || restoreTask !== null || sidebar === null) return
          const restore = patchSubagentTab(sidebar, registry, ctx)
          if (restore === null) {
            setState('native', mode === 'loading' ? 'subagent-tab-unavailable' : reason)
            return
          }
          restoreTask = restore
          setState('active', null)
        }

        // The service may exist before its built-in tabs register; subscribe
        // to the registry so the descriptor is patched when it appears and
        // re-patched after a better-sidebar reload.
        const fiber = ctx.inject(['betterSidebar'], host => {
          const service = host.get('betterSidebar')
          if (service === null || typeof service !== 'object') {
            sidebar = null
            setState('native', 'better-sidebar-unavailable')
            return () => {}
          }
          sidebar = service
          attempt()
          if (typeof service.subscribe === 'function') {
            try { unsubscribeSidebar = service.subscribe(attempt) } catch { unsubscribeSidebar = null }
          }
          return () => {
            // A better-sidebar unload/restart detaches the takeover; tell the
            // panel so it releases the filter/section it registered here.
            stopTakeover()
            setState('native', 'better-sidebar-detached')
          }
        })

        const dispose = () => {
          if (disposed) return
          disposed = true
          stopTakeover()
          registry.clear()
          try {
            if (typeof fiber?.dispose === 'function') fiber.dispose()
            else if (typeof fiber === 'function') fiber()
          } catch {}
        }
        if (typeof ctx.effect === 'function') ctx.effect(() => () => dispose(), 'guide-sidebar-adapter: task page takeover')
        return dispose
      },
      __internals: {
        createTaskRegistry, taskSnapshot, createTaskListView, sessionFacade,
        scopedContext, patchSubagentTab, wrapComponent, WRAPPER, ORIGINAL, REGISTRY, TASK_TAB,
      },
    }
    return plugin
  },
})
