import type { Verse } from '@/lib/types';

export type VerseRepair = {
  bibleId: number;
  byReference: ReadonlyMap<string, Verse>;
};

const listeners = new Set<(change: VerseRepair) => void>();
const key = (row: Verse) => row.bookId + ':' + row.chapter + ':' + row.verse;

export function watchVerseRepairs(bibleId: number, receive: (change: VerseRepair) => void) {
  const listener = (change: VerseRepair) => {
    if (change.bibleId === bibleId) receive(change);
  };
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Publicar solo después del commit de SQLite. Ningún texto queda en una caché global. */
export function publishVerseRepair(bibleId: number, verses: Verse[]) {
  if (!verses.length || !listeners.size) return;
  const byReference = new Map(verses.map(verse => [key(verse), verse]));
  for (const listener of listeners) listener({ bibleId, byReference });
}

export function updateRepairedVerses(rows: Verse[], bibleId: number, repair: VerseRepair | null) {
  if (!repair || repair.bibleId !== bibleId || !rows.length) return rows;
  let changed = false;
  const updated = rows.map(row => {
    const whole = repair.byReference.get(key(row));
    // Una descarga antigua contiene la última parte. Respetar textos completos
    // o revisados que lleguen más tarde y conservar los metadatos de la vista.
    if (!whole || row.text === whole.text || !whole.text.trim().endsWith(row.text.trim())) return row;
    changed = true;
    return { ...row, id: whole.id, text: whole.text };
  });
  return changed ? updated : rows;
}
