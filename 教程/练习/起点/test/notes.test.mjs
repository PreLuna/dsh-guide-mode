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
