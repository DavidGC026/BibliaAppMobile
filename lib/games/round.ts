import type { MemoryPair, WordPuzzle } from "./content"
import type { ReviewTarget, OnReviewAttempt } from "./review"
import type { Coordinates } from "./catalog"
import type { VerseLevel } from "./training"
import type { RoundCheckpoint } from "./saved-round"
import type { ChoiceCount } from "./quiz"
export interface RoundSettings {
  mode: "free" | "daily" | "review"
  seed: string
  dailyDate?: string
  word?: WordPuzzle
  pairs?: readonly MemoryPair[]
  choiceCount?: ChoiceCount
  review?: ReviewTarget
  level?: VerseLevel
  passages?: Coordinates[]
}
export interface RoundContext {
  settings?: RoundSettings
  roundId?: string
  checkpoint?: RoundCheckpoint
  onCheckpoint?: (checkpoint: RoundCheckpoint) => void
  onAttempt?: OnReviewAttempt
}
export function verseQuery(settings?: RoundSettings, bibleId?: number | null) {
  const query = new URLSearchParams()
  if (bibleId) query.set("bible", String(bibleId))
  if (settings?.dailyDate) query.set("daily", settings.dailyDate)
  if (settings?.passages?.length) query.set("references", settings.passages.map(passage => `${passage.bookId}:${passage.chapter}:${passage.verse}`).join(","))
  if (settings?.review && "passage" in settings.review) {
    const { passage } = settings.review
    query.set("bible", String(settings.review.bibleId))
    query.set("passage", `${passage.bookId}:${passage.chapter}:${passage.verse}`)
  }
  return `/api/games/verses${query.size ? `?${query}` : ""}`
}
