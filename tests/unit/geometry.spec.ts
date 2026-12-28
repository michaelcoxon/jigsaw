import { expect, test } from '@playwright/test'
import type { ShapeValues, Vec } from '../../src/core/contracts'
import { sample, signedArea } from '../../src/core/curve'
import { varied } from '../../src/core/spread'
import { chooseGrid, gridLayout } from '../../src/styles/classic2d/gridLayout'
import { knobEdge } from '../../src/styles/classic2d/knobEdge'

const cutWith = (values: ShapeValues, seed = 1, targetPieces = 25, imageWidth = 1200, imageHeight = 1000) =>
  gridLayout.cut({ imageWidth, imageHeight, targetPieces, seed, shape: knobEdge, values })

const crosses = (a: Vec, b: Vec, c: Vec, d: Vec) => {
  const side = (p: Vec, q: Vec, r: Vec) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

test('chooses a near-square grid close to the requested count', () => {
  for (const [w, h] of [[3000, 2000], [1000, 1000], [900, 1600], [4000, 1500]]) {
    for (const target of [12, 50, 100, 204, 500]) {
      const { cols, rows } = chooseGrid({ imageWidth: w, imageHeight: h, targetPieces: target })
      const cellAspect = w / cols / (h / rows)
      expect(Math.abs(cols * rows - target) / target).toBeLessThan(0.2)
      expect(cellAspect).toBeGreaterThan(0.7)
      expect(cellAspect).toBeLessThan(1.43)
    }
  }
})

test('the same seed repeats a cut and another seed changes it', () => {
  expect(cutWith(knobEdge.defaults, 7)).toEqual(cutWith(knobEdge.defaults, 7))
  expect(cutWith(knobEdge.defaults, 7)).not.toEqual(cutWith(knobEdge.defaults, 8))
})

test('pieces cover the picture exactly', () => {
  const cut = cutWith(knobEdge.presets.at(-1)!.values)
  const total = cut.pieces.reduce((sum, p) => sum + signedArea(sample(p.outline, 24)), 0)
  expect(total).toBeCloseTo(cut.width * cut.height, 3)
})

test('with everything at zero, pieces are plain rectangles', () => {
  const cut = cutWith(knobEdge.presets.find((p) => p.id === 'square')!.values)
  for (const p of cut.pieces) {
    expect(p.bounds.width - 2).toBeCloseTo(cut.width / chooseGrid({ imageWidth: 1200, imageHeight: 1000, targetPieces: 25 }).cols, 3)
  }
})

/** Whether an outline crosses itself anywhere. */
function crossesItself(pts: Vec[]) {
  const at = (i: number) => pts[i % pts.length]
  const apart = (a: number, b: number, c: number, d: number) => Math.max(a, b) < Math.min(c, d) || Math.max(c, d) < Math.min(a, b)
  for (let i = 0; i < pts.length; i++) {
    const [p, q] = [at(i), at(i + 1)]
    for (let j = i + 2; j < pts.length; j++) {
      if (i === 0 && j === pts.length - 1) continue
      const [r, s] = [at(j), at(j + 1)]
      if (apart(p.x, q.x, r.x, s.x) || apart(p.y, q.y, r.y, s.y)) continue
      if (crosses(p, q, r, s)) return true
    }
  }
  return false
}

const pictures = [[1, 1200, 1000, 100], [2, 1000, 1000, 100], [3, 900, 1600, 100], [4, 2000, 1000, 5], [5, 1000, 1000, 100], [6, 1300, 1000, 100]]

/** Every mix of lowest and highest values, for fitted puzzles and for those from before fitting. */
const extremes = [0, 1].flatMap((fitted) => {
  const params = knobEdge.params.filter((p) => !p.hidden && (fitted || !['sweep', 'lean', 'mix'].includes(p.key)))
  return Array.from({ length: 2 ** params.length }, (_, mask) => ({
    values: { ...Object.fromEntries(params.map((p, i) => [p.key, (mask >> i) & 1 ? p.max : p.min])), fitted },
    // There are many more fitted mixes, so each takes a turn with two of the pictures.
    pictures: fitted ? [pictures[mask % 6], pictures[(mask + 1 + (mask >> 3)) % 6]] : pictures,
  }))
})

// In parts, so they can run side by side.
const PARTS = 24
for (let part = 0; part < PARTS; part++) {
  test(`outlines never cross themselves, even at the extremes (${part + 1} of ${PARTS})`, () => {
    for (let i = part; i < extremes.length; i += PARTS) {
      const { values, pictures } = extremes[i]
      for (const [turn, [seed, w, h, n]] of pictures.entries()) {
        const spread = values.fitted ? turn : 0
        for (const piece of cutWith({ ...values, spread }, seed, n, w, h).pieces) {
          if (crossesItself(sample(piece.outline, 8).slice(0, -1))) {
            throw new Error(`Piece ${piece.id} crosses itself: ${JSON.stringify({ values, spread, seed, w, h })}`)
          }
        }
      }
    }
  })
}

test('the variance scale runs from square pieces to the Random preset', () => {
  const { none, full } = knobEdge.variance!
  const square = cutWith({ ...knobEdge.defaults, ...none })
  const { cols, rows } = chooseGrid({ imageWidth: 1200, imageHeight: 1000, targetPieces: 25 })
  square.pieces.forEach(({ outline }, id) => {
    expect(outline.start.x).toBeCloseTo(((id % cols) * square.width) / cols, 6)
    expect(outline.start.y).toBeCloseTo((Math.floor(id / cols) * square.height) / rows, 6)
  })
  expect(knobEdge.presets.find((p) => p.id === 'random')!.values).toMatchObject(full)
})

test('position and corner settings move connectors and corners, and leave the picture border square', () => {
  const calm = { ...knobEdge.defaults, position: 0, corner: 0 }
  const corners = (values: ShapeValues) => cutWith(values, 3, 100).pieces.map((p) => p.outline.start)
  expect(corners({ ...calm, position: 0.1 })).toEqual(corners(calm))
  const moved = corners({ ...calm, corner: 0.1 })
  expect(moved).not.toEqual(corners(calm))
  expect(moved[0]).toEqual({ x: 0, y: 0 })
  expect(cutWith({ ...calm, position: 0.1 }, 3).pieces[0].outline).not.toEqual(cutWith(calm, 3).pieces[0].outline)
})

test('the sliders move connectors and corners a long way', () => {
  const { position, corner } = Object.fromEntries(knobEdge.params.map((p) => [p.key, p.max]))
  const cut = cutWith({ ...knobEdge.defaults, position, corner }, 1, 400)
  // The far end of each top edge's knob, as a share of the way along.
  const along = cut.pieces.slice(40).map(({ outline: { start, segments } }) => {
    const end = segments[6][2]
    const tip = segments[3][2]
    return (tip.x - start.x) / (end.x - start.x)
  })
  expect(Math.min(...along)).toBeLessThan(0.3)
  expect(Math.max(...along)).toBeGreaterThan(0.7)
})

test('a piece can be held by its holes', () => {
  // Square bodies, so without its connectors each piece is exactly one cell.
  const cut = cutWith({ ...knobEdge.defaults, ...knobEdge.variance!.none })
  const cell = (cut.width * cut.height) / cut.pieces.length
  for (const p of cut.pieces) expect(Math.abs(signedArea(sample(p.grip)) / cell - 1)).toBeLessThan(0.06)
  for (const p of cutWith(knobEdge.presets.at(-1)!.values).pieces) expect(p.grip.segments.length).toBeGreaterThan(4)
})

test('every setting varies from edge to edge, by no more than the spread', () => {
  const visible = knobEdge.params.filter((p) => !p.hidden)
  const middle = Object.fromEntries(visible.map((p) => [p.key, (p.min + p.max) / 2]))
  const edges = Array.from({ length: 400 }, (_, i) => varied({ ...middle, fitted: 1, spread: 0.2 }, knobEdge.params, 7, i))
  for (const { key } of visible) {
    const shares = edges.map((e) => e[key] / middle[key] - 1)
    expect(Math.min(...shares), key).toBeGreaterThanOrEqual(-0.2 - 1e-9)
    expect(Math.min(...shares), key).toBeLessThan(-0.18)
    expect(Math.max(...shares), key).toBeLessThanOrEqual(0.2 + 1e-9)
    expect(Math.max(...shares), key).toBeGreaterThan(0.18)
    expect(Math.abs(shares.reduce((a, b) => a + b) / shares.length), key).toBeLessThan(0.03)
  }
  // Settings move independently: neck and size don't rise and fall together.
  const pull = (key: string, e: ShapeValues) => (e[key] / middle[key] - 1) / 0.2
  expect(Math.abs(edges.reduce((sum, e) => sum + pull('neck', e) * pull('size', e), 0) / edges.length)).toBeLessThan(0.06)
  expect(edges.every((e) => e.fitted === 1 && e.spread === 0.2)).toBe(true)
})

test('the spread leaves settings at zero alone, and keeps the rest in range', () => {
  const square = knobEdge.presets.find((p) => p.id === 'square')!.values
  expect(cutWith({ ...square, spread: 1 })).toEqual(cutWith(square))
  const highest = Object.fromEntries(knobEdge.params.map((p) => [p.key, p.max]))
  for (let i = 0; i < 100; i++) {
    const own = varied(highest, knobEdge.params, 3, i)
    for (const { key, max } of knobEdge.params) expect(own[key]).toBeLessThanOrEqual(max)
  }
})
