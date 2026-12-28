import type { Cubic, EdgeRequest, EdgeShape, ShapeValues, Vec } from '../../core/contracts'
import { SPREAD } from '../../core/spread'

const ARC_START = (35 * Math.PI) / 180
const ARC_PARTS = 3

/** The amounts Variation alone used to give, for puzzles saved before these had their own settings. */
const oldPosition = ({ size = 0, variation = 0 }: ShapeValues) => 0.07 * (1 - 0.75 * size) * variation
const oldCorner = ({ variation = 0 }: ShapeValues) => 0.035 * variation

/** Puzzles made since connectors are fitted one by one. Older ones keep the shared limit in `reach`. */
const isFitted = ({ fitted = 0 }: ShapeValues) => fitted > 0

/** Shortest stretch of plain edge beside a knob, as a share of the piece size. */
const FLANK = 0.08

/**
 * How far knobs and corners may move, as shares of the piece size.
 *
 * Fitted puzzles get what they ask for, and the layout calms the few edges that collide.
 * Before that, one limit covered every edge. Bigger knobs leave less spare room inside a piece, and the two movements share it.
 * When they ask for too much, both shrink together so knobs still can't meet. The numbers
 * come from measuring the gap between knobs with every random value at its worst.
 */
function reach(values: ShapeValues) {
  const { size = 0, position = oldPosition(values), corner = oldCorner(values) } = values
  if (isFitted(values)) return { position, corner, slant: 1.2 * corner }
  const spare = 0.405 - 0.37 * size * size
  const fit = Math.min(1, spare / (1.5 * position + 2 * corner))
  // Older puzzles keep exactly the amounts they were cut with.
  return {
    position: values.position === undefined ? position : position * fit,
    corner: values.corner === undefined ? corner : corner * fit,
    /** How steeply an edge may leave its corners. */
    slant: values.corner === undefined ? 0 : 1.6 * corner * fit,
  }
}

/**
 * The familiar jigsaw edge: a rounded knob on a pinched neck.
 *
 * Drawn along +x with the knob towards +y, then rotated into place. Knobs never
 * touch each other inside a piece; the unit tests check that at the extremes.
 */
export const knobEdge: EdgeShape = {
  id: 'knob',
  name: 'Classic knob',
  params: [
    { key: 'size', label: 'Connector size', low: 'None', high: 'Large', min: 0, max: 1, step: 0.01 },
    { key: 'neck', label: 'Neck', low: 'Wide', high: 'Tight', min: 0, max: 1, step: 0.01 },
    { key: 'oval', label: 'Connector shape', low: 'Round', high: 'Oval', min: 0, max: 1, step: 0.01 },
    { key: 'position', label: 'Connector position', low: 'Centred', high: 'Anywhere', min: 0, max: 0.3, step: 0.005, whenMissing: oldPosition },
    { key: 'corner', label: 'Corner angle', low: 'Square', high: 'Varied', min: 0, max: 0.2, step: 0.005, whenMissing: oldCorner },
    { key: 'sweep', label: 'Edge sweep', low: 'Flat', high: 'Swept', min: 0, max: 0.2, step: 0.005, whenMissing: () => 0 },
    { key: 'lean', label: 'Connector lean', low: 'Upright', high: 'Leaning', min: 0, max: 30, step: 1, whenMissing: () => 0 },
    { key: 'mix', label: 'Connector mix', low: 'Alike', high: 'Mixed', min: 0, max: 1, step: 0.01, whenMissing: () => 0 },
    { key: 'curve', label: 'Edge curve', low: 'Straight', high: 'Wavy', min: 0, max: 1, step: 0.01 },
    { key: 'variation', label: 'Variation', low: 'Uniform', high: 'Irregular', min: 0, max: 1, step: 0.01 },
    { key: 'fitted', label: 'Fitted connectors', low: 'Off', high: 'On', min: 0, max: 1, step: 1, hidden: true, whenMissing: () => 0 },
    { key: SPREAD, label: 'Variance within a puzzle', low: 'Alike', high: 'Varied', min: 0, max: 1, step: 0.01, hidden: true, whenMissing: () => 0 },
  ],
  presets: [
    {
      id: 'classic',
      name: 'Classic',
      values: { size: 0.65, neck: 0.5, oval: 0.4, position: 0.07, corner: 0.075, sweep: 0.075, lean: 9, mix: 0.4, curve: 0.15, variation: 0.5, fitted: 1 },
    },
    {
      id: 'square',
      name: 'Square',
      values: { size: 0, neck: 0, oval: 0, position: 0, corner: 0, sweep: 0, lean: 0, mix: 0, curve: 0, variation: 0, fitted: 1 },
    },
    {
      id: 'gentle',
      name: 'Gentle',
      values: { size: 0.45, neck: 0.1, oval: 0.2, position: 0.035, corner: 0.0375, sweep: 0.0375, lean: 4.5, mix: 0.2, curve: 0.075, variation: 0.25, fitted: 1 },
    },
    {
      id: 'bulbous',
      name: 'Bulbous',
      values: { size: 0.9, neck: 0.85, oval: 0.7, position: 0.056, corner: 0.06, sweep: 0.06, lean: 7.2, mix: 0.32, curve: 0.12, variation: 0.4, fitted: 1 },
    },
    {
      id: 'random',
      name: 'Random',
      values: { size: 0.82, neck: 0.35, oval: 0.65, position: 0.14, corner: 0.15, sweep: 0.15, lean: 18, mix: 0.8, curve: 0.3, variation: 1, fitted: 1 },
    },
  ],
  defaults: { size: 0.65, neck: 0.5, oval: 0.4, position: 0.07, corner: 0.075, sweep: 0.075, lean: 9, mix: 0.4, curve: 0.15, variation: 0.5, fitted: 1 },

  // One scale for how random the pieces look. The settings it moves can still be tuned one by one.
  variance: {
    label: 'Shape variance',
    low: 'Square',
    high: 'Random',
    none: { position: 0, corner: 0, sweep: 0, lean: 0, mix: 0, curve: 0, variation: 0 },
    full: { position: 0.14, corner: 0.15, sweep: 0.15, lean: 18, mix: 0.8, curve: 0.3, variation: 1 },
  },

  withoutConnector({ start, segments }) {
    if (segments.length < 3) return { start, segments }
    const first = segments[0]
    const last = segments[segments.length - 1]
    const across = segments[segments.length - 2][2]
    return { start, segments: [first, [first[2], across, across], last] }
  },

  cornerDrift: (values) => reach(values).corner,
  needsFitting: isFitted,

  createEdge({ from, to, scale, rng, values, calm = 0 }: EdgeRequest) {
    const fitted = isFitted(values)
    // Movement goes first, and then some of the knob's size.
    const freedom = Math.max(0, 1 - 1.4 * calm)
    const size = (values.size ?? 0) * (1 - 0.65 * calm)
    const { neck = 0, oval = 0, curve = 0, variation = 0 } = values
    // Always draw the same number of random values, so sliders tune a cut instead of replacing it.
    const [flip, offset, grow, squash, bowA, bowB] = Array.from({ length: 6 }, () => rng() * 2 - 1)

    const length = Math.hypot(to.x - from.x, to.y - from.y)
    const ux = (to.x - from.x) / length
    const uy = (to.y - from.y) / length
    const { position, slant: steepest } = reach(values)
    const slant = steepest * freedom
    const [slantA, slantB] = [rng(), rng()].map((n) => (n * 2 - 1) * slant)
    const [sweepBy, leanBy, mixSize, mixWidth] = Array.from({ length: 4 }, () => (rng() * 2 - 1) * freedom)
    // Even the weakest arc shows, or some edges of a swept piece would look ruler-straight.
    const arc = (values.sweep ?? 0) * scale * (0.4 * Math.sign(sweepBy) * freedom + 0.6 * sweepBy)
    const lean = (((values.lean ?? 0) * Math.PI) / 180) * leanBy
    const mix = values.mix ?? 0
    const side = flip < 0 ? -1 : 1
    const place = (x: number, flat: number): Vec => {
      // The whole edge bends into an arc, and everything on it moves along.
      const y = arc ? flat + (4 * arc * x * (length - x)) / (length * length) : flat
      return {
        x: from.x + ux * x - uy * y * side,
        y: from.y + uy * x + ux * y * side,
      }
    }

    const bow = 0.07 * curve * scale * freedom
    const r = 0.148 * size * scale * (1 + 0.08 * variation * grow) * (1 + 0.28 * mix * mixSize)
    if (r < 0.01 * scale) {
      return {
        start: from,
        segments: [
          [
            place(length * 0.33, bow * bowA + slantA * length * 0.33),
            place(length * 0.67, bow * bowB + slantB * length * 0.33),
            to,
          ],
        ],
      }
    }

    const stretch = Math.min(1, Math.max(0, oval + 0.25 * variation * squash * oval + 0.45 * mix * mixWidth))
    const a = r * (1 + 0.35 * stretch)
    const b = r * (1 - 0.2 * stretch)
    const free = length / 2 + position * scale * offset * freedom
    const margin = Math.min(length / 2, a + FLANK * scale)
    const c = fitted ? Math.min(length - margin, Math.max(margin, free)) : free
    const n = a * (0.8 - 0.55 * neck)
    const neckY = 0.3 * r
    const cy = neckY + 1.1 * b
    const before = (c - n) * 0.35
    const after = (length - c - n) * 0.35
    // A short flank can't bend as far as a long one without turning sharply at the corner.
    const bend = (flank: number) => bow * (fitted ? Math.min(1, flank / (0.4 * scale)) : 1)

    /** Like `place`, for the knob and its neck, which may lean to one side. */
    const cos = Math.cos(lean)
    const sin = Math.sin(lean)
    const placeKnob = (x: number, y: number): Vec =>
      lean ? place(c + (x - c) * cos + y * sin, y * cos - (x - c) * sin) : place(x, y)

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
      [place(before, bend(c - n) * bowA + slantA * before), placeKnob(c - n, neckY - 0.85 * r), placeKnob(c - n, neckY)],
      [
        placeKnob(c - n, neckY + 0.2 * b),
        placeKnob(entry.x - k * entryDir.x, entry.y - k * entryDir.y),
        placeKnob(entry.x, entry.y),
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
        placeKnob(p.x + handle * dp.x, p.y + handle * dp.y),
        placeKnob(q.x - handle * dq.x, q.y - handle * dq.y),
        placeKnob(q.x, q.y),
      ])
    }

    segments.push(
      [
        placeKnob(exit.x + k * exitDir.x, exit.y + k * exitDir.y),
        placeKnob(c + n, neckY + 0.2 * b),
        placeKnob(c + n, neckY),
      ],
      [placeKnob(c + n, neckY - 0.85 * r), place(length - after, bend(length - c - n) * bowB + slantB * after), to],
    )
    return { start: from, segments }
  },
}
