import { expect, test } from '@playwright/test'
import type { ShapeValues, Vec } from '../../src/core/contracts'
import { sample } from '../../src/core/curve'
import { chooseGrid, gridLayout } from '../../src/styles/classic2d/gridLayout'
import { knobEdge } from '../../src/styles/classic2d/knobEdge'

const cutWith = (values: ShapeValues, seed = 1, targetPieces = 25, imageWidth = 1200, imageHeight = 1000) =>
  gridLayout.cut({ imageWidth, imageHeight, targetPieces, seed, shape: knobEdge, values })

const area = (pts: Vec[]) =>
  pts.reduce((sum, p, i) => {
    const q = pts[(i + 1) % pts.length]
    return sum + p.x * q.y - q.x * p.y
  }, 0) / 2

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
  const total = cut.pieces.reduce((sum, p) => sum + area(sample(p.outline, 24)), 0)
  expect(total).toBeCloseTo(cut.width * cut.height, 3)
})

test('with everything at zero, pieces are plain rectangles', () => {
  const cut = cutWith(knobEdge.presets.find((p) => p.id === 'square')!.values)
  for (const p of cut.pieces) {
    expect(p.bounds.width - 2).toBeCloseTo(cut.width / chooseGrid({ imageWidth: 1200, imageHeight: 1000, targetPieces: 25 }).cols, 3)
  }
})

test('outlines never cross themselves, even at the extremes', () => {
  const keys = knobEdge.params.map((p) => p.key)
  for (let mask = 0; mask < 2 ** keys.length; mask++) {
    const values = Object.fromEntries(keys.map((k, i) => [k, (mask >> i) & 1]))
    for (const [seed, w, h, n] of [[1, 1200, 1000, 100], [2, 1000, 1000, 100], [3, 900, 1600, 100], [4, 2000, 1000, 5], [5, 1000, 1000, 100], [6, 1300, 1000, 100]]) {
      for (const piece of cutWith(values, seed, n, w, h).pieces) {
        const pts = sample(piece.outline, 8).slice(0, -1)
        for (let i = 0; i < pts.length; i++) {
          for (let j = i + 2; j < pts.length; j++) {
            if (i === 0 && j === pts.length - 1) continue
            if (crosses(pts[i], pts[i + 1], pts[j], pts[(j + 1) % pts.length])) {
              throw new Error(`Piece ${piece.id} crosses itself: ${JSON.stringify({ values, seed, w, h })}`)
            }
          }
        }
      }
    }
  }
})
