import type { Cubic, EdgeRequest, EdgeShape, Vec } from '../../core/contracts'

const ARC_START = (35 * Math.PI) / 180
const ARC_PARTS = 3

/**
 * The familiar jigsaw edge: a rounded knob on a pinched neck.
 *
 * Drawn along +x with the knob towards +y, then rotated into place. The size
 * limits keep knobs from ever touching each other inside a piece; the unit
 * tests check that at the extremes.
 */
export const knobEdge: EdgeShape = {
  id: 'knob',
  name: 'Classic knob',
  params: [
    { key: 'size', label: 'Connector size', low: 'None', high: 'Large', min: 0, max: 1, step: 0.01 },
    { key: 'neck', label: 'Neck', low: 'Wide', high: 'Tight', min: 0, max: 1, step: 0.01 },
    { key: 'oval', label: 'Connector shape', low: 'Round', high: 'Oval', min: 0, max: 1, step: 0.01 },
    { key: 'curve', label: 'Edge curve', low: 'Straight', high: 'Wavy', min: 0, max: 1, step: 0.01 },
    { key: 'variation', label: 'Variation', low: 'Uniform', high: 'Irregular', min: 0, max: 1, step: 0.01 },
  ],
  presets: [
    { id: 'classic', name: 'Classic', values: { size: 0.62, neck: 0.5, oval: 0.25, curve: 0.35, variation: 0.35 } },
    { id: 'square', name: 'Square', values: { size: 0, neck: 0, oval: 0, curve: 0, variation: 0 } },
    { id: 'gentle', name: 'Gentle', values: { size: 0.38, neck: 0.1, oval: 0.1, curve: 0.2, variation: 0.2 } },
    { id: 'bulbous', name: 'Bulbous', values: { size: 1, neck: 0.85, oval: 0.7, curve: 0.4, variation: 0.3 } },
    { id: 'handcut', name: 'Hand-cut', values: { size: 0.78, neck: 0.65, oval: 0.45, curve: 0.9, variation: 1 } },
  ],
  defaults: { size: 0.62, neck: 0.5, oval: 0.25, curve: 0.35, variation: 0.35 },

  cornerDrift: (values) => 0.035 * (values.variation ?? 0),

  createEdge({ from, to, scale, rng, values }: EdgeRequest) {
    const { size = 0, neck = 0, oval = 0, curve = 0, variation = 0 } = values
    // Always draw the same number of random values, so sliders tune a cut instead of replacing it.
    const [flip, offset, grow, squash, bowA, bowB] = Array.from({ length: 6 }, () => rng() * 2 - 1)

    const length = Math.hypot(to.x - from.x, to.y - from.y)
    const ux = (to.x - from.x) / length
    const uy = (to.y - from.y) / length
    const side = flip < 0 ? -1 : 1
    const place = (x: number, y: number): Vec => ({
      x: from.x + ux * x - uy * y * side,
      y: from.y + uy * x + ux * y * side,
    })

    const bow = 0.07 * curve * scale
    const r = 0.148 * size * scale * (1 + 0.08 * variation * grow)
    if (r < 0.01 * scale) {
      return {
        start: from,
        segments: [[place(length * 0.33, bow * bowA), place(length * 0.67, bow * bowB), to]],
      }
    }

    // Big connectors get less room to wander, or two of them could meet inside a piece.
    const c = length / 2 + 0.07 * (1 - 0.75 * size) * variation * scale * offset
    const stretch = Math.min(1, Math.max(0, oval + 0.25 * variation * squash * oval))
    const a = r * (1 + 0.35 * stretch)
    const b = r * (1 - 0.2 * stretch)
    const n = a * (0.8 - 0.55 * neck)
    const neckY = 0.3 * r
    const cy = neckY + 1.1 * b

    /** Point and direction of travel on the knob, where t = 0 is its leftmost point. */
    const on = (t: number) => ({ x: c - a * Math.cos(t), y: cy + b * Math.sin(t) })
    const along = (t: number) => ({ x: a * Math.sin(t), y: b * Math.cos(t) })

    const t0 = -ARC_START
    const t1 = Math.PI + ARC_START
    const entry = on(t0)
    const entryDir = along(t0)
    const exit = on(t1)
    const exitDir = along(t1)
    const k = 0.35

    const segments: Cubic[] = [
      [place((c - n) * 0.35, bow * bowA), place(c - n, neckY - 0.85 * r), place(c - n, neckY)],
      [
        place(c - n, neckY + 0.2 * b),
        place(entry.x - k * entryDir.x, entry.y - k * entryDir.y),
        place(entry.x, entry.y),
      ],
    ]

    const step = (t1 - t0) / ARC_PARTS
    const handle = (4 / 3) * Math.tan(step / 4)
    for (let i = 0; i < ARC_PARTS; i++) {
      const s = t0 + i * step
      const e = s + step
      const p = on(s)
      const q = on(e)
      const dp = along(s)
      const dq = along(e)
      segments.push([
        place(p.x + handle * dp.x, p.y + handle * dp.y),
        place(q.x - handle * dq.x, q.y - handle * dq.y),
        place(q.x, q.y),
      ])
    }

    segments.push(
      [
        place(exit.x + k * exitDir.x, exit.y + k * exitDir.y),
        place(c + n, neckY + 0.2 * b),
        place(c + n, neckY),
      ],
      [place(c + n, neckY - 0.85 * r), place(length - (length - c - n) * 0.35, bow * bowB), to],
    )
    return { start: from, segments }
  },
}
