import type { TryRecord } from '../services/contracts'

export interface CutGroup {
  seed: number
  label: string
  tries: TryRecord[]
  best: TryRecord | null
}

/** Quickest completed try. */
export function bestTry(tries: readonly TryRecord[]): TryRecord | null {
  return tries
    .filter((t) => t.status === 'completed')
    .reduce<TryRecord | null>((best, t) => (!best || t.elapsedMs < best.elapsedMs ? t : best), null)
}

/** Groups tries by seed, numbering cuts in the order they were first played. */
export function groupByCut(tries: readonly TryRecord[]): CutGroup[] {
  const groups = new Map<number, TryRecord[]>()
  for (const t of tries) groups.set(t.seed, [...(groups.get(t.seed) ?? []), t])
  return [...groups].map(([seed, list], i) => ({
    seed,
    label: `Cut ${i + 1}`,
    tries: list,
    best: bestTry(list),
  }))
}

/** Time gained or lost against the completed try before this one, in the same list. */
export function changeFromPrevious(tries: readonly TryRecord[], current: TryRecord): number | null {
  if (current.status !== 'completed') return null
  const earlier = tries.slice(0, tries.indexOf(current)).filter((t) => t.status === 'completed')
  const previous = earlier.at(-1)
  return previous ? current.elapsedMs - previous.elapsedMs : null
}

export function formatTime(ms: number): string {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}
