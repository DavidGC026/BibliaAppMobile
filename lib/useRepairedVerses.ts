import { useEffect, useMemo, useState } from 'react';
import { updateRepairedVerses, watchVerseRepairs, type VerseRepair } from './offline/verseUpdates';
import type { Verse } from './types';

/** Mantener la selección y la posición. La lectura iniciada sin red también
 * puede terminar después de la reparación, por eso se combina al renderizar. */
export function useRepairedVerses(bibleId: number, rows: Verse[]) {
  const [repair, setRepair] = useState<VerseRepair | null>(null);
  useEffect(() => {
    setRepair(null);
    return watchVerseRepairs(bibleId, setRepair);
  }, [bibleId]);
  return useMemo(() => updateRepairedVerses(rows, bibleId, repair), [rows, bibleId, repair]);
}
