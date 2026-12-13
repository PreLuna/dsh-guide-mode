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
export function createTaskRegistry() {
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
export function taskSnapshot(source, registry) {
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
export function createTaskListView(list, registry) {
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
export function sessionFacade(sessions, registry) {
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
