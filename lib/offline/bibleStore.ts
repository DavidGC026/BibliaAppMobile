import * as api from '@/lib/api';
import { getAll, getFirst, getMeta, nowIso, run, withWriteTransaction } from '@/lib/db';
import type { BibleVersion, Book, Verse } from '@/lib/types';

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
  return bible?.canDownload === true;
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

export async function searchLocalVerses(bibleId: number, query: string, limit = 30): Promise<Verse[]> {
  const rows = await getAll<{ id: number; book_id: number; chapter: number; verse: number; text: string; book_name: string }>(
    `SELECT v.id, v.book_id, v.chapter, v.verse, v.text, b.book_name
     FROM verses v
     JOIN books b ON b.bible_id = v.bible_id AND b.book_id = v.book_id
     WHERE v.bible_id = ? AND v.text LIKE ? COLLATE NOCASE
     ORDER BY v.book_id, v.chapter, v.verse
     LIMIT ?`,
    [bibleId, `%${query}%`, limit],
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
    if ((error as Error & { status?: number }).status === 403) throw error;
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
    all.push(...verses);
  }
  return all;
}

async function insertVerses(bibleId: number, verses: Verse[], write: typeof run = run) {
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
  if (meta.canDownload !== true) {
    throw new Error('La licencia de esta versión solo permite lectura en línea.');
  }
  if (await isBibleDownloaded(bibleId)) return;

  await upsertBibleMeta(meta);
  const { books } = await api.listBooks(bibleId);

  for (const book of books) {
    await run(
      `INSERT OR REPLACE INTO books (bible_id, book_id, book_name, chapters)
       VALUES (?, ?, ?, ?)`,
      [bibleId, book.bookId, book.bookName, book.chapters],
    );
  }

  const total = books.length;
  const checkpointKey = bibleCheckpointKey(bibleId);
  let completedBooks: number[] = [];
  try {
    const saved = JSON.parse(await getMeta(checkpointKey) ?? '[]');
    if (Array.isArray(saved)) {
      completedBooks = books.filter((book) => saved.includes(book.bookId)).map((book) => book.bookId);
    }
  } catch { /* Un punto de reanudación inválido se reconstruye. */ }
  let current = completedBooks.length;
  onProgress?.({ phase: 'Biblia', current, total });

  for (const book of books) {
    if (completedBooks.includes(book.bookId)) continue;
    onProgress?.({ phase: book.bookName, current, total });

    let verses = await fetchBookVersesBulk(bibleId, book.bookId);
    if (!verses) {
      verses = await fetchBookVersesByChapter(bibleId, book.bookId, book.chapters);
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
    await db.runAsync('DELETE FROM meta WHERE key = ?', [checkpointKey]);
  });
}

export async function deleteDownloadedBible(bibleId: number) {
  await withWriteTransaction(async (db) => {
    await db.runAsync('DELETE FROM verses WHERE bible_id = ?', [bibleId]);
    await db.runAsync('DELETE FROM books WHERE bible_id = ?', [bibleId]);
    await db.runAsync('UPDATE bibles SET downloaded = 0, downloaded_at = NULL WHERE bible_id = ?', [bibleId]);
    await db.runAsync('DELETE FROM meta WHERE key = ?', [bibleCheckpointKey(bibleId)]);
  });
}

export async function cacheBibleCatalog(bibles: BibleVersion[]) {
  for (const b of bibles) {
    await upsertBibleMeta(b);
  }
  const allowedIds = new Set(bibles.filter((b) => b.canDownload === true).map((b) => b.bibleId));
  const local = await listLocalBibles();
  for (const bible of local) {
    if (bible.downloaded && !allowedIds.has(bible.bibleId)) {
      await deleteDownloadedBible(bible.bibleId);
    }
  }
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

export async function cacheChapterVerses(bibleId: number, _bookId: number, _chapter: number, verses: Verse[]) {
  await insertVerses(bibleId, verses);
}
