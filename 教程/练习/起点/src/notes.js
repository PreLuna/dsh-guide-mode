export function addNote(notes, text) {
  const value = String(text ?? '').trim()
  if (value === '') throw new Error('NOTE_EMPTY: 笔记不能为空')
  return [...notes, { id: notes.length + 1, text: value }]
}

export function listNotes(notes) {
  return notes.map((note) => `${note.id}. ${note.text}`)
}
