import { accessDenied, repairCachedBible } from '@/lib/offline/verseRepair';
import { mergeVerseFragments } from '@/lib/verseFragments';
import * as api from '@/lib/api';
import { getIsOnline } from '@/lib/network';
import {
  getBibleCatalog,
  getBibleDownloadStatus,
  listFavoriteVerses,
  cacheBooks,
  cacheChapterVerses,
  canCacheBible,
  deleteDownloadedBible,
  downloadBible,
  getDownloadedSize,
  getLocalBooks,
  getLocalVerses,
  isBibleDownloaded,
  listLocalBibles,
  normalizePassage,
  searchCachedBible,
  type DownloadProgress,
} from '@/lib/offline/bibleStore';
import {
  createLocalNotebook,
  createLocalNote,
  deleteLocalNotebook,
  deleteLocalNote,
  evictNotebook,
  evictNote,
  getDirtyNotebooks,
  getDirtyNotes,
  getLocalNote,
  listLocalNotebooks,
  listLocalNotes,
  markNoteSynced,
  moveLocalNote,
  resolveNotebookLocalId,
  setNoteServerId,
  updateLocalNotebook,
  updateLocalNote,
  upsertNoteFromServer,
  upsertNotebookFromServer,
} from '@/lib/offline/notesStore';
import {
  addLocalFavorite,
  getLocalChapterFavorites,
  getLocalChapterNotes,
  getLocalHighlights,
  removeLocalFavorite,
  saveLocalVerseNote,
  setLocalHighlight,
  upsertFavoritesFromServer,
  upsertHighlightsFromServer,
  upsertVerseNotesFromServer,
} from '@/lib/offline/readerStore';
import {
  areCrossRefsDownloaded,
  deleteCrossReferences,
  deleteDictionary,
  downloadCrossReferences,
  downloadDictionary,
  getChapterArcs,
  getChapterConnections,
  getCrossRefsDownloadInfo,
  getDictionaryDownloadInfo,
  getLocalCrossReferences,
  getLocalDictionaryEntry,
  isDictionaryDownloaded,
  searchLocalDictionary,
  type ChapterConnection,
  type StudyDownloadInfo,
  type StudyDownloadProgress,
} from '@/lib/offline/studyStore';
import { uploadEmbeddedNoteImages } from '@/lib/noteImageSync';
import { syncAll } from '@/lib/sync';
import { indexNote, noteMatches } from '@/lib/noteLibrary';
import { normalizeSearch } from '@/lib/note-workspace';
import { nowIso } from '@/lib/db';
import type { Book, CrossReference, HighlightItem, Notebook, NotebookNote, StrongEntry, Verse } from '@/lib/types';

export { downloadBible, deleteDownloadedBible, getDownloadedSize, listLocalBibles, isBibleDownloaded };
export {
  areCrossRefsDownloaded,
  deleteCrossReferences,
  deleteDictionary,
  downloadCrossReferences,
  downloadDictionary,
  getChapterArcs,
  getChapterConnections,
  getCrossRefsDownloadInfo,
  getDictionaryDownloadInfo,
  isDictionaryDownloaded,
};
export type { ChapterConnection, DownloadProgress, StudyDownloadInfo, StudyDownloadProgress };

export type RecentNotebookNote = NotebookNote & {
  notebookName: string;
};

/** Online + sesión → trabajar contra el servidor; offline → SQLite. */
function useRemote(): boolean {
  return getIsOnline() && !!api.getApiToken();
}

async function cacheNotebooksFromServer(notebooks: Notebook[]) {
  for (const nb of notebooks) await upsertNotebookFromServer(nb);
}

async function cacheNotesFromServer(notes: NotebookNote[]) {
  for (const n of notes) await upsertNoteFromServer(n);
}

export async function initOffline() {
  const { getDb } = await import('@/lib/db');
  await getDb();
}

export async function repoListBibles() {
  return getBibleCatalog();
}

export async function repoListBiblesWithStatus() {
  return getBibleDownloadStatus();
}

export async function repoListBooks(bibleId: number): Promise<{ books: Book[] }> {
  if (await isBibleDownloaded(bibleId)) {
    return { books: await getLocalBooks(bibleId) };
  }
  if (getIsOnline()) {
    try {
      const res = await api.listBooks(bibleId);
      await cacheBooks(bibleId, res.books);
      return res;
    } catch (error) {
      if (accessDenied(error)) throw error;
      const books = await getLocalBooks(bibleId);
      if (!books.length) throw error;
      return { books };
    }
  }
  const books = await getLocalBooks(bibleId);
  if (books.length === 0) throw new Error('Descarga esta versión para leer sin conexión');
  return { books };
}

export async function repoGetVerses(bibleId: number, bookId: number, chapter: number): Promise<{ verses: Verse[] }> {
  if (await isBibleDownloaded(bibleId)) {
    if (getIsOnline()) await repairCachedBible(bibleId);
    const verses = await getLocalVerses(bibleId, bookId, chapter);
    if (verses.length > 0) return { verses };
  }
  if (getIsOnline()) {
    try {
      const res = await api.getVerses(bibleId, bookId, chapter);
      const verses = normalizePassage(res.verses, bookId, chapter);
      if (await canCacheBible(bibleId)) {
        await cacheChapterVerses(bibleId, bookId, chapter, verses).catch(() => {});
      }
      return { verses };
    } catch (error) {
      if (accessDenied(error)) throw error;
      const verses = await getLocalVerses(bibleId, bookId, chapter);
      if (!verses.length) throw error;
      return { verses };
    }
  }
  const verses = await getLocalVerses(bibleId, bookId, chapter);
  if (verses.length === 0) throw new Error('Capítulo no disponible offline. Descarga la versión en Perfil → Descargas.');
  return { verses };
}

export async function repoSearchVerses(bibleId: number, query: string, selected = false) {
  if (!bibleId) {
    const catalog = await repoListBibles();
    bibleId = catalog.defaultBibleId ?? catalog.bibles[0]?.bibleId;
    if (!bibleId) throw new Error('No hay versiones disponibles.');
  }
  const local = await searchCachedBible(bibleId, query, selected);
  if (local && (local.verses.length || local.isReference || !getIsOnline())) {
    return { ...local, source: 'local' as const };
  }
  if (getIsOnline()) {
    try {
      const res = await api.searchVerses(bibleId, query, selected);
      const verses = mergeVerseFragments(res.verses);
      return { ...res, verses, total: verses.length, bibleId: res.bibleId ?? bibleId, source: 'remote' as const };
    } catch (error) {
      if (!local || accessDenied(error)) throw error;
      return { ...local, source: 'local' as const };
    }
  }
  throw new Error('Descarga la versión para buscar sin conexión.');
}

export async function repoGetCrossReferences(
  bibleId: number,
  bookId: number,
  chapter: number,
  verse: number,
): Promise<{ references: CrossReference[] }> {
  if (getIsOnline()) {
    try {
      return await api.getCrossReferences(bibleId, bookId, chapter, verse);
    } catch {
      // Caída puntual del servidor: probar la copia local
    }
  }
  if (await areCrossRefsDownloaded()) {
    return { references: await getLocalCrossReferences(bibleId, bookId, chapter, verse) };
  }
  throw new Error('Referencias no disponibles offline. Descárgalas en Perfil → Descargas.');
}

export async function repoSearchDictionary(opts: {
  dict?: string;
  q?: string;
  lang?: 'all' | 'greek' | 'hebrew';
  page?: number;
  browse?: boolean;
}): Promise<{ entries: StrongEntry[]; total: number; page: number; pageSize: number; totalPages: number }> {
  if (getIsOnline()) {
    try {
      return await api.searchDictionary(opts);
    } catch {
      // Caída puntual del servidor: probar la copia local
    }
  }
  if (await isDictionaryDownloaded(opts.dict ?? 'strong')) {
    return searchLocalDictionary(opts);
  }
  throw new Error('Diccionario no disponible offline. Descárgalo en Perfil → Descargas.');
}

export async function repoGetDictionaryEntry(
  code: string,
  dict = 'strong',
): Promise<{ entry: StrongEntry | null }> {
  if (getIsOnline()) {
    try {
      return await api.getDictionaryEntry(code, dict);
    } catch {
      // Caída puntual del servidor: probar la copia local
    }
  }
  if (await isDictionaryDownloaded(dict)) {
    return { entry: await getLocalDictionaryEntry(code, dict) };
  }
  throw new Error('Diccionario no disponible offline. Descárgalo en Perfil → Descargas.');
}

async function refreshNotebooksFromServer() {
  const res = await api.listNotebooks();
  await cacheNotebooksFromServer(res.notebooks);
  for (const nb of res.notebooks) {
    const { notes } = await api.listNotebookNotes(nb.id);
    await cacheNotesFromServer(notes);
  }
}

/** Online: sync/push + pull → SQLite unificado. Offline: solo SQLite. */
async function loadNotebooksView(): Promise<{ notebooks: Notebook[] }> {
  if (useRemote()) {
    try {
      await syncAll();
    } catch {
      try {
        await refreshNotebooksFromServer();
      } catch {
        // ponytail: muestra lo que haya en SQLite
      }
    }
  }
  return { notebooks: await listLocalNotebooks() };
}

async function loadNotebookNotesView(notebookId: number): Promise<{ notes: NotebookNote[] }> {
  if (useRemote()) {
    try {
      await syncAll();
    } catch {
      try {
        const res = await api.listNotebookNotes(notebookId);
        await cacheNotesFromServer(res.notes);
      } catch {
        // ponytail: muestra lo que haya en SQLite
      }
    }
  }
  if (!(await resolveNotebookLocalId(notebookId))) return { notes: [] };
  return { notes: await listLocalNotes(notebookId) };
}

export async function repoListNotebooks(): Promise<{ notebooks: Notebook[] }> {
  return loadNotebooksView();
}

export async function repoListNotebookNotes(notebookId: number): Promise<{ notes: NotebookNote[] }> {
  return loadNotebookNotesView(notebookId);
}

// loadNotebooksView ya sincroniza todas las notas. Evitar una sincronización
// completa por cada libreta al construir la vista transversal.
async function collectNotes<T>(map: (note: NotebookNote, name: string) => T, cached = false) {
  const notebooks = cached ? await listLocalNotebooks() : (await loadNotebooksView()).notebooks;
  const notes: T[] = [];
  for (const notebook of notebooks) {
    const list = await listLocalNotes(notebook.id);
    for (const note of list) notes.push(map(note, notebook.name));
  }
  return { notebooks, notes };
}

export async function repoNoteLibrary(cached = false) {
  const library = await collectNotes(indexNote, cached);
  library.notes.sort(byRecent);
  return library;
}

function byRecent(a: { updatedAt: string }, b: { updatedAt: string }) {
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
}

export async function repoQuickNotebook() {
  const local = await listLocalNotebooks();
  const notebooks = local.length ? local : (await loadNotebooksView()).notebooks;
  return notebooks.find(nb => nb.name === 'Notas rápidas') ?? notebooks[0]
    ?? await repoCreateNotebook('Notas rápidas', 'grad-blue');
}

export async function repoListRecentNotebookNotes(limit = 3): Promise<{ notes: RecentNotebookNote[] }> {
  const { notes } = await collectNotes((note, notebookName) => ({ ...note, notebookName }));
  return { notes: notes.sort(byRecent).slice(0, limit) };
}

export async function repoSearchNotes(query: string, limit = 20): Promise<{ notes: RecentNotebookNote[] }> {
  const q = normalizeSearch(query);
  if (q.length < 2) return { notes: [] };
  const { notes } = await collectNotes((note, notebookName) => ({ ...note, notebookName }));
  const matches = notes.filter(note => noteMatches(indexNote(note, note.notebookName), q));
  return { notes: matches.sort(byRecent).slice(0, limit) };
}

/** Notas y libretas modificadas localmente que aun no se subieron al servidor. */
export async function repoCountPendingSync(): Promise<number> {
  const [notebooks, notes] = await Promise.all([getDirtyNotebooks(), getDirtyNotes()]);
  return notebooks.length + notes.length;
}

export async function repoGetNotebookNote(noteId: number): Promise<{ note: NotebookNote }> {
  if (useRemote() && noteId > 0) {
    try {
      const res = await api.getNotebookNote(noteId);
      await upsertNoteFromServer(res.note);
      // La copia local puede ser más nueva que la del servidor (dirty aún sin
      // subir, p. ej. una imagen base64 cuyo push falló). upsertNoteFromServer
      // no pisa esa copia, así que se relee SQLite para devolver siempre la
      // versión ganadora; devolver `res.note` directo haría que el editor
      // cargara la versión vieja y la guardara encima, perdiendo lo local.
      const merged = await getLocalNote(noteId);
      return { note: merged ?? res.note };
    } catch {
      // cae a SQLite (p. ej. nota solo local aún)
    }
  }
  const note = await getLocalNote(noteId);
  if (!note) throw new Error('Nota no disponible offline');
  return { note };
}

export async function repoCreateNotebook(name: string, coverImage?: string | null) {
  if (useRemote()) {
    try {
      const res = await api.createNotebook(name, coverImage);
      const ts = nowIso();
      await upsertNotebookFromServer({ id: res.id, name: res.name, coverImage: res.coverImage, createdAt: ts });
      return { id: res.id, name: res.name, coverImage: res.coverImage ?? null };
    } catch {
      // cae a cola offline
    }
  }
  const local = await createLocalNotebook(name, coverImage);
  return { id: local.id, name: local.name, coverImage: local.coverImage };
}

export async function repoUpdateNotebook(id: number, name: string, coverImage?: string | null) {
  if (useRemote() && id > 0) {
    try {
      await api.updateNotebook(id, name, coverImage);
      const ts = nowIso();
      await upsertNotebookFromServer({ id, name, coverImage, createdAt: ts });
      return { ok: true };
    } catch {
      // cae a cola offline
    }
  }
  await updateLocalNotebook(id, name, coverImage);
  return { ok: true };
}

export async function repoDeleteNotebook(id: number) {
  if (useRemote() && id > 0) {
    try {
      await api.deleteNotebook(id);
      await evictNotebook(id);
      return { ok: true };
    } catch {
      // cae a cola offline
    }
  }
  await deleteLocalNotebook(id);
  return { ok: true };
}

export async function repoCreateNotebookNote(notebookId: number, title: string, content: string) {
  const finalTitle = title.trim() || 'Sin título';
  // Las imágenes insertadas sin conexión viajan en base64 dentro del HTML: se
  // suben y se dejan como URL para no guardar megas en la base de datos.
  content = await uploadEmbeddedNoteImages(content);
  const note = await createLocalNote(notebookId, finalTitle, content);
  if (useRemote() && notebookId > 0) {
    try {
      const res = await api.createNotebookNote(notebookId, finalTitle, content);
      await setNoteServerId(note.id, res.id);
      return { id: res.id, title: finalTitle, content };
    } catch {
      // queda en SQLite como dirty para reintentar luego
    }
  }
  return { id: note.id, title: note.title, content: note.content };
}

export async function repoUpdateNotebookNote(noteId: number, title: string, content: string, tags?: string[]) {
  const finalTitle = title.trim() || 'Sin título';
  content = await uploadEmbeddedNoteImages(content);
  await updateLocalNote(noteId, finalTitle, content, tags ? JSON.stringify(tags) : undefined);
  if (useRemote() && noteId > 0) {
    try {
      await api.updateNotebookNote(noteId, finalTitle, content, tags);
      const local = await getLocalNote(noteId);
      if (local) await markNoteSynced(local.id);
      return { ok: true };
    } catch {
      // queda en SQLite como dirty para reintentar luego
    }
  }
  return { ok: true };
}

export async function repoMoveNotebookNote(noteId: number, notebookId: number) {
  const note = await repoGetNotebookNote(noteId);
  if (useRemote() && noteId > 0 && notebookId > 0) {
    try {
      await api.updateNotebookNote(noteId, note.note.title, note.note.content, parseTags(note.note.tags), notebookId);
      const fresh = await api.getNotebookNote(noteId);
      await upsertNoteFromServer(fresh.note);
      return { ok: true };
    } catch {
      // cae a cola offline
    }
  }
  await moveLocalNote(noteId, notebookId);
  return { ok: true };
}

function parseTags(raw?: string): string[] | undefined {
  try {
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

export async function repoDeleteNotebookNote(noteId: number) {
  if (useRemote() && noteId > 0) {
    try {
      await api.deleteNotebookNote(noteId);
      await evictNote(noteId);
      return { ok: true };
    } catch {
      // cae a cola offline
    }
  }
  await deleteLocalNote(noteId);
  return { ok: true };
}

export async function repoGetHighlights(bookId: number, chapter: number, bibleId: number) {
  if (getIsOnline()) {
    try {
      const res = await api.getHighlights(bookId, chapter, bibleId);
      await upsertHighlightsFromServer(bookId, chapter, bibleId, res.highlights);
      return res;
    } catch {
      // fall through
    }
  }
  return { highlights: await getLocalHighlights(bookId, chapter, bibleId) };
}

export async function repoSetHighlights(
  bookId: number,
  chapter: number,
  verses: number[],
  color: string | null,
  bibleId: number,
) {
  for (const v of verses) {
    await setLocalHighlight(bookId, chapter, v, color, bibleId);
  }
  if (getIsOnline()) {
    try {
      await api.setHighlights(bookId, chapter, verses, color, bibleId);
      const { run } = await import('@/lib/db');
      for (const v of verses) {
        await run(
          'UPDATE highlights SET dirty = 0 WHERE book_id = ? AND chapter = ? AND verse = ? AND bible_id = ?',
          [bookId, chapter, v, bibleId],
        );
      }
    } catch {
      // queued via dirty flag
    }
  }
  return { ok: true };
}

export async function repoListFavorites() {
  if (getIsOnline()) {
    try {
      const res = await api.listFavorites();
      await upsertFavoritesFromServer(res.favorites);
      return res;
    } catch {
      // fall through
    }
  }
  return { favorites: await listFavoriteVerses() };
}

export async function repoListRecentHighlights(limit = 3): Promise<{ highlights: HighlightItem[] }> {
  if (getIsOnline()) {
    try {
      const res = await api.getAllHighlights();
      return {
        highlights: [...res.highlights]
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
          .slice(0, limit),
      };
    } catch {
      // fall through
    }
  }

  const { getAll } = await import('@/lib/db');
  const rows = await getAll<{
    id: number;
    server_id: number | null;
    bible_id: number;
    book_id: number;
    chapter: number;
    verse: number;
    color: string;
    created_at: string | null;
    book_name: string | null;
    text: string | null;
  }>(
    `SELECT h.id, h.server_id, h.bible_id, h.book_id, h.chapter, h.verse, h.color, h.created_at,
            b.book_name, v.text
     FROM highlights h
     LEFT JOIN books b ON b.bible_id = h.bible_id AND b.book_id = h.book_id
     LEFT JOIN verses v ON v.bible_id = h.bible_id
       AND v.book_id = h.book_id
       AND v.chapter = h.chapter
       AND v.verse = h.verse
     WHERE h.deleted = 0
     ORDER BY h.created_at DESC
     LIMIT ?`,
    [limit],
  );

  return {
    highlights: rows.map((r) => ({
      id: r.server_id ?? r.id,
      book_id: r.book_id,
      chapter: r.chapter,
      verse: r.verse,
      color: r.color,
      created_at: r.created_at ?? '',
      book_name: r.book_name ?? '',
      text: r.text ?? '',
      bible_id: r.bible_id,
    })),
  };
}

export async function repoGetChapterFavorites(bibleId: number, bookId: number, chapter: number) {
  if (getIsOnline()) {
    try {
      const res = await api.listFavorites();
      await upsertFavoritesFromServer(res.favorites);
    } catch {
      // use local
    }
  }
  return getLocalChapterFavorites(bibleId, bookId, chapter);
}

export async function repoAddFavorite(bibleId: number, bookId: number, chapter: number, verse: number) {
  await addLocalFavorite(bibleId, bookId, chapter, verse);
  if (getIsOnline()) {
    try {
      const res = await api.addFavorite(bibleId, bookId, chapter, verse);
      const { setFavoriteServerId } = await import('@/lib/offline/readerStore');
      // ponytail: find latest dirty favorite for this verse
      const { getAll } = await import('@/lib/db');
      const row = await getAll<{ id: number }>(
        `SELECT id FROM favorites WHERE bible_id = ? AND book_id = ? AND chapter = ? AND verse = ? AND dirty = 1 ORDER BY id DESC LIMIT 1`,
        [bibleId, bookId, chapter, verse],
      );
      if (row[0]) await setFavoriteServerId(row[0].id, res.id);
    } catch {
      // queued
    }
  }
  return { success: true };
}

export async function repoDeleteFavorite(id: number) {
  await removeLocalFavorite(id);
  if (getIsOnline()) {
    try {
      if (id > 0) await api.deleteFavorite(id);
    } catch {
      // queued
    }
  }
  return { success: true };
}

export async function repoGetChapterNotes(bookId: number, chapter: number) {
  if (getIsOnline()) {
    try {
      const res = await api.getChapterNotes(bookId, chapter);
      await upsertVerseNotesFromServer(res.links);
      return res;
    } catch {
      // fall through
    }
  }
  return { links: await getLocalChapterNotes(bookId, chapter) };
}

/**
 * Todas las notas de versículo, para la sección «Versículos».
 *
 * Con red se traen del servidor y se guardan, que es la única forma de ver aquí
 * lo escrito desde la web o desde otro teléfono. Sin red, o si la petición
 * falla, se lee lo guardado. En los dos casos se devuelve la copia local: así
 * la lista siempre enseña lo mismo que el lector, incluidas las notas que
 * todavía no se han podido subir.
 */
export async function repoGetAllVerseNotes(bibleId: number) {
  if (getIsOnline()) {
    try {
      const res = await api.getAllVerseNotes(bibleId);
      await upsertVerseNotesFromServer(res.links);
    } catch {
      // sin conexión útil: se lee lo que haya en el teléfono
    }
  }
  const { getLocalVerseNotes } = await import('@/lib/offline/readerStore');
  return { links: await getLocalVerseNotes(bibleId) };
}

export async function repoDeleteVerseNote(noteId: number) {
  const { deleteLocalVerseNote } = await import('@/lib/offline/readerStore');
  await deleteLocalVerseNote(noteId);
  if (getIsOnline()) {
    try {
      if (noteId > 0) await api.deleteVerseNote(noteId);
      const { markVerseNoteSynced } = await import('@/lib/offline/readerStore');
      // ponytail: purge handled on next sync pull
    } catch {
      // queued
    }
  }
  return { ok: true };
}

export async function repoSaveVerseNote(bookId: number, chapter: number, verse: number, noteContent: string) {
  await saveLocalVerseNote(bookId, chapter, verse, noteContent);
  if (getIsOnline()) {
    try {
      await api.saveVerseNote(bookId, chapter, verse, noteContent);
    } catch {
      // queued
    }
  }
  return { success: true };
}
