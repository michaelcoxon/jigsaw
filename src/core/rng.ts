import type { Rng } from './contracts'

/** mulberry32: small, fast and identical in every browser. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** An independent stream per item, so changing one edge never reshuffles the rest. */
export const deriveRng = (seed: number, index: number): Rng =>
  createRng(Math.imul(seed ^ Math.imul(index + 1, 0x9e3779b1), 0x85ebca6b))

export const MAX_SEED = 999_999_999

export const randomSeed = () => 1 + Math.floor(Math.random() * MAX_SEED)

export function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}
