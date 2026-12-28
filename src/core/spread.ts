import type { ShapeParam, ShapeValues } from './contracts'
import { deriveRng } from './rng'

/** The value that says how far each edge may stray from the chosen settings: 0.2 is ±20%. */
export const SPREAD = 'spread'

/** Tells settings apart by name, so adding or reordering them never changes the others. */
const hash = (text: string) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193), 0x811c9dc5)

/**
 * One edge's or corner's own version of the settings, always the same for the same seed.
 * The random numbers don't depend on the spread, so raising it exaggerates a cut instead of
 * replacing it. It is a share of the chosen value, so a setting at zero stays there.
 */
export function varied(values: ShapeValues, params: readonly ShapeParam[], seed: number, index: number): ShapeValues {
  const spread = values[SPREAD] ?? 0
  if (!spread) return values
  const own: Record<string, number> = { ...values }
  for (const { key, min, max, hidden } of params) {
    if (hidden || !(key in values)) continue
    const by = deriveRng(seed ^ hash(key), index)() * 2 - 1
    own[key] = Math.min(max, Math.max(min, values[key] * (1 + spread * by)))
  }
  return own
}
