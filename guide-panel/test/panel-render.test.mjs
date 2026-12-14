/**
 * Client-half render smoke test: loads `client.js` with a fake module loader,
 * a fake React, and a fake host context, then renders the registered panel in
 * the empty state and in a state carrying one guidance thread.
 *
 * The point is to catch structural mistakes the type-free bundle cannot catch
 * at build time: hook usage, service access, dictionary lookups and the
 * element tree shape.
 *
 *   node guide-panel/test/panel-render.test.mjs
 */
import assert from 'node:assert'

// ── fake browser ─────────────────────────────────────────────────────────
const storage = new Map()
globalThis.window = {
  localStorage: {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => { storage.set(key, String(value)) },
  },
  setTimeout: () => 0,
  document: { baseURI: 'http://local/' },
  __ModuleLoader__: undefined,
}
try {
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: async () => {} } },
    configurable: true,
  })
} catch {
  // Node's built-in navigator is read-only on some versions; copy never runs here.
}

// ── fake React ───────────────────────────────────────────────────────────
const fakeReact = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children: children.flat() }
  },
  useState(initial) {
    return [typeof initial === 'function' ? initial() : initial, () => {}]
  },
  useEffect() {},
  useRef(initial) { return { current: initial } },
  useMemo(factory) { return factory() },
  useCallback(fn) { return fn },
  useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
}

let plugin = null
window.__ModuleLoader__ = {
  load({ factory }) {
    plugin = factory((id) => (id === 'react' ? fakeReact : {}))
  },
}

// ── fake host ────────────────────────────────────────────────────────────
let descriptor = null
let body = null
let taskSection = null
let listSnapshot = { byId: {}, projectionsBySession: {} }
/** Dictionaries the client registers, so tests can read real copy. */
const messages = {}
const services = {
  sessions: {
    list: {
      getSnapshot: () => listSnapshot,
      subscribe: () => () => {},
    },
  },
  workspaces: {
    list: { getSnapshot: () => ({ archivedSessionIds: [] }), subscribe: () => () => {} },
  },
  sidebarRight: { openTabs: { getSnapshot: () => [], subscribe: () => () => {} }, openResource: () => {}, tabsIn: () => [], close: () => {} },
  betterSidebar: {
    registerTaskFilter: () => () => {},
    registerTaskSection: (value) => { taskSection = value; return () => {} },
  },
  sidebarRightTabs: {
    register: (value) => { descriptor = value; return () => {} },
    get: () => ({}),
  },
  slots: {
    inject: (_key, callback) => callback(),
    register: (options, component) => { body = { options, component }; return () => {} },
  },
  uiWorkspace: { openSession() {}, selection: { getSnapshot: () => ({}) }, archiveSession: async () => {}, unarchiveSession: async () => {} },
}
const ctx = {
  // Capture the dictionaries; `bind` still returns keys so every existing
  // assertion stays locale-independent.
  locale: {
    register: (_ns, lang, dictionary) => { messages[lang] = dictionary; return () => {} },
    bind: () => (key) => key,
  },
  effect: (fn) => fn(),
  inject: (_deps, callback) => callback(ctx),
  sidebarRightTabs: services.sidebarRightTabs,
  slots: services.slots,
  get: (name) => services[name],
}

await import('../client.js')
assert.ok(plugin, 'the client bundle must register a module')
assert.deepEqual(plugin.inject, ['uiWorkspace', 'sessions', 'sidebarRight', 'locale'])
plugin.apply(ctx)
assert.ok(descriptor, 'apply must register one native sidebar tab type')
assert.equal(descriptor.id, 'guide-panel')
assert.equal(descriptor.kind, 'guide-panel', 'the panel must not shadow the built-in sidebar start page ("guide")')
assert.equal(descriptor.guide?.[0]?.id, 'guide-panel', 'the guide card needs its own entry id')
assert.ok(body, 'apply must register the tab body')
assert.equal(body.options.name, 'sidebar.right.pane.tab')
assert.equal(body.options.key, 'guide-panel')
const render = (props = {}) => body.component({ ctx, sessionId: 'session-1', tab: {}, visible: true, ...props })

const textOf = (node) => {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node.type === 'function') return textOf(node.type(node.props))
  return textOf(node.children)
}

/** First node (fake createElement tree) matching a predicate. */
const findNode = (node, predicate) => {
  if (node === null || node === undefined || node === false) return undefined
  if (Array.isArray(node)) {
    for (const entry of node) {
      const found = findNode(entry, predicate)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (typeof node !== 'object') return undefined
  if (typeof node.type === 'function') return findNode(node.type(node.props), predicate)
  if (predicate(node)) return node
  return findNode(node.children, predicate)
}

/** Every node (fake createElement tree) matching a predicate. */
const findAll = (node, predicate) => {
  const found = []
  const walk = (value) => {
    if (value === null || value === undefined || value === false) return
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry)
      return
    }
    if (typeof value !== 'object') return
    if (typeof value.type === 'function') {
      walk(value.type(value.props))
      return
    }
    if (predicate(value)) found.push(value)
    walk(value.children)
  }
  walk(node)
  return found
}

// Empty state: no records, no catalog.
const emptyTree = render()
assert.match(textOf(emptyTree), /title/)
assert.match(textOf(emptyTree), /threads/)
assert.match(textOf(emptyTree), /startHint/, 'the start field must point at the guide chat input')
const scrollRoot = findNode(emptyTree, node => node.props?.style?.overflowY === 'auto')
assert.ok(scrollRoot, 'the panel needs one vertical scroll container for long content')
assert.equal(scrollRoot.props.style.height, '100%')
assert.equal(scrollRoot.props.style.minHeight, 0)

// Populated state: one local record plus the catalog row for the same child.
storage.set('dsh-guide-panel.threads.v1', JSON.stringify({
  'child-1': { label: '指导: 我现在该先做什么？', createdAt: 1_700_000_000_000, parentSessionId: 'session-1' },
}))
listSnapshot = {
  byId: {
    'child-1': { id: 'child-1', displayTitle: '指导: 我现在该先做什么？', origin: 'subagent', parentId: 'session-1', running: false },
  },
  projectionsBySession: {
    'session-1': {
      values: { subagentCatalog: [{ id: 'child-1', createdAt: 1_700_000_000_000, mode: 'continuable', label: '指导: 我现在该先做什么？' }] },
      state: 'ready',
      error: null,
    },
  },
}
const populatedTree = render()
const text = textOf(populatedTree)
assert.match(text, /我现在该先做什么？/)
assert.match(text, /copyId/)
assert.match(text, /composerHint/, 'the panel must point command usage at the guide chat input')
assert.equal(text.includes('archivedTag'), false)

// An archived thread stays visible with its own tag and wake actions.
services.workspaces.list.getSnapshot = () => ({ archivedSessionIds: ['child-1'] })
const archivedText = textOf(render())
assert.match(archivedText, /sleepTag/, 'an archived thread must show the sleeping tag')
assert.match(archivedText, /reopen/, 'a sleeping thread must still be openable')
assert.match(archivedText, /unarchive/, 'a sleeping thread must offer the wake action')

// Q7 C: the task section keeps this chat's guides and adds the remaining
// guides under the root session, without duplicating rows or listing itself.
const { rootAncestor, sectionThreadGroups } = plugin.__internals
const chain = {
  root: { id: 'root', origin: 'user' },
  child: { id: 'child', origin: 'subagent', parentId: 'root' },
  grand: { id: 'grand', origin: 'subagent', parentId: 'child' },
}
assert.equal(rootAncestor(chain, 'grand'), 'root')
assert.equal(rootAncestor(chain, 'root'), 'root')
assert.equal(rootAncestor(chain, 'missing'), 'missing')
assert.equal(rootAncestor({ child: { id: 'child', origin: 'subagent', parentId: 'gone' } }, 'child'), 'child')
const cycle = { a: { id: 'a', origin: 'subagent', parentId: 'b' }, b: { id: 'b', origin: 'subagent', parentId: 'a' } }
assert.ok(['a', 'b'].includes(rootAncestor(cycle, 'a')), 'a cycle must terminate and return a chain member')

storage.clear()
const hybridList = {
  byId: {
    root: { id: 'root', origin: 'user' },
    child: { id: 'child', origin: 'subagent', parentId: 'root' },
    sib: { id: 'sib', origin: 'subagent', parentId: 'root' },
    gr: { id: 'gr', origin: 'subagent', parentId: 'root', displayTitle: '指导: root' },
    gc: { id: 'gc', origin: 'subagent', parentId: 'child', displayTitle: '指导: child' },
  },
  projectionsBySession: {
    root: { values: { subagentCatalog: [{ id: 'gr', label: '指导: root' }, { id: 'gc', label: '指导: child' }] } },
    child: { values: { subagentCatalog: [{ id: 'gc', label: '指导: child' }] } },
  },
}
const groups = sectionThreadGroups({}, hybridList, 'child')
assert.equal(groups.rootId, 'root')
assert.deepEqual(groups.current.map(thread => thread.id), ['gc'])
assert.deepEqual(groups.root.map(thread => thread.id), ['gr'], 'root group dedupes the current chat row')
assert.equal(groups.root[0].seat, 'root', 'root rows carry the root parent address')

const selfList = {
  byId: {
    root: { id: 'root', origin: 'user' },
    guide: { id: 'guide', origin: 'subagent', parentId: 'root' },
  },
  projectionsBySession: {
    root: { values: { subagentCatalog: [{ id: 'guide', label: '指导: self' }] } },
  },
}
const selfGroups = sectionThreadGroups({}, selfList, 'guide')
assert.equal(selfGroups.current.length, 0)
assert.equal(selfGroups.root.length, 0, 'a guide page must not list itself')

listSnapshot = hybridList
services.workspaces.list.getSnapshot = () => ({ archivedSessionIds: [] })
assert.ok(taskSection, 'apply must register the task-page section')
const sectionText = textOf(taskSection.component({ ctx, scope: { sessionId: 'child' } }))
assert.match(sectionText, /taskGroupCurrent/)
assert.match(sectionText, /taskGroupRoot/)
assert.match(sectionText, /child/)
assert.match(sectionText, /root/)

// An active guideSidebarAdapter owns the task-page contributions. The legacy
// better-sidebar face may attach first (injection order), but it must hand
// over when the adapter becomes active: exactly one face stays attached.
const adapterCalls = { filter: 0, section: 0 }
let adapterSection = null
const adapter = {
  getState: () => ({ mode: 'active' }),
  subscribe: () => () => {},
  registerTaskFilter: () => { adapterCalls.filter += 1; return () => {} },
  registerTaskSection: (value) => { adapterCalls.section += 1; adapterSection = value; return () => {} },
}
const adapterServices = { ...services, guideSidebarAdapter: adapter }
const adapterCtx = {
  ...ctx,
  get: (name) => adapterServices[name],
  inject: (_deps, callback) => callback(adapterCtx),
}
plugin.apply(adapterCtx)
assert.equal(adapterCalls.filter, 1, 'the active adapter must own the filter')
assert.equal(adapterCalls.section, 1, 'the active adapter must own the section')
assert.ok(adapterSection, 'the adapter section must reach the task page')
assert.equal(adapterSection.id, 'guide:threads')

// The shield status is a pure translation; `active` stays silent.
const t = (key) => key
assert.equal(plugin.__internals.shieldNoteFor({ mode: 'partial' }, t), 'shieldPartial')
assert.equal(plugin.__internals.shieldNoteFor({ mode: 'off' }, t), 'shieldOff')
assert.equal(plugin.__internals.shieldNoteFor({ mode: 'active' }, t), '')
assert.equal(plugin.__internals.shieldNoteFor(undefined, t), '')
assert.equal(plugin.__internals.modelNoteFor({ mode: 'unsupported' }, t), 'modelUnsupported')
assert.equal(plugin.__internals.modelNoteFor({ mode: 'partial' }, t), 'modelPartial')
assert.equal(plugin.__internals.modelNoteFor({ mode: 'pending' }, t), 'modelPending')
assert.equal(plugin.__internals.modelNoteFor({ mode: 'idle' }, t), '')
assert.equal(plugin.__internals.modelNoteFor({ mode: 'off' }, t), 'modelOff')
assert.equal(plugin.__internals.modelNoteFor({ mode: 'active' }, t), '')
assert.equal(plugin.__internals.modelNoteFor(undefined, t), '')

// ── W1: first-run wizard ─────────────────────────────────────────────────
// `initialProject` seeds the project state because the fake React never runs
// effects; production fetches `/guide/api/project` on mount instead.
const wizardTree = render({ initialProject: { exists: false, statePath: '.guide/PROJECT.md' } })
const wizardText = textOf(wizardTree)
assert.match(wizardText, /wizardTitle/)
assert.match(wizardText, /wizardCreate/)
assert.match(wizardText, /wizardDiscuss/)
assert.ok(findNode(wizardTree, node => node.props?.['data-guide-wizard'] === true),
  'the first-run card must carry data-guide-wizard')
assert.ok(findNode(wizardTree, node => node.props?.['data-guide-wizard-goal'] === true),
  'the wizard needs a goal field')
assert.equal(findNode(wizardTree, node => node.props?.['data-guide-auth'] === true), undefined,
  'the wizard replaces the authorization card while the brief is missing')

// ── W1: authorization card ───────────────────────────────────────────────
const authorizationProject = {
  exists: true,
  statePath: '.guide/PROJECT.md',
  name: '演示项目',
  goal: '验证面板授权入口',
  currentFocus: 'W2',
  current: { id: 'W2', title: '授权入口', status: 'blocked' },
  workItems: [
    { id: 'W1', title: '讨论入口', status: 'todo', verification: 'none', goalRelevance: 'current', preconditionsMet: true, executeAllowed: true, executeReason: null, completionCriteria: '按钮发送现有命令' },
    { id: 'W2', title: '授权入口', status: 'blocked', verification: 'none', goalRelevance: 'current', preconditionsMet: true, executeAllowed: false, executeReason: 'blocked', completionCriteria: '失败时显示原因' },
  ],
}
const authTree = render({ initialProject: authorizationProject })
const authText = textOf(authTree)
assert.match(authText, /authTitle/)
assert.match(authText, /W1/)
assert.match(authText, /W2/)
assert.match(authText, /authReasonBlocked/, 'a disabled execute button must show its short reason')
assert.ok(findNode(authTree, node => node.props?.['data-guide-auth'] === true),
  'the authorization card must carry data-guide-auth')
assert.ok(findNode(authTree, node => node.props?.['data-guide-item-select'] === true),
  'the authorization card must expose the work-item selector')
assert.ok(findNode(authTree, node => node.props?.['data-guide-item-new'] === true),
  'the authorization card must expose the new-item editor entry')
assert.ok(findNode(authTree, node => node.props?.['data-guide-item-edit'] === true),
  'the authorization card must expose the edit-item entry')
const optionNodes = findAll(authTree, node => node.type === 'option')
assert.deepEqual(optionNodes.map(option => textOf(option)), [
  'W1 · authStatusTodo · 讨论入口',
  'W2 · authStatusBlocked · 授权入口',
], 'each option must show the status right after the id; the title follows it')
const { workItemOptionLabel } = plugin.__internals
const originalCriteria = [{ id: 'C7', text: '运行 a.test.mjs', method: 'test', required: true,
  check: { kind: 'node-test', path: 'a.test.mjs' } }]
const { criterionRows, addCriterion, criterionValue } = plugin.__internals
const mixed = [
  { id: 'C1', text: '检查说明', method: 'review', required: false },
  { id: 'C2', text: '亲自试读', method: 'user', required: true },
  ...originalCriteria,
  { id: 'C8', text: '测试可搜索', method: 'test', required: false, check: { kind: 'npm-test', script: 'test:unit' } },
]
const rows = criterionRows(mixed)
rows[1].text = '请朋友试读'
assert.deepEqual(rows.map(entry => criterionValue(entry, t)), mixed.map(entry =>
  entry.id === 'C2' ? { ...entry, text: '请朋友试读' } : entry))
const replaced = addCriterion({ rows: rows.slice(1), originalAcceptance: mixed })
assert.deepEqual(replaced.map(entry => entry.id), ['C2', 'C7', 'C8', 'C3'])
assert.throws(() => criterionValue({ ...rows[3], binding: 'deploy' }, t), /criterionInvalid/)
assert.throws(() => criterionValue({ ...rows[2], binding: 'index.js' }, t), /criterionInvalid/)
const unchangedEditor = {
  mode: 'edit', id: 'W1', title: '标题', why: '理由', completion: '', rows: criterionRows(originalCriteria),
}
assert.deepEqual(plugin.__internals.editorPayload(unchangedEditor, t).item.acceptanceCriteria, originalCriteria,
  'a title-only edit must not rewrite the acceptance standard')
assert.equal('completionCriteria' in plugin.__internals.editorPayload(unchangedEditor, t).item, false,
  'a blank completion field must be omitted so revise_work_item does not reject a title-only edit')
assert.equal(workItemOptionLabel({ id: 'W3', title: '标题', status: 'verified' }, t), 'W3 · authStatusVerified · 标题')
assert.equal(workItemOptionLabel({ id: 'W4', title: '回退标题', status: 'mystery' }, t), 'W4 · mystery · 回退标题',
  'an unrecognized status is shown verbatim instead of being hidden')
assert.equal(workItemOptionLabel({ id: 'W5', status: 'todo' }, t), 'W5 · authStatusTodo · W5',
  'a missing title falls back to the id')
const summaryHint = findNode(authTree, node => node.props?.['data-guide-auth-hint'] === true)
assert.ok(summaryHint, 'the card must say that the panel is only a summary')
assert.equal(textOf(summaryHint), 'authSummaryHint',
  'the hint must explain that the command re-reads and validates the brief')
const actionButtons = findAll(authTree, node => typeof node.props?.['data-guide-action'] === 'string')
assert.deepEqual(actionButtons.map(button => button.props['data-guide-action']), ['discuss', 'plan', 'execute', 'pause'])
assert.equal(actionButtons.find(button => button.props['data-guide-action'] === 'discuss').props.disabled, false,
  'discuss never needs an item')
assert.equal(actionButtons.find(button => button.props['data-guide-action'] === 'execute').props.disabled, true,
  'execute is disabled for the blocked default selection')
assert.equal(actionButtons.find(button => button.props['data-guide-action'] === 'plan').props.disabled, false,
  'plan stays available for a blocked item')
assert.equal(findNode(authTree, node => node.props?.['data-guide-wizard'] === true), undefined)

// W1 delegate (UI for W6): three buttons next to the authorization actions,
// each previewing the exact standing-delegation command it starts a NEW guide
// thread with. The default selection is W2, so the lines carry W2.
const delegateButtons = findAll(authTree, node => typeof node.props?.['data-guide-delegate'] === 'string')
assert.deepEqual(delegateButtons.map(button => button.props['data-guide-delegate']), ['plan', 'verify', 'execute'],
  'the authorization card must offer plan/verify/execute delegation buttons')
assert.deepEqual(delegateButtons.map(button => textOf(button)),
  ['authDelegatePlan', 'authDelegateVerify', 'authDelegateExecute'])
assert.deepEqual(delegateButtons.map(button => button.props.title), [
  '/guide-mode delegate plan W2',
  '/guide-mode delegate verify W2',
  '/guide-mode delegate execute W2',
], 'a delegate button tooltip must be the exact command it sends')
assert.equal(delegateButtons.every(button => button.props.disabled === false), true,
  'a blocked item is still offered: the host command, not the panel, validates delegation')
const delegateHint = findNode(authTree, node => node.props?.['data-guide-delegate-hint'] === true)
assert.ok(delegateHint, 'the delegate row must explain write-back and revocation rules')
assert.equal(textOf(delegateHint), 'authDelegateHint')

// A verified item cannot mint a new standing delegation; all three buttons
// are disabled and the card carries the verified reason instead of focusing a
// stale sleeping thread.
const verifiedProject = {
  ...authorizationProject,
  current: { id: 'W5', title: '已验收项', status: 'verified' },
  workItems: [
    { id: 'W5', title: '已验收项', status: 'verified', verification: 'passed', goalRelevance: 'current', preconditionsMet: true, executeAllowed: true, executeReason: null, completionCriteria: '不能再委托' },
  ],
}
const verifiedTree = render({ initialProject: verifiedProject })
const verifiedDelegates = findAll(verifiedTree, node => typeof node.props?.['data-guide-delegate'] === 'string')
assert.equal(verifiedDelegates.length, 3)
assert.equal(verifiedDelegates.every(button => button.props.disabled === true), true,
  'verified work items must disable all delegate buttons')
assert.equal(verifiedDelegates.every(button => button.props['data-guide-delegate-reason'] === 'verified'), true)
assert.match(textOf(verifiedTree), /authReasonVerified/)

// The fake t() returns keys, so the real dictionaries are checked separately:
// the execute label itself must warn that it may write code, and the hint must
// carry the specified write-back/revocation copy.
assert.match(messages.zh.authDelegateExecute, /可能写代码/, 'the zh execute label must warn about code writes')
assert.match(messages.en.authDelegateExecute, /may write code/i, 'the en execute label must warn about code writes')
assert.match(messages.zh.authDelegateHint, /重新委托.*收回授权/)
assert.match(messages.en.authDelegateHint, /may modify code/i)
assert.match(messages.en.authDelegateHint, /guide-mode discuss/i)
assert.ok(messages.zh.authDelegatePlan && messages.zh.authDelegateVerify)
assert.ok(messages.en.authDelegatePlan && messages.en.authDelegateVerify && messages.en.authDelegateConfirmSend)

// No work item: all three delegate buttons render but are disabled and carry
// no command; no confirmation is open by default.
const noItemTree = render({ initialProject: { exists: true, workItems: [] } })
const noItemDelegateButtons = findAll(noItemTree, node => typeof node.props?.['data-guide-delegate'] === 'string')
assert.equal(noItemDelegateButtons.length, 3)
assert.equal(noItemDelegateButtons.every(button => button.props.disabled === true), true,
  'delegate buttons are disabled without a selected item')
assert.deepEqual(noItemDelegateButtons.map(button => button.props.title), [undefined, undefined, undefined],
  'without an item there is no command to send')
assert.equal(findNode(noItemTree, node => node.props?.['data-guide-delegate-confirm'] !== undefined), undefined,
  'the inline delegate confirmation is closed until the execute button is clicked')

// Execute delegation is gated by a small inline confirmation (the existing
// plan/execute confirm card cannot represent a delegate). The seed is the same
// render-test pattern as initialProject; production opens it from state.
const delegateConfirmTree = render({
  initialProject: authorizationProject,
  initialDelegateConfirm: { scope: 'execute', id: 'W1' },
})
const delegateConfirmCard = findNode(delegateConfirmTree, node => node.props?.['data-guide-delegate-confirm'] === 'execute')
assert.ok(delegateConfirmCard, 'the execute delegate action must render an inline confirmation')
const delegateConfirmText = textOf(delegateConfirmCard)
assert.match(delegateConfirmText, /authDelegateConfirmTitle/)
assert.match(delegateConfirmText, /authDelegateExecuteWarn/, 'the confirmation must warn that execution may modify code')
assert.match(delegateConfirmText, /\/guide-mode delegate execute W1/, 'the confirmation must show the exact command')
assert.ok(findNode(delegateConfirmCard, node => node.props?.['data-guide-delegate-confirm-send'] === true),
  'the confirmation needs a send action')
assert.ok(findNode(delegateConfirmCard, node => textOf(node) === 'authCancel'),
  'the confirmation needs a cancel action that sends nothing')

// An unparsable brief shows the error note and no authorization card.
const invalidProjectTree = render({ initialProject: { exists: true, error: 'GUIDE_STATE_INVALID' } })
assert.match(textOf(invalidProjectTree), /projectInvalid/)
assert.equal(findNode(invalidProjectTree, node => node.props?.['data-guide-auth'] === true), undefined)
assert.equal(findNode(invalidProjectTree, node => node.props?.['data-guide-wizard'] === true), undefined)

// Draft preview, re-entry and version-bound manual confirmations.
const { firstDraft, draftLine, acceptLine, summaryStep, accessLabel, accessNotes, recoveryFor } = plugin.__internals
const zh = key => messages.zh[key]
const studyGoal = '我想做一个学习计时器，先记录学习时长，再统计每周用时'
const studyDraft = firstDraft(studyGoal, zh)
assert.equal(studyDraft.title, '记录学习时长')
assert.match(studyDraft.acceptance, /实际计时/)
assert.match(firstDraft('写一页读书说明', zh).acceptance, /书名和心得/)
const custom = '目标：整理书单\n首项：编写简介\n完成标准：有书名和作者\n验收：让朋友查找'
const customDraft = firstDraft(custom, zh)
assert.equal(customDraft.title, '编写简介')
assert.equal(customDraft.completionCriteria, '有书名和作者')
assert.equal(customDraft.acceptance, '让朋友查找')
const line = draftLine(custom, customDraft, zh)
assert.ok(!line.includes('\n'))
assert.deepEqual(JSON.parse(line.slice('/guide-mode draft '.length)).item.acceptanceCriteria,
  [{ id: 'C1', method: 'user', required: true, text: '让朋友查找' }])
assert.throws(() => draftLine(' ', studyDraft, zh))
assert.throws(() => draftLine('x'.repeat(4200), studyDraft, zh))
assert.match(firstDraft('布置展台', zh).acceptance, /布置展台/)
assert.ok(findNode(wizardTree, node => node.props?.['data-guide-draft-preview-start']))
assert.equal(findAll(wizardTree, node => node.props?.['data-guide-explanation']).length, 3)
const withChecks = { ...authorizationProject, version: 3, currentFocus: 'W1',
  workItems: [{ ...authorizationProject.workItems[0], acceptanceCriteria: mixed }] }
const checkTree = render({ initialProject: withChecks })
assert.ok(findNode(checkTree, node => node.props?.['data-guide-progress']))
assert.deepEqual(findAll(checkTree, node => node.props?.['data-guide-accept']).map(node => node.props['data-guide-accept']), ['C1', 'C2'])
assert.equal(acceptLine(withChecks, 'W1', 'C1'), '/guide-mode accept W1 C1 --version 3 --verify')
assert.equal(acceptLine(withChecks, 'W1', 'C7'), '')
assert.equal(acceptLine({ ...withChecks, version: null }, 'W1', 'C1'), '')
assert.equal(acceptLine(withChecks, 'W1', 'C1,C2'), '')
assert.equal(summaryStep({ verification: 'stale', status: 'done' }), 'summaryReview')
assert.equal(summaryStep({ status: 'verified' }), 'summaryEnd')
assert.equal(summaryStep(withChecks.workItems[0]), 'summaryApply')
assert.equal(accessLabel({ mode: 'execute' }), 'authExecute')
assert.equal(accessLabel({ paused: true, scope: 'execute' }), 'pausedTag')
assert.deepEqual(accessNotes({ mode: 'discuss', scope: 'execute' }), ['limitDiscuss', 'limitDelegated'])
assert.deepEqual(accessNotes({ mode: 'execute', briefVersion: 4 }, 5), ['limitStale'])
assert.deepEqual(accessNotes({ mode: 'execute', scope: 'execute' }), ['limitExecute', 'limitCheckpoint'])
assert.equal(recoveryFor('GUIDE_CHECKPOINT_SCOPE'), 'recoverCheck')
assert.equal(recoveryFor('GUIDE_RETRY_LIMIT'), 'recoverTests')
assert.equal(recoveryFor('GUIDE_STALE_STATE'), 'recoverDraft')
assert.equal(recoveryFor('ok'), '')

// W5-ASK: a pending question renders as a card with options and a free-text
// field. Answering is a host round-trip; this seed only fixes the shape.
const askTree = render({
  initialQuestion: {
    questionId: 'q-1',
    childId: 'child-1',
    question: '这一步先做哪个？',
    options: [{ id: 'A', label: '先补验收标准' }, { id: 'B', label: '先改代码', description: '需要 execute' }],
    allowCustom: true,
    customLabel: '其他（自己写）',
  },
})
assert.ok(findNode(askTree, node => node.props?.['data-guide-question'] === true),
  'a pending question must render its own card')
assert.match(textOf(askTree), /这一步先做哪个？/)
assert.deepEqual(
  findAll(askTree, node => typeof node.props?.['data-guide-ask-option'] === 'string')
    .map(node => node.props['data-guide-ask-option']),
  ['A', 'B'],
)
assert.ok(findNode(askTree, node => node.props?.placeholder === '其他（自己写）'),
  'allowCustom must expose a free-text field')
assert.match(textOf(askTree), /askHint/)

// W5-PROPOSE: a recommendation shows the exact command it will send; the card
// itself records nothing.
const finishedProposal = render({
  initialProject: verifiedProject,
  initialProposal: { id:'stale',action:'plan',workItemId:'W5',reason:'old plan',childId:'child-2' },
})
assert.equal(findAll(finishedProposal, node => node.props?.['data-guide-proposal'] === true).length,0)
const proposalTree = render({
  initialProject: { exists:true, workItems:[{ id:'W4',status:'todo',executeAllowed:true }] },
  initialProposal: {
    id: 'p-1', action: 'execute', workItemId: 'W4', reason: '标准已写清，剩下是改代码',
    task: '先跑检查', digest: 'sha256:proposal', at: '2026-12-09T00:00:00.000Z', childId: 'child-1',
  },
})
assert.ok(findNode(proposalTree, node => node.props?.['data-guide-proposal'] === true))
assert.match(textOf(proposalTree), /标准已写清/)
assert.match(textOf(proposalTree), /\/guide-mode execute W4 先跑检查/)
assert.match(textOf(proposalTree), /proposeHint/)

// ── W1: pure authorization/confirmation model ────────────────────────────
const { authorizationLine, authorizationActions, confirmPreview } = plugin.__internals
assert.equal(authorizationLine('plan', 'W1'), '/guide-mode plan W1', 'the exact existing command line')
assert.equal(authorizationLine('execute', 'W2'), '/guide-mode execute W2')
assert.equal(authorizationLine('discuss'), '/guide-mode discuss')
assert.equal(authorizationLine('pause'), '/guide-mode pause')
assert.equal(authorizationLine('plan', ''), '', 'plan without an item has no line')
assert.equal(authorizationLine('bogus', 'W1'), '')

const planActions = authorizationActions(authorizationProject, 'W1')
assert.deepEqual(planActions.map(action => action.action), ['discuss', 'plan', 'execute', 'pause'])
const plan = planActions.find(action => action.action === 'plan')
assert.equal(plan.confirm, true, 'plan requires the second confirmation card')
assert.equal(plan.line, '/guide-mode plan W1')
assert.equal(planActions.find(action => action.action === 'discuss').confirm, false)
assert.equal(planActions.find(action => action.action === 'pause').confirm, false)
assert.equal(planActions.find(action => action.action === 'execute').disabled, false)
const blockedExecute = authorizationActions(authorizationProject, 'W2').find(action => action.action === 'execute')
assert.equal(blockedExecute.disabled, true)
assert.equal(blockedExecute.reasonCode, 'blocked')
const noItem = authorizationActions(authorizationProject, null)
assert.equal(noItem.find(action => action.action === 'execute').disabled, true)
assert.equal(noItem.find(action => action.action === 'execute').reasonCode, 'no-item')
assert.equal(noItem.find(action => action.action === 'plan').disabled, true)
assert.equal(plugin.__internals.defaultProjectItemId(authorizationProject), 'W2', 'current focus is the selector default')
assert.equal(plugin.__internals.defaultProjectItemId({ workItems: [{ id: 'W9', title: 'x' }] }), 'W9')
assert.equal(plugin.__internals.defaultProjectItemId({ currentFocus: 'gone', workItems: [] }), null)

const preview = confirmPreview(authorizationProject, 'W1', 'plan')
assert.equal(preview.id, 'W1')
assert.equal(preview.title, '讨论入口')
assert.equal(preview.line, '/guide-mode plan W1', 'the confirmation card must show the exact line')
assert.equal(preview.completionCriteria, '按钮发送现有命令')
assert.equal(confirmPreview(authorizationProject, 'W1', 'discuss'), null)
assert.equal(confirmPreview(authorizationProject, 'missing', 'plan'), null)
assert.equal(plugin.__internals.projectErrorNote('GUIDE_STATE_INVALID', t), 'projectInvalid')
assert.equal(plugin.__internals.projectErrorNote('GUIDE_STATE_TOO_LARGE', t), 'projectTooLarge')
assert.equal(plugin.__internals.projectErrorNote('GUIDE_STATE_UNREADABLE', t), 'projectUnreadable')

// ── W1: standing-delegation model (W6 command strings) ───────────────────
// The client only builds the existing command lines; W6 owns their support.
const { delegateCommand, delegateActions, delegatePreview, findDelegateThread } = plugin.__internals
assert.equal(delegateCommand('plan', 'W1'), '/guide-mode delegate plan W1')
assert.equal(delegateCommand('verify', 'W1'), '/guide-mode delegate verify W1')
assert.equal(delegateCommand('execute', 'W1'), '/guide-mode delegate execute W1')
assert.equal(delegateCommand('plan', '  W1  '), '/guide-mode delegate plan W1', 'the work-item id is trimmed')
assert.equal(delegateCommand('plan', ''), '', 'delegate without an item has no line')
assert.equal(delegateCommand('bogus', 'W1'), '')
const delegateActionList = delegateActions(authorizationProject, 'W1')
assert.deepEqual(delegateActionList.map(action => action.action), ['delegate-plan', 'delegate-verify', 'delegate-execute'])
assert.deepEqual(delegateActionList.map(action => action.line), [
  '/guide-mode delegate plan W1',
  '/guide-mode delegate verify W1',
  '/guide-mode delegate execute W1',
])
assert.equal(delegateActionList.find(action => action.scope === 'execute').confirm, true,
  'execute opens the inline confirmation first because it may modify code')
assert.equal(delegateActionList.find(action => action.scope === 'plan').confirm, false)
assert.equal(delegateActionList.find(action => action.scope === 'verify').confirm, false)
assert.equal(delegateActions(authorizationProject, null).every(action => action.disabled), true,
  'no selected item disables every delegate button')
assert.equal(delegateActions(authorizationProject, null).every(action => action.line === ''), true)

const delegatePreviewModel = delegatePreview(authorizationProject, 'W1', 'execute')
assert.equal(delegatePreviewModel.id, 'W1')
assert.equal(delegatePreviewModel.title, '讨论入口')
assert.equal(delegatePreviewModel.line, '/guide-mode delegate execute W1',
  'the inline confirmation must show the exact command')
assert.equal(delegatePreview(authorizationProject, 'W1', 'discuss'), null)
assert.equal(delegatePreview(authorizationProject, 'missing', 'plan'), null)

// Per-main-session uniqueness is a UI-level rule over this parent's visible
// thread labels: same item+scope focuses the existing thread.
const delegateThreads = [
  { id: 'child-plan', label: '指导: /guide-mode delegate plan W1' },
  { id: 'child-exec', label: '指导: /guide-mode delegate execute W1' },
  { id: 'child-w10', label: '指导: /guide-mode delegate plan W10' },
]
assert.equal(findDelegateThread(delegateThreads, 'plan', 'W1').id, 'child-plan',
  'a repeat click must focus the existing same-scope thread')
assert.equal(findDelegateThread(delegateThreads, 'execute', 'W1').id, 'child-exec')
assert.equal(findDelegateThread(delegateThreads, 'verify', 'W1'), undefined,
  'another scope is a different delegation thread')
assert.equal(findDelegateThread(delegateThreads, 'plan', 'W10').id, 'child-w10')
assert.equal(findDelegateThread([{ id: 'x', label: '指导: /guide-mode delegate plan W10' }], 'plan', 'W1'), undefined,
  'the item id must match exactly, not as a prefix')
assert.equal(findDelegateThread([{ id: 'y', label: '指导: /guide-mode delegate plan W1 先跑检查' }], 'plan', 'W1')?.id, 'y',
  'an exact token followed by whitespace still matches')
assert.equal(findDelegateThread([{ id: 'z', label: '普通问题' }], 'plan', 'W1'), undefined)
assert.equal(findDelegateThread(undefined, 'plan', 'W1'), undefined)
assert.equal(findDelegateThread([{ id: 'n' }], 'plan', 'W1'), undefined, 'a label-less thread never matches')

console.log('guide-panel client render: all checks passed')
