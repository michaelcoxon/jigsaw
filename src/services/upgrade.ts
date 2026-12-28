import { numberedTitle } from '../core/titles'
import { newTry } from '../core/tries'
import type { Background, PuzzleRecord, PuzzleSettings, TryRecord } from './contracts'

/** Tries used to carry their own seed, so one puzzle could hold several cuts. */
type OldTry = TryRecord & { seed?: number }

/** Before that, settings and picture size weren't yet one definition. */
type OldRecord = Omit<PuzzleRecord, 'definition' | 'background' | 'tries'> & { background?: Background; tries: OldTry[] } & (
    | Pick<PuzzleRecord, 'definition'>
    | { settings: PuzzleSettings; imageWidth: number; imageHeight: number }
  )

export type StoredPuzzle = PuzzleRecord | OldRecord

export const isCurrent = (stored: StoredPuzzle): stored is PuzzleRecord =>
  'definition' in stored && 'background' in stored && stored.tries.every((t) => !('seed' in t))

function withDefinition(stored: OldRecord) {
  if ('definition' in stored) return stored
  const { settings, imageWidth, imageHeight, ...rest } = stored
  return { ...rest, definition: { version: 1 as const, ...settings, imageWidth, imageHeight } }
}

/**
 * Brings stored puzzles up to date, giving each cut a puzzle of its own.
 * Those without a background get the given one.
 * Splitting makes new ids, so the result must be stored before it is used.
 */
export function upgradePuzzles(all: readonly StoredPuzzle[], background: Background): PuzzleRecord[] {
  const titles = all.map((p) => p.title)
  return all.flatMap((stored) => {
    if (isCurrent(stored)) return stored
    const puzzle = withDefinition(stored)
    const cuts = new Map<number, TryRecord[]>()
    for (const { seed = puzzle.definition.seed, ...attempt } of puzzle.tries) {
      cuts.set(seed, [...(cuts.get(seed) ?? []), attempt])
    }
    // The first cut may have no tries left, if it was never begun.
    const main = cuts.has(puzzle.definition.seed) ? puzzle.definition.seed : [...cuts.keys()][0]
    const last = puzzle.tries.at(-1)!.id
    return [...cuts].map(([seed, tries]): PuzzleRecord => {
      const latest = tries.at(-1)!
      const current = latest.id === last
      let title = puzzle.title
      if (seed !== main) titles.push((title = numberedTitle(puzzle.title, titles)))
      return {
        ...puzzle,
        background: puzzle.background ?? background,
        id: seed === main ? puzzle.id : crypto.randomUUID(),
        title,
        updatedAt: current ? puzzle.updatedAt : (latest.finishedAt ?? latest.startedAt ?? puzzle.updatedAt),
        definition: { ...puzzle.definition, seed },
        // Only the last try still has its piece positions. The other cuts start afresh.
        tries: current ? tries : [...tries, newTry()],
      }
    })
  })
}
