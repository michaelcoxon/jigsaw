import type { Vec } from '../../core/contracts'
import { boundsOf } from '../../core/curve'

/** Closest two sides of a piece may come, as a share of the piece size. */
const GAP = 0.05

/** Near a shared corner sides must meet, so there they only need to keep opening up. */
const OPENING = 0.22

/** How far from a shared corner to look for lines that cross, as a share of the piece size. */
const CORNER = 0.35

const crosses = (a: Vec, b: Vec, c: Vec, d: Vec) => {
  const side = (p: Vec, q: Vec, r: Vec) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

/** Whether two sides of a piece come too close. `corner` is the corner they share, if any. */
export function collide(one: readonly Vec[], two: readonly Vec[], corner: Vec | null, scale: number): boolean {
  const gap = GAP * scale
  const fromCorner = (points: readonly Vec[]) =>
    points.map((p) => (corner ? Math.hypot(p.x - corner.x, p.y - corner.y) : Infinity))
  const d1 = fromCorner(one)
  const d2 = fromCorner(two)
  // Most of a side is nowhere near the other, so skip stretches that lie wholly to one side of it.
  const box = boundsOf(two, gap)
  const right = box.x + box.width
  const bottom = box.y + box.height
  for (let i = 0; i < one.length; i++) {
    const p = one[i]
    const q = one[i + 1] ?? p
    if ((p.x < box.x && q.x < box.x) || (p.x > right && q.x > right)) continue
    if ((p.y < box.y && q.y < box.y) || (p.y > bottom && q.y > bottom)) continue
    for (let j = 0; j < two.length; j++) {
      const near = Math.min(d1[i], d2[j])
      const least = Math.min(gap, OPENING * near)
      const dx = one[i].x - two[j].x
      const dy = one[i].y - two[j].y
      if (dx * dx + dy * dy < least * least) return true
      if (near < CORNER * scale && i + 1 < one.length && j + 1 < two.length && crosses(one[i], one[i + 1], two[j], two[j + 1])) {
        return true
      }
    }
  }
  return false
}

/** Whether a side folds over itself, as when a knob leans too far across its own edge. */
export function folds(points: readonly Vec[]): boolean {
  for (let i = 0; i + 1 < points.length; i++) {
    const [p, q] = [points[i], points[i + 1]]
    for (let j = i + 2; j + 1 < points.length; j++) {
      const [r, s] = [points[j], points[j + 1]]
      if (Math.max(p.x, q.x) < Math.min(r.x, s.x) || Math.max(r.x, s.x) < Math.min(p.x, q.x)) continue
      if (crosses(p, q, r, s)) return true
    }
  }
  return false
}
