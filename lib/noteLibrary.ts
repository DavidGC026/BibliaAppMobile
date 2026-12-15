import { countTasks, normalizeSearch } from './note-workspace';
import { isNotePinned, noteHtmlToPlainText, parseNoteTags, PINNED_NOTE_TAG } from './notebookCovers';
import type { NotebookNote } from './types';

export function indexNote(note: NotebookNote, notebookName: string) {
  const plain = noteHtmlToPlainText(note.content);
  const tags = parseNoteTags(note.tags).filter(tag => tag !== PINNED_NOTE_TAG);
  return {
    id: note.id,
    title: note.title,
    notebookId: note.notebookId,
    notebookName,
    updatedAt: note.updatedAt,
    pinned: isNotePinned(note.tags),
    tasks: countTasks(note.content),
    words: plain ? plain.split(/\s+/).length : 0,
    plain,
    body: normalizeSearch(plain),
    meta: normalizeSearch([note.title, notebookName, ...tags].join(' ')),
  };
}

export type NotePreview = ReturnType<typeof indexNote>;
export type NoteFilter = 'all' | 'pinned' | 'pending';

export function noteMatches(note: NotePreview, normalized: string) {
  return !normalized || note.meta.includes(normalized) || note.body.includes(normalized);
}

export function filterNotes(notes: NotePreview[], search: string, filter: NoteFilter) {
  const term = normalizeSearch(search);
  return notes.filter(note =>
    (filter !== 'pinned' || note.pinned) &&
    (filter !== 'pending' || note.tasks.done < note.tasks.total) &&
    noteMatches(note, term),
  );
}

export function noteExcerpt(note: NotePreview, search: string, length = 140) {
  const index = note.body.indexOf(normalizeSearch(search));
  const start = Math.max(0, index - 36);
  const end = start + length;
  return (start ? '…' : '') + note.plain.slice(start, end) + (end < note.plain.length ? '…' : '');
}
