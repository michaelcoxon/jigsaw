import { at, cross, dot, sub, type V3 } from './vec3'

/** Cells along the longest side, in which triangles are looked up. */
const CELLS = 48

/** Directions spread evenly over a ball. */
const directions = Array.from({ length: 40 }, (_, i): V3 => {
  const y = 1 - (2 * i + 1) / 40
  const r = Math.sqrt(1 - y * y)
  return [r * Math.cos(i * 2.399963), y, r * Math.sin(i * 2.399963)]
})

/**
 * Tells how much of the view from any point a model leaves open, from 0 (closed in) to 1. It uses the model's real
 * triangles, so it can tell the inside of a thin hose from the space beside it.
 */
export function enclosureOf(surfaces: readonly { positions: ArrayLike<number> }[]) {
  const corners = surfaces.flatMap(({ positions }) => Array.from({ length: positions.length / 3 }, (_, i) => at(positions, i)))
  const low = [0, 1, 2].map((k) => corners.reduce((m, p) => Math.min(m, p[k]), Infinity))
  const high = [0, 1, 2].map((k) => corners.reduce((m, p) => Math.max(m, p[k]), -Infinity))
  const cell = Math.max(...high.map((h, k) => h - low[k])) / CELLS || 1
  const size = high.map((h, k) => Math.floor((h - low[k]) / cell) + 1)
  const cellOf = (v: number, k: number) => Math.floor((v - low[k]) / cell)
  const cells = new Map<number, number[]>()
  for (let t = 0; t < corners.length; t += 3) {
    const own = [corners[t], corners[t + 1], corners[t + 2]]
    const n = cross(sub(own[1], own[0]), sub(own[2], own[0]))
    const reach = (cell / 2) * (Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2])) * 1.001
    const [from, to] = [Math.min, Math.max].map((pick) => [0, 1, 2].map((k) => cellOf(pick(...own.map((p) => p[k])), k)))
    for (let z = from[2]; z <= to[2]; z++) {
      for (let y = from[1]; y <= to[1]; y++) {
        for (let x = from[0]; x <= to[0]; x++) {
          const middle: V3 = [low[0] + (x + 0.5) * cell, low[1] + (y + 0.5) * cell, low[2] + (z + 0.5) * cell]
          if (Math.abs(dot(sub(middle, own[0]), n)) > reach) continue
          const key = x + size[0] * (y + size[1] * z)
          const list = cells.get(key)
          if (list) list.push(t)
          else cells.set(key, [t])
        }
      }
    }
  }

  const hits = (t: number, from: V3, d: V3) => {
    const a = corners[t]
    const [e, f] = [sub(corners[t + 1], a), sub(corners[t + 2], a)]
    const h = cross(d, f)
    const det = dot(e, h)
    if (Math.abs(det) < 1e-14) return false
    const s = sub(from, a)
    const u = dot(s, h) / det
    if (u < 0 || u > 1) return false
    const q = cross(s, e)
    const v = dot(d, q) / det
    return v >= 0 && u + v <= 1 && dot(f, q) / det > 1e-6
  }
  const escapes = (from: V3, d: V3) => {
    const own = [0, 1, 2].map((k) => cellOf(from[k], k))
    const step = d.map(Math.sign)
    const next = [0, 1, 2].map((k) => (d[k] ? (low[k] + (own[k] + (step[k] > 0 ? 1 : 0)) * cell - from[k]) / d[k] : Infinity))
    for (;;) {
      if ([0, 1, 2].some((k) => (own[k] < 0 && step[k] <= 0) || (own[k] >= size[k] && step[k] >= 0))) return true
      if ([0, 1, 2].every((k) => own[k] >= 0 && own[k] < size[k])) {
        if (cells.get(own[0] + size[0] * (own[1] + size[1] * own[2]))?.some((t) => hits(t, from, d))) return false
      }
      const k = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2
      own[k] += step[k]
      next[k] += Math.abs(cell / d[k])
    }
  }
  return {
    /** Whether nothing is in the way from a point in one direction. */
    escapes,
    opennessAt: (p: V3) => directions.filter((d) => escapes(p, d)).length / directions.length,
  }
}
