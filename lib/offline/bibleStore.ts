import * as api from '@/lib/api';
import { getAll, getFirst, getMeta, nowIso, run, withWriteTransaction } from '@/lib/db';
import { getIsOnline } from '@/lib/network';
import { accessDenied, repairCachedBible, repairCachedBibles, validVerse, verseRepairKey } from './verseRepair';
import { mergeVerseFragments } from '@/lib/verseFragments';
import { parseBiblePassageLink, parseTextReference, selectPassage } from '@/lib/bibleUrl';
import type { BibleVersion, Book, Favorite, Verse } from '@/lib/types';

export type DownloadProgress = { phase: string; current: number; total: number };
const bibleCheckpointKey = (bibleId: number) => `bible_download_books_v1:${bibleId}`;

interface BibleRow {
  bible_id: number;
  abbr: string;
  name: string;
  capabilities_json: string | null;
  downloaded: number;
  downloaded_at: string | null;
}

export async function listLocalBibles(): Promise<(BibleVersion & { downloaded: boolean; downloadedAt?: string })[]> {
  const rows = await getAll<BibleRow>('SELECT * FROM bibles ORDER BY name');
  return rows.map((r) => {
    let capabilities: Partial<BibleVersion> = {};
    try {
      capabilities = r.capabilities_json ? JSON.parse(r.capabilities_json) : {};
    } catch {
      capabilities = {};
    }
    return {
      ...capabilities,
      bibleId: r.bible_id,
      abbr: r.abbr,
      name: r.name,
      downloaded: r.downloaded === 1,
      downloadedAt: r.downloaded_at ?? undefined,
    };
  });
}

export async function canCacheBible(bibleId: number): Promise<boolean> {
  const bible = (await listLocalBibles()).find((item) => item.bibleId === bibleId);
  return bible?.canDownload === true && bible.canRead !== false;
}

export async function getBibleCatalog(sqlite = true) {
  if (getIsOnline()) {
    const result = await api.listBibles().catch(error => {
      if (!sqlite || accessDenied(error)) throw error;
      return null;
    });
    if (Array.isArray(result?.bibles)) {
      if (sqlite) await cacheBibleCatalog(result.bibles);
      return result;
    }
  }
  const local = sqlite ? await listLocalBibles() : [];
  if (!local.length) throw new Error('Conéctate a internet para consultar las versiones por primera vez.');
  const downloaded = local.find(b => b.downloaded);
  return {
    bibles: local.map(({ downloaded: _d, downloadedAt: _a, ...b }) => b),
    defaultBibleId: downloaded?.bibleId ?? local[0].bibleId,
  };
}

export async function getBibleDownloadStatus(sqlite = true) {
  const { bibles } = await getBibleCatalog(sqlite);
  const local = sqlite ? await listLocalBibles() : [];
  return Promise.all(bibles.map(async bible => {
    const meta = local.find(item => item.bibleId === bible.bibleId);
    const downloaded = meta?.downloaded === true && bible.canDownload === true;
    return {
      ...bible,
      downloaded,
      downloadedAt: meta?.downloadedAt,
      verseCount: downloaded ? await getDownloadedSize(bible.bibleId) : 0,
    };
  }));
}

export async function isBibleDownloaded(bibleId: number) {
  const row = await getFirst<{ downloaded: number }>(
    'SELECT downloaded FROM bibles WHERE bible_id = ?',
    [bibleId],
  );
  return row?.downloaded === 1;
}

export async function getLocalBooks(bibleId: number): Promise<Book[]> {
  const rows = await getAll<{ book_id: number; book_name: string; chapters: number }>(
    'SELECT book_id, book_name, chapters FROM books WHERE bible_id = ? ORDER BY book_id',
    [bibleId],
  );
  return rows.map((r) => ({ bookId: r.book_id, bookName: r.book_name, chapters: r.chapters }));
}

export async function getLocalVerses(bibleId: number, bookId: number, chapter: number): Promise<Verse[]> {
  const rows = await getAll<{ id: number; book_id: number; chapter: number; verse: number; text: string }>(
    `SELECT id, book_id, chapter, verse, text FROM verses
     WHERE bible_id = ? AND book_id = ? AND chapter = ?
     ORDER BY verse`,
    [bibleId, bookId, chapter],
  );
  const book = await getFirst<{ book_name: string }>(
    'SELECT book_name FROM books WHERE bible_id = ? AND book_id = ?',
    [bibleId, bookId],
  );
  const bookName = book?.book_name ?? '';
  return rows.map((r) => ({
    id: r.id,
    bookId: r.book_id,
    bookName,
    chapter: r.chapter,
    verse: r.verse,
    text: r.text,
  }));
}

export async function searchCachedBible(bibleId: number, query: string, selected = false) {
  const link = parseBiblePassageLink(query);
  const target = selected ? bibleId : link?.bibleId ?? bibleId;
  if (!(await isBibleDownloaded(target))) return null;
  if (getIsOnline()) await repairCachedBible(target);
  const ref = link ?? parseTextReference(query, await getLocalBooks(target));
  if (ref) {
    const chapter = await getLocalVerses(target, ref.bookId, ref.chapter);
    const verses = selectPassage(chapter, ref.verse);
    return { verses, bibleId: target, total: verses.length, isReference: true, hasMore: false };
  }
  const matches = await searchLocalVerses(target, query, 151);
  const verses = matches.slice(0, 150);
  return { verses, bibleId: target, total: verses.length, isReference: false, hasMore: matches.length > 150 };
}

// SQLite compara solo las mayúsculas ASCII con LIKE. Con GLOB podemos
// aceptar las variantes españolas en la consulta sin reescribir los textos.
const searchGroups = new Map<string, string>();
for (const letters of ['aAáÁàÀäÄâÂ', 'eEéÉèÈëËêÊ', 'iIíÍìÌïÏîÎ', 'oOóÓòÒöÖôÔ', 'uUúÚùÙüÜûÛ', 'nNñÑ', 'cCçÇ']) {
  for (const letter of letters) searchGroups.set(letter, '[' + letters + ']');
}

function searchPattern(query: string) {
  let pattern = '*';
  for (const letter of query.normalize('NFC')) {
    if ('*?[]'.includes(letter)) {
      // Los símbolos del usuario son texto literal, incluso los corchetes.
      pattern += '[' + letter + ']';
    } else {
      const group = searchGroups.get(letter);
      pattern += group ?? (/[a-zA-Z]/.test(letter)
        ? '[' + letter.toLowerCase() + letter.toUpperCase() + ']'
        : letter);
    }
  }
  return pattern + '*';
}

export async function searchLocalVerses(bibleId: number, query: string, limit = 150): Promise<Verse[]> {
  const term = searchPattern(query);
  const rows = await getAll<{ id: number; book_id: number; chapter: number; verse: number; text: string; book_name: string }>(
    `SELECT v.id, v.book_id, v.chapter, v.verse, v.text, b.book_name
     FROM verses v
     JOIN books b ON b.bible_id = v.bible_id AND b.book_id = v.book_id
     WHERE v.bible_id = ? AND (v.text GLOB ? OR b.book_name GLOB ?)
     ORDER BY v.book_id, v.chapter, v.verse
     LIMIT ?`,
    [bibleId, term, term, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    bookId: r.book_id,
    bookName: r.book_name,
    chapter: r.chapter,
    verse: r.verse,
    text: r.text,
  }));
}

/** El favorito conserva su ID y su texto histórico. Para mostrarlo,
 * consultar la copia reparada y respetar la autorización vigente. */
export async function listFavoriteVerses(): Promise<Favorite[]> {
  const allowed = new Set((await listLocalBibles())
    .filter(b => b.canRead !== false && b.canDownload === true)
    .map(b => b.bibleId));
  const rows = await getAll<Favorite>(
    `SELECT COALESCE(f.server_id, f.id) AS id, f.bible_id, f.book_id,
            COALESCE(f.book_name, b.book_name, '') AS book_name, f.chapter, f.verse,
            COALESCE(v.text, f.verse_text, '') AS verse_text, COALESCE(f.created_at, '') AS created_at
     FROM favorites f
     LEFT JOIN books b ON b.bible_id = f.bible_id AND b.book_id = f.book_id
     LEFT JOIN verses v ON v.bible_id = f.bible_id AND v.book_id = f.book_id
         AND v.chapter = f.chapter AND v.verse = f.verse
     WHERE f.deleted = 0 ORDER BY f.created_at DESC`,
  );
  return rows.map(row => allowed.has(row.bible_id) ? row : { ...row, verse_text: '' });
}

export async function getDownloadedSize(bibleId: number): Promise<number> {
  const row = await getFirst<{ cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM verses WHERE bible_id = ?',
    [bibleId],
  );
  return row?.cnt ?? 0;
}

async function upsertBibleMeta(b: BibleVersion) {
  const capabilities = JSON.stringify({
    license: b.license,
    copyright: b.copyright,
    attribution: b.attribution,
    sourceUrl: b.sourceUrl,
    catalogScope: b.catalogScope,
    canRead: b.canRead,
    canDownload: b.canDownload,
    canCopy: b.canCopy,
    canShare: b.canShare,
    canCreateImages: b.canCreateImages,
    canUseAudio: b.canUseAudio,
    hasInterlinear: b.hasInterlinear,
    cacheMaxAgeDays: b.cacheMaxAgeDays,
  });
  await run(
    `INSERT INTO bibles (bible_id, abbr, name, capabilities_json, downloaded, downloaded_at)
     VALUES (?, ?, ?, ?, 0, NULL)
     ON CONFLICT(bible_id) DO UPDATE SET
       abbr = excluded.abbr,
       name = excluded.name,
       capabilities_json = excluded.capabilities_json`,
    [b.bibleId, b.abbr, b.name, capabilities],
  );
}

async function fetchBookVersesBulk(bibleId: number, bookId: number): Promise<Verse[] | null> {
  try {
    const { verses } = await api.getVersesBulk(bibleId, bookId);
    return verses;
  } catch (error) {
    if (accessDenied(error)) throw error;
    return null;
  }
}

async function fetchBookVersesByChapter(
  bibleId: number,
  bookId: number,
  chapters: number,
): Promise<Verse[]> {
  const all: Verse[] = [];
  for (let ch = 1; ch <= chapters; ch++) {
    const { verses } = await api.getVerses(bibleId, bookId, ch);
    all.push(...normalizePassage(verses, bookId, ch));
  }
  return all;
}

export function normalizePassage(verses: Verse[], bookId: number, chapter?: number): Verse[] {
  if (!Array.isArray(verses) || !verses.length || verses.some(row =>
    !validVerse(row) || row.bookId !== bookId || (chapter !== undefined && row.chapter !== chapter))) {
    throw new Error('El texto recibido no corresponde al pasaje solicitado.');
  }
  return mergeVerseFragments(verses);
}

async function insertVerses(bibleId: number, verses: Verse[], write: typeof run) {
  // La primera escritura parte de una edición vacía. Nunca dar por
  // reparados los demás capítulos de una caché heredada.
  await write(
    `INSERT OR IGNORE INTO meta (key, value)
     SELECT ?, '1' WHERE NOT EXISTS (SELECT 1 FROM verses WHERE bible_id = ?)`,
    [verseRepairKey(bibleId), bibleId],
  );
  for (let start = 0; start < verses.length; start += 250) {
    const chunk = verses.slice(start, start + 250);
    await write(
      `INSERT OR REPLACE INTO verses (bible_id, book_id, chapter, verse, id, text) VALUES
       ${chunk.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`,
      chunk.flatMap((v) => [bibleId, v.bookId, v.chapter, v.verse, v.id, v.text]),
    );
  }
}

export async function downloadBible(
  bibleId: number,
  onProgress?: (p: DownloadProgress) => void,
): Promise<void> {
  const { bibles } = await api.listBibles();
  const meta = bibles.find((b) => b.bibleId === bibleId);
  if (!meta) throw new Error('Versión no encontrada');
  if (meta.canDownload !== true || meta.canRead === false) {
    throw new Error('La licencia de esta versión solo permite lectura en línea.');
  }
  await upsertBibleMeta(meta);
  if (await isBibleDownloaded(bibleId)) {
    if (!(await repairCachedBible(bibleId))) throw new Error('No se pudo actualizar el texto. Intenta de nuevo.');
    return;
  }
  const { books } = await api.listBooks(bibleId);
  if (!books?.length) throw new Error('No se recibieron libros para esta versión.');
  await cacheBooks(bibleId, books);

  const total = books.length;
  const checkpointKey = bibleCheckpointKey(bibleId);
  let completedBooks: number[] = [];
  try {
    const saved = JSON.parse(await getMeta(checkpointKey) ?? '[]');
    if (Array.isArray(saved)) {
      completedBooks = books.filter((book) => saved.includes(book.bookId)).map((book) => book.bookId);
    }
  } catch { /* Un punto de reanudación inválido se reconstruye. */ }
  // Los libros confirmados por un cliente anterior también pueden estar incompletos.
  if (completedBooks.length && !(await repairCachedBible(bibleId))) completedBooks = [];
  let current = completedBooks.length;
  onProgress?.({ phase: 'Biblia', current, total });

  for (const book of books) {
    if (completedBooks.includes(book.bookId)) continue;
    onProgress?.({ phase: book.bookName, current, total });

    const bulk = await fetchBookVersesBulk(bibleId, book.bookId);
    const verses = bulk
      ? normalizePassage(bulk, book.bookId)
      : await fetchBookVersesByChapter(bibleId, book.bookId, book.chapters);
    if (new Set(verses.map(v => v.chapter)).size !== book.chapters ||
        verses.some(v => v.chapter > book.chapters)) {
      throw new Error('Faltan capítulos de ' + book.bookName + '. Vuelve a intentar la descarga.');
    }
    const nextCompleted = [...completedBooks, book.bookId];
    await withWriteTransaction(async (db) => {
      await db.runAsync('DELETE FROM verses WHERE bible_id = ? AND book_id = ?', [bibleId, book.bookId]);
      await insertVerses(bibleId, verses, (sql, params = []) => db.runAsync(sql, params));
      await db.runAsync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [checkpointKey, JSON.stringify(nextCompleted)]);
    });
    completedBooks = nextCompleted;
    current++;
    onProgress?.({ phase: book.bookName, current, total });
  }

  await withWriteTransaction(async (db) => {
    await db.runAsync('UPDATE bibles SET downloaded = 1, downloaded_at = ? WHERE bible_id = ?', [nowIso(), bibleId]);
    await db.runAsync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [verseRepairKey(bibleId), '1']);
    await db.runAsync('DELETE FROM meta WHERE key = ?', [checkpointKey]);
  });
}

export async function deleteDownloadedBible(bibleId: number, removeFromCatalog = false) {
  await withWriteTransaction(async (db) => {
    await db.runAsync('DELETE FROM verses WHERE bible_id = ?', [bibleId]);
    await db.runAsync('DELETE FROM books WHERE bible_id = ?', [bibleId]);
    await db.runAsync(removeFromCatalog
      ? 'DELETE FROM bibles WHERE bible_id = ?'
      : 'UPDATE bibles SET downloaded = 0, downloaded_at = NULL WHERE bible_id = ?', [bibleId]);
    await db.runAsync('DELETE FROM meta WHERE key = ?', [bibleCheckpointKey(bibleId)]);
    await db.runAsync('DELETE FROM meta WHERE key = ?', [verseRepairKey(bibleId)]);
  });
}

export async function cacheBibleCatalog(bibles: BibleVersion[]) {
  // Un catálogo mal formado no equivale a una revocación.
  if (bibles.some(b => !b || !Number.isSafeInteger(b.bibleId) || typeof b.canDownload !== 'boolean')) {
    throw new Error('Catálogo incompleto.');
  }
  for (const b of bibles) {
    await upsertBibleMeta(b);
  }
  const local = await listLocalBibles();
  for (const bible of local) {
    const current = bibles.find(b => b.bibleId === bible.bibleId);
    if (!current || current.canRead === false) {
      await deleteDownloadedBible(bible.bibleId, true);
    } else if (!current.canDownload && (bible.downloaded || await getDownloadedSize(bible.bibleId))) {
      await deleteDownloadedBible(bible.bibleId);
    }
  }
  void repairCachedBibles().catch(() => {});
}

export async function cacheBooks(bibleId: number, books: Book[]) {
  for (const book of books) {
    await run(
      `INSERT OR REPLACE INTO books (bible_id, book_id, book_name, chapters)
       VALUES (?, ?, ?, ?)`,
      [bibleId, book.bookId, book.bookName, book.chapters],
    );
  }
}

export async function cacheChapterVerses(bibleId: number, bookId: number, chapter: number, verses: Verse[]) {
  const rows = normalizePassage(verses, bookId, chapter);
  await withWriteTransaction(async db => {
    await insertVerses(bibleId, rows, (sql, params = []) => db.runAsync(sql, params));
  });
}
