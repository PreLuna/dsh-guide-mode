import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { WRITER_KINDS, parseDocument, renderDocument, validateState } from '../core/index.js'

test('the checked-in schema 2 sample parses, validates, and round-trips', () => {
  const text = readFileSync(new URL('../test-fixtures/project-v2.md', import.meta.url), 'utf8')
  const parsed = parseDocument(text)
  assert.equal(parsed.state.schema, 2)
  assert.equal(parsed.state.workItems[0].acceptanceCriteria[0].id, 'C1')
  const result = validateState(parsed.state)
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  assert.ok(parsed.state.version >= 1)
  assert.ok(WRITER_KINDS.includes(parsed.state.basis.writerKind))
  const rerendered = renderDocument(parsed.state)
  assert.deepEqual(parseDocument(rerendered).state, parsed.state)
})
