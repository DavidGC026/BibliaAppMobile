import * as api from '@/lib/api';
import { getAll, getFirst, withWriteTransaction } from '@/lib/db';
import { getIsOnline } from '@/lib/network';
import { publishVerseRepair } from './verseUpdates';
import type { Verse } from '@/lib/types';

const keyPrefix = 'bible_fragments_v1:';
export const verseRepairKey = (bibleId: number) => keyPrefix + bibleId;
const pending = new Map<number, Promise<boolean>>();

export function accessDenied(error: unknown) {
  return [401, 403, 404].includes((error as { status?: number } | null)?.status ?? 0);
}

export function validVerse(row: Verse) {
  return row && [row.bookId, row.chapter, row.id].every(n => Number.isSafeInteger(n) && n > 0) &&
    Number.isSafeInteger(row.verse) && row.verse >= 0 && typeof row.text === 'string';
}

/** Una copia anterior puede ser una descarga completa, un libro de una
 * descarga interrumpida o tan solo un capítulo visto. No insertar filas
 * ajenas a esa copia, ni reconstruir las tablas de datos personales. */
async function repair(bibleId: number): Promise<boolean> {
  const key = verseRepairKey(bibleId);
  const local = await getFirst<{ capabilities_json: string | null }>(
    `SELECT capabilities_json FROM bibles b WHERE b.bible_id = ?
     AND NOT EXISTS (SELECT 1 FROM meta WHERE key = ? AND value = '1')
     AND EXISTS (SELECT 1 FROM verses WHERE bible_id = b.bible_id)`,
    [bibleId, key],
  );
  if (!local) return true;
  const capabilities = JSON.parse(local.capabilities_json ?? '{}');
  if (!getIsOnline() || capabilities?.canDownload !== true || capabilities.canRead === false) return false;

  const data = await api.getVerseRepairs(bibleId);
  if (data.repair !== 1 || data.bibleId !== bibleId || !Array.isArray(data.verses) ||
      data.total !== data.verses.length ||
      data.verses.some(v => !validVerse(v) || !v.text.trim()) ||
      new Set(data.verses.map(v => [v.bookId, v.chapter, v.verse].join(':'))).size !== data.total) {
    return false;
  }

  await withWriteTransaction(async db => {
    for (const v of data.verses) {
      await db.runAsync(
        'UPDATE verses SET id = ?, text = ? WHERE bible_id = ? AND book_id = ? AND chapter = ? AND verse = ?',
        [v.id, v.text, bibleId, v.bookId, v.chapter, v.verse],
      );
    }
    await db.runAsync(
      `INSERT OR REPLACE INTO meta (key, value)
       SELECT ?, '1' WHERE EXISTS (SELECT 1 FROM verses WHERE bible_id = ?)`,
      [key, bibleId],
    );
  });
  publishVerseRepair(bibleId, data.verses);
  return true;
}

/** Catálogo, lectura y búsqueda comparten la misma solicitud. Ante fallo
 * transitorio queda pendiente sin inutilizar el texto que ya había. */
export function repairCachedBible(bibleId: number): Promise<boolean> {
  const active = pending.get(bibleId);
  if (active) return active;
  const task = repair(bibleId).catch(error => {
    if (accessDenied(error)) throw error;
    return false;
  }).finally(() => pending.delete(bibleId));
  pending.set(bibleId, task);
  return task;
}

export async function repairCachedBibles() {
  if (!getIsOnline()) return;
  const rows = await getAll<{ bible_id: number }>(
    `SELECT bible_id FROM bibles b
     WHERE NOT EXISTS (SELECT 1 FROM meta WHERE key = ? || b.bible_id AND value = '1')
       AND EXISTS (SELECT 1 FROM verses WHERE bible_id = b.bible_id)`,
    [keyPrefix],
  );
  for (const row of rows) {
    if (!getIsOnline()) return;
    await repairCachedBible(row.bible_id).catch(() => {});
  }
}
