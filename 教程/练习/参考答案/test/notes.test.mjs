import assert from 'node:assert/strict'
import test from 'node:test'
import { addNote, listNotes } from '../src/notes.js'

test('adds a trimmed note', () => {
  const notes = addNote([], '  第一条  ')
  assert.deepEqual(notes, [{ id: 1, text: '第一条' }])
})

test('lists notes in insertion order', () => {
  let notes = addNote([], 'A')
  notes = addNote(notes, 'B')
  assert.deepEqual(listNotes(notes), ['1. A', '2. B'])
})

test('rejects empty notes', () => {
  assert.throws(() => addNote([], '   '), /NOTE_EMPTY/)
})

test('searches without changing the original list', async () => {
  const { searchNotes } = await import('../src/notes.js')
  const notes = addNote(addNote(addNote([], '读书'), '散步'), '买书')
  const before = structuredClone(notes)
  assert.deepEqual(searchNotes(notes, ' 书 '), [{id: 1, text: '读书'}, {id: 3, text: '买书'}])
  assert.deepEqual(searchNotes(notes, '旅行'), [])
  assert.deepEqual(searchNotes(notes, '  '), [])
  assert.deepEqual(notes, before)
})
