// Fuente web lib/bible-url.ts. Regenerar con node scripts/sync_bible.cjs.
/** USFM book abbreviations ↔ database book IDs (1–66) */
export const BOOK_ABBR_TO_ID: Record<string, number> = {
  GEN: 1, EXO: 2, LEV: 3, NUM: 4, DEU: 5, JOS: 6, JDG: 7, RUT: 8, "1SA": 9, "2SA": 10,
  "1KI": 11, "2KI": 12, "1CH": 13, "2CH": 14, EZR: 15, NEH: 16, EST: 17, JOB: 18, PSA: 19, PRO: 20,
  ECC: 21, SNG: 22, ISA: 23, JER: 24, LAM: 25, EZK: 26, DAN: 27, HOS: 28, JOL: 29, AMO: 30,
  OBA: 31, JON: 32, MIC: 33, NAM: 34, HAB: 35, ZEP: 36, HAG: 37, ZEC: 38, MAL: 39, MAT: 40,
  MRK: 41, LUK: 42, JHN: 43, ACT: 44, ROM: 45, "1CO": 46, "2CO": 47, GAL: 48, EPH: 49, PHP: 50,
  COL: 51, "1TH": 52, "2TH": 53, "1TI": 54, "2TI": 55, TIT: 56, PHM: 57, HEB: 58, JAS: 59, "1PE": 60,
  "2PE": 61, "1JN": 62, "2JN": 63, "3JN": 64, JUD: 65, REV: 66,
}

export const BOOK_ID_TO_ABBR: Record<number, string> = Object.fromEntries(
  Object.entries(BOOK_ABBR_TO_ID).map(([abbr, id]) => [id, abbr]),
)

export interface ParsedPassageSlug {
  bookAbbr: string
  chapter: number
  verse?: string
  bibleAbbr?: string
}

/** Admite la selección que genera el lector (16,18-20) y los enlaces USFM. */
export function parsePassageSlug(passage: string): ParsedPassageSlug | null {
  const match = passage.match(/^([a-z0-9]{3})\.(\d+)(?:\.(\d+(?:-\d+)?(?:[,.]\d+(?:-\d+)?)*))?(?:\.([a-z][a-z0-9_-]*))?$/i)
  if (!match) return null
  const bookAbbr = match[1].toUpperCase()
  const chapter = positiveInteger(match[2])
  if (!BOOK_ABBR_TO_ID[bookAbbr] || !chapter) return null
  return { bookAbbr, chapter, verse: match[3]?.replaceAll(".", ","), bibleAbbr: match[4]?.toUpperCase() }
}

function positiveInteger(value: string | null) {
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

export function parseBiblePassageLink(query: string) {
  const match = query.match(/\/bible\/(\d+)\/([^/?#\s]+)/i)
  if (!match) return null
  const bibleId = positiveInteger(match[1])
  const slug = parsePassageSlug(match[2].replace(/%2c/gi, ","))
  if (!bibleId || !slug) return null
  return { ...slug, bibleId, bookId: BOOK_ABBR_TO_ID[slug.bookAbbr] }
}

/** Filtrar el capítulo real evita inventar números ausentes y expandir rangos arbitrarios. */
export function selectPassage<T extends { verse: number }>(chapter: T[], selection?: string) {
  if (!selection) return chapter
  if (!/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(selection)) return []
  const ranges = selection.split(",").map((range) => {
    const [start, end = start] = range.split("-").map(Number)
    return { start, end }
  })
  return chapter.filter(({ verse }) => ranges.some(({ start, end }) => start <= verse && verse <= end))
}

function normalize(str: string) {
  return str.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "")
}

/** Admite libros numerados y referencias como «1 Pedro 5» o «Juan 3:16–18». */
export function parseTextReference(
  query: string,
  books: readonly { bookId: number; bookName: string }[],
) {
  const match = query.trim().replace(/\s+/g, " ").match(/^((?:[1-3]\s*)?[\p{L} ]+?)\s+(\d+)(?:\s*[:,]\s*(\d+)(?:\s*[-–]\s*(\d+))?)?$/u)
  if (!match) return null
  const [, name, chapter, start, end] = match
  const term = normalize(name)
  if (!term || !positiveInteger(chapter)) return null

  const bookId = books.find(b => normalize(b.bookName) === term)?.bookId
    ?? BOOK_ABBR_TO_ID[term.toUpperCase()]
    ?? books.find(b => normalize(b.bookName).startsWith(term))?.bookId
    ?? books.find(b => normalize(b.bookName).includes(term))?.bookId
  if (!bookId) return null
  return { bookId: Number(bookId), chapter: Number(chapter), verse: start && end ? `${start}-${end}` : start as string | undefined }
}

export function buildBiblePassageUrl(options: {
  origin?: string
  bibleId: number
  bookId: number
  chapter: number
  verseRange: string
  bibleAbbr: string
}): string {
  const bookAbbr = BOOK_ID_TO_ABBR[options.bookId] || "GEN"
  const origin = options.origin || "https://biblia2.dvguzman.com"
  return `${origin}/es/bible/${options.bibleId}/${bookAbbr}.${options.chapter}.${options.verseRange}.${options.bibleAbbr}`
}
