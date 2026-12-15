// Fuente web lib/verse-fragments.ts. Regenerar con node scripts/sync_bible.cjs.
/** Un número puede ocupar varias filas. Las uniones con datos privados se
 * agrupan por ID de la anotación y conservan el orden de la consulta. */
export function joinTextRows<T, K extends keyof T>(
  rows: readonly T[],
  key: (row: T) => string | number,
  field: K,
): T[] {
  const joined = new Map<string | number, T>()
  for (const row of rows) {
    const id = key(row)
    const first = joined.get(id)
    if (!first) {
      joined.set(id, row)
      continue
    }
    const left = String(first[field] ?? "").trimEnd()
    const right = String(row[field] ?? "").trimStart()
    joined.set(id, { ...first, [field]: left && right ? left + " " + right : left || right })
  }
  return [...joined.values()]
}

/** Recibe una sola edición. El ID estable del versículo es el del primer
 * fragmento. También ordenamos aquí para admitir respuestas de API antiguas. */
export function mergeVerseFragments<T extends {
  id: number
  bookId: number
  chapter: number
  verse: number
  text: string
}>(rows: readonly T[]): T[] {
  const ordered = [...rows].sort((a, b) =>
    a.bookId - b.bookId || a.chapter - b.chapter || a.verse - b.verse || a.id - b.id)
  return joinTextRows(ordered, (row) => [row.bookId, row.chapter, row.verse].join(":"), "text")
}
