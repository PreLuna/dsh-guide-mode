/**
 * Characterization test for the two independent `.guide/PROJECT.md` readers:
 * the panel's minimal `parseGuideState`/`summarizeGuideState` and the preset's
 * authoritative `parseDocument` + `assertValidState`. It pins where they must
 * agree (A), where they diverge by design (B, C), and the error shape of that
 * divergence.
 *
 * This is a characterization test, not a bug fix: a failing row means a parser
 * rule changed. Re-declare the intended difference in this table instead of
 * loosening the assertion to make it green.
 */
import assert from 'node:assert/strict'

import { parseGuideState, summarizeGuideState } from '../project.js'
import { migrateProject, persistedProject } from '../../guide-engine/core/contract.js'
import { assertValidState, parseDocument, renderDocument } from '../../guide-engine/core/state.js'
import { baseState } from '../../guide-engine/test-fixtures/state.mjs'

// ── fixture ──────────────────────────────────────────────────────────────
/** Schema-2 state shaped exactly the way the preset persists it. */
function fixtureState() {
  return persistedProject(migrateProject(baseState()))
}

/** A real document: human summary plus the machine block the preset writes. */
const BASE_DOCUMENT = renderDocument(fixtureState())

/** A mutated case only needs the machine block; its human part is not under test. */
function blockDocument(state) {
  return `<!-- guide-state\n${JSON.stringify(state, null, 2)}\n-->\n`
}

/** Clone the fixture, apply one mutation, wrap it as a machine block. */
function mutated(mutate) {
  const state = fixtureState()
  mutate(state)
  return blockDocument(state)
}

/** The id/title/status triples the panel would display for a parsed state. */
const displayItems = (state) => summarizeGuideState(state).workItems
  .map(({ id, title, status }) => ({ id, title, status }))

/** Panel verdict: error code -> false, otherwise the work items the panel lists. */
function panelView(text) {
  const parsed = parseGuideState(text)
  if (parsed.error !== undefined) return { ok: false, items: null }
  return { ok: true, items: displayItems(parsed.state) }
}

/**
 * Authoritative verdict: parseDocument + assertValidState, keeping the error
 * code so the accepted divergences can pin `GUIDE_STATE_INVALID`.
 */
function presetView(text) {
  let state
  try {
    state = parseDocument(text).state
  } catch (error) {
    return { ok: false, code: error.code }
  }
  try {
    assertValidState(state)
    return { ok: true, code: null }
  } catch (error) {
    return { ok: false, code: error.code }
  }
}

// ── baseline: both readers accept a renderer-produced document ───────────
const basePanel = panelView(BASE_DOCUMENT)
assert.equal(basePanel.ok, true, 'base document: the panel must parse the rendered document')
assert.deepEqual(basePanel.items, [
  { id: 'W1', title: '基础工作', status: 'doing' },
  { id: 'W2', title: '第二项', status: 'todo' },
], 'base document: the panel must list both work items with their id/title/status')

const baseParsed = parseDocument(BASE_DOCUMENT)
assert.equal(assertValidState(baseParsed.state), baseParsed.state,
  'base document: the authoritative parser must accept the rendered document')
assert.ok(baseParsed.human.trim() !== '', 'base document: parseDocument must yield a non-empty human part')

// ── table ────────────────────────────────────────────────────────────────
/**
 * One row per parser rule under test.
 *
 * name/text/panelOk/presetOk are the parity contract; `items` fixes exactly
 * what the panel would list; `presetCode` pins the authoritative error code for
 * the accepted divergences (the A rows' codes are not part of the claim).
 */
const CASES = [
  // ── A: block-level rejection is identical on both sides ────────────────
  {
    name: 'A1: no guide-state marker at all',
    text: '# 项目简报\n\n没有机器块。\n',
    panelOk: false,
    presetOk: false,
  },
  {
    name: 'A2: block starts but never closes',
    text: '<!-- guide-state\n{ "schema": 2 }\n',
    panelOk: false,
    presetOk: false,
  },
  {
    name: 'A3: block body is not valid JSON',
    text: '<!-- guide-state\n{\n-->\n',
    panelOk: false,
    presetOk: false,
  },
  {
    name: 'A4: block JSON is an array',
    text: '<!-- guide-state\n[]\n-->\n',
    panelOk: false,
    presetOk: false,
  },
  {
    name: 'A5: block JSON object lacks project',
    text: mutated((state) => { delete state.project }),
    panelOk: false,
    presetOk: false,
  },
  {
    name: 'A6: block JSON object lacks workItems',
    text: mutated((state) => { delete state.workItems }),
    panelOk: false,
    presetOk: false,
  },

  // ── B: accepted differences — the panel still lists, the preset rejects ─
  {
    // The panel reads title for display only, never requires it: a missing title falls back to the id.
    name: 'B1: work item without title',
    text: mutated((state) => { delete state.workItems[0].title }),
    panelOk: true,
    presetOk: false,
    presetCode: 'GUIDE_STATE_INVALID',
    items: [
      { id: 'W1', title: 'W1', status: 'doing' },
      { id: 'W2', title: '第二项', status: 'todo' },
    ],
  },
  {
    // The panel never reads why, so dropping it cannot change the list.
    name: 'B2: work item without why',
    text: mutated((state) => { delete state.workItems[0].why }),
    panelOk: true,
    presetOk: false,
    presetCode: 'GUIDE_STATE_INVALID',
    items: [
      { id: 'W1', title: '基础工作', status: 'doing' },
      { id: 'W2', title: '第二项', status: 'todo' },
    ],
  },
  {
    // The panel does not enforce id uniqueness, so both rows are listed.
    name: 'B3: duplicate work item id',
    text: mutated((state) => { state.workItems[1].id = 'W1' }),
    panelOk: true,
    presetOk: false,
    presetCode: 'GUIDE_STATE_INVALID',
    items: [
      { id: 'W1', title: '基础工作', status: 'doing' },
      { id: 'W1', title: '第二项', status: 'todo' },
    ],
  },
  {
    // The panel does not check the status enum; "paused" is shown verbatim.
    name: 'B4: status outside the enum',
    text: mutated((state) => { state.workItems[0].status = 'paused' }),
    panelOk: true,
    presetOk: false,
    presetCode: 'GUIDE_STATE_INVALID',
    items: [
      { id: 'W1', title: '基础工作', status: 'paused' },
      { id: 'W2', title: '第二项', status: 'todo' },
    ],
  },
  {
    // The panel does not read acceptanceCriteria, so an invalid method is invisible.
    name: 'B5: acceptance criterion with an invalid method',
    text: mutated((state) => {
      state.workItems[0].acceptanceCriteria = [{ id: 'C1', text: 'x', method: 'auto' }]
    }),
    panelOk: true,
    presetOk: false,
    presetCode: 'GUIDE_STATE_INVALID',
    items: [
      { id: 'W1', title: '基础工作', status: 'doing' },
      { id: 'W2', title: '第二项', status: 'todo' },
    ],
  },

  // ── C: accepted difference in the safe direction ───────────────────────
  {
    // The panel parses, but summarizeGuideState keeps only items with a
    // non-empty id, so the malformed W1 is hidden instead of displayed.
    name: 'C1: work item with an empty id is hidden by the panel',
    text: mutated((state) => { state.workItems[0].id = '' }),
    panelOk: true,
    presetOk: false,
    presetCode: 'GUIDE_STATE_INVALID',
    items: [
      { id: 'W2', title: '第二项', status: 'todo' },
    ],
  },
]

for (const testCase of CASES) {
  const label = testCase.name
  const panel = panelView(testCase.text)
  const preset = presetView(testCase.text)

  assert.equal(panel.ok, testCase.panelOk, `${label}: panel ok`)
  assert.equal(preset.ok, testCase.presetOk, `${label}: preset ok`)
  if (testCase.presetCode !== undefined) {
    assert.equal(preset.code, testCase.presetCode, `${label}: preset error code`)
  }
  if (testCase.items !== undefined) {
    assert.deepEqual(panel.items, testCase.items, `${label}: panel work items`)
  } else {
    assert.equal(panel.items, null, `${label}: a rejected parse must not produce a work-item list`)
  }
}

console.log('guide-panel/project parser parity: all checks passed')
