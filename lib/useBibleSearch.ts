import { useEffect, useRef, useState } from 'react';
import { useRepairedVerses } from './useRepairedVerses';
import { DEFAULT_BIBLE_ID } from '@/lib/config';
import { repoListBibles, repoSearchVerses } from '@/lib/repo';
import type { BibleVersion, Verse } from '@/lib/types';

/** Cada respuesta pertenece a la consulta y la edición que la pidieron. */
export function useBibleSearch() {
  const [bibles, setBibles] = useState<BibleVersion[]>([]);
  const [bibleId, setBibleId] = useState(DEFAULT_BIBLE_ID);
  const [query, setQuery] = useState('');
  const [matches, setResults] = useState<Verse[]>([]);
  const results = useRepairedVerses(bibleId, matches);
  const [isReference, setIsReference] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const selected = useRef(false);

  useEffect(() => {
    let active = true;
    repoListBibles().then(({ bibles: list, defaultBibleId }) => {
      if (!active) return;
      setBibles(list);
      setBibleId(current => list.some(b => b.bibleId === current)
        ? current : defaultBibleId ?? list[0]?.bibleId ?? 0);
    }).catch(() => {
      if (active) setError('No se pudieron cargar las versiones.');
    });
    return () => { active = false; request.current++; };
  }, []);

  function reset() {
    request.current++;
    setLoading(false);
    setSearched(false);
    setResults([]);
    setError(null);
    setHasMore(false);
    setIsReference(false);
  }

  function changeQuery(text: string) {
    reset();
    selected.current = false;
    setQuery(text);
  }

  async function runSearch(id: number) {
    reset();
    const q = query.trim();
    if (q.length < 2) return setError('Escribe al menos dos caracteres.');
    if (!id) return setError('Elige una versión de la Biblia.');
    const current = request.current;
    setLoading(true);
    try {
      const data = await repoSearchVerses(id, q, selected.current);
      if (request.current !== current) return;
      setBibleId(data.bibleId);
      setResults(data.verses);
      setIsReference(Boolean(data.isReference));
      setHasMore(Boolean(data.hasMore));
      setSearched(true);
    } catch (err) {
      if (request.current === current) setError(err instanceof Error ? err.message : 'Error en la búsqueda.');
    } finally {
      if (request.current === current) setLoading(false);
    }
  }

  function changeBible(id: number) {
    if (!id || id === bibleId) return;
    setBibleId(id);
    selected.current = true;
    if (loading || searched) void runSearch(id);
    else reset();
  }

  return {
    bibles, bibleId, query, results, isReference, hasMore, searched, loading, error,
    search: () => runSearch(bibleId), changeBible, changeQuery,
  };
}
