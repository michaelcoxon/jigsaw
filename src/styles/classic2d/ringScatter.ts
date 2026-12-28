import type { JoinRule, Rng, Vec } from '../../core/contracts'
import { shuffle } from '../../core/rng'
import type { FlatCut } from './flat'

/** Lays loose pieces around an empty middle that is big enough to build the picture in. */
export const ringScatter = {
  place(cut: FlatCut, rng: Rng, viewAspect: number): Vec[] {
    const pitch = 12 + Math.max(...cut.pieces.map((p) => Math.max(p.bounds.width, p.bounds.height)))
    const mid = { x: cut.width / 2, y: cut.height / 2 }
    const clearX = cut.width / 2 + pitch / 2
    const clearY = cut.height / 2 + pitch / 2
    // Two fixed proportions, so the same seed gives the same start on similar screens.
    const aspect = viewAspect < 1 ? 0.7 : 1.5

    const slots: { x: number; y: number; reach: number }[] = []
    const extent = Math.ceil((Math.max(cut.width, cut.height) * 2) / pitch + Math.sqrt(cut.pieces.length)) + 2
    for (let j = -extent; j <= extent; j++) {
      for (let i = -extent; i <= extent; i++) {
        const x = i * pitch
        const y = j * pitch
        if (Math.abs(x) < clearX && Math.abs(y) < clearY) continue
        slots.push({ x, y, reach: Math.max(Math.abs(x) / aspect, Math.abs(y)) })
      }
    }
    slots.sort((a, b) => a.reach - b.reach)
    const chosen = shuffle(slots.slice(0, cut.pieces.length), rng)
    return cut.pieces.map(({ bounds }, i) => ({
      x: mid.x + chosen[i].x + (rng() - 0.5) * 10 - (bounds.x + bounds.width / 2),
      y: mid.y + chosen[i].y + (rng() - 0.5) * 10 - (bounds.y + bounds.height / 2),
    }))
  },
}

export const nearby: JoinRule<Vec> = {
  fits: (a, b, tolerance) => Math.hypot(a.x - b.x, a.y - b.y) <= tolerance,
}
