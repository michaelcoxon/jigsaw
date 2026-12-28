import type { Curve, Rect, Vec } from './contracts'

export const line = (from: Vec, to: Vec): Curve => ({
  start: from,
  segments: [[from, to, to]],
})

export const endOf = (curve: Curve): Vec => curve.segments.at(-1)?.[2] ?? curve.start

export function reverse(curve: Curve): Curve {
  const points = [curve.start, ...curve.segments.map((s) => s[2])]
  return {
    start: endOf(curve),
    segments: curve.segments.map(([c1, c2], i) => [c2, c1, points[i]] as const).reverse(),
  }
}

/** Joins curves that already meet end to end. */
export const concat = (curves: readonly Curve[]): Curve => ({
  start: curves[0].start,
  segments: curves.flatMap((c) => c.segments),
})

export function sample(curve: Curve, steps = 12): Vec[] {
  const out = [curve.start]
  let p = curve.start
  for (const [a, b, q] of curve.segments) {
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const u = 1 - t
      const k0 = u * u * u
      const k1 = 3 * u * u * t
      const k2 = 3 * u * t * t
      const k3 = t * t * t
      out.push({
        x: k0 * p.x + k1 * a.x + k2 * b.x + k3 * q.x,
        y: k0 * p.y + k1 * a.y + k2 * b.y + k3 * q.y,
      })
    }
    p = q
  }
  return out
}

/** Area inside the points once closed. Positive when they run clockwise on screen. */
export const signedArea = (points: readonly Vec[]) =>
  points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length]
    return sum + p.x * q.y - q.x * p.y
  }, 0) / 2

export function boundsOf(points: readonly Vec[], pad = 0): Rect {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const { x, y } of points) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  return { x: x0 - pad, y: y0 - pad, width: x1 - x0 + 2 * pad, height: y1 - y0 + 2 * pad }
}

export function toSvgPath({ start, segments }: Curve): string {
  const f = (v: Vec) => `${v.x.toFixed(2)} ${v.y.toFixed(2)}`
  return `M${f(start)}${segments.map((s) => `C${s.map(f).join(' ')}`).join('')}`
}
