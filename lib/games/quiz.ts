import { type MemoryPair, type QuizId } from "./content"
import { normalizeAnswer, shuffle } from "./engine"

export type ChoiceCount = 4 | 6
export const parseChoiceCount = (value: unknown): ChoiceCount => value === 6 ? 6 : 4
export interface QuizQuestion {
  pair: MemoryPair
  character?: string
  answer: string
  options: string[]
}

/** The pool and seed belong to the saved round, so content edits cannot change it. */
export function createQuizQuestions(pairs: readonly MemoryPair[], game: QuizId, random = Math.random, choiceCount: ChoiceCount = 4, focus?: MemoryPair): QuizQuestion[] {
  const unique = new Map<string, MemoryPair>()
  const stories = new Set<string>()
  for (const pair of [...pairs].sort((a, b) => a.id.localeCompare(b.id))) {
    const name = normalizeAnswer(pair.left), story = normalizeAnswer(pair.right)
    if (unique.has(name) || stories.has(story)) continue
    unique.set(name, pair); stories.add(story)
  }
  const pool = [...unique.values()]
  if (pool.length < (game === "identity" ? 4 : 2)) return []
  const selected = focus ? pool.filter(pair => pair.id === focus.id) : shuffle(pool, random).slice(0, 5)
  // A full round always contains both kinds, without a predictable alternating pattern.
  const truths = shuffle(selected.map((_, index) => index % 2 === 0), random)
  if (focus) truths[0] = random() < 0.5
  return selected.map((pair, index) => {
    const others = shuffle(pool.filter(candidate => candidate.id !== pair.id), random)
    if (game === "identity") return { pair, answer: pair.left, options: shuffle([pair.left, ...others.slice(0, choiceCount - 1).map(candidate => candidate.left)], random) }
    const truth = truths[index]
    return { pair, character: truth ? pair.left : others[0].left, answer: truth ? "Verdadero" : "Falso", options: ["Verdadero", "Falso"] }
  })
}
