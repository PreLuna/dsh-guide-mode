import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { WRITER_KINDS, parseDocument, renderDocument, validateState } from '../core/index.js'

test('the real .guide/PROJECT.md parses, validates, and round-trips', () => {
  const text = readFileSync(new URL('../../.guide/PROJECT.md', import.meta.url), 'utf8')
  const parsed = parseDocument(text)
  const result = validateState(parsed.state)
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  assert.ok(parsed.state.version >= 1)
  assert.ok(WRITER_KINDS.includes(parsed.state.basis.writerKind))
  const rerendered = renderDocument(parsed.state)
  assert.deepEqual(parseDocument(rerendered).state, parsed.state)
})
