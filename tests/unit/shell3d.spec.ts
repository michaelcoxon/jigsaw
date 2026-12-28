import { expect, test } from '@playwright/test'
import { knobEdge } from '../../src/styles/classic2d/knobEdge'
import { layOut, skinIndex, spreadCentres, type Layout } from '../../src/styles/shell3d/layout'
import { edgesLineUp, type ShellPose } from '../../src/styles/shell3d/modelGame'
import { wrap, type Skin } from '../../src/styles/shell3d/skin'
import { buildPieces, type Built, type Model } from '../../src/styles/shell3d/slice'
import { at, cross, dot, length, sub, type V3 } from '../../src/styles/shell3d/vec3'
import { ballCorners, hoseCorners, hoses } from '../helpers/ball'

function modelOf(corners: number[]): Model {
  const skin = wrap(corners)
  const positions = Float32Array.from(corners)
  return { surfaces: [{ positions, normals: positions, uvs: null, colors: null }], skin, find: skinIndex(skin) }
}
const layoutOf = ({ skin, find }: Model, targetPieces: number, seed = 5, values = knobEdge.defaults) =>
  layOut(skin, find, spreadCentres(skin, targetPieces, seed), { targetPieces, seed, shape: knobEdge, values })

const areaOf = (positions: ArrayLike<number>) => {
  let sum = 0
  for (let i = 0; i < positions.length / 3; i += 3) {
    sum += length(cross(sub(at(positions, i + 1), at(positions, i)), sub(at(positions, i + 2), at(positions, i)))) / 2
  }
  return sum
}
const middles = ({ positions }: Built) =>
  Array.from({ length: positions.length / 9 }, (_, t): V3 => {
    const [a, b, c] = [at(positions, t * 3), at(positions, t * 3 + 1), at(positions, t * 3 + 2)]
    return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]
  })

const ball = modelOf(ballCorners())
const cuts = new Map<number, Layout>()
const ballCut = (count: number) => cuts.get(count) ?? cuts.set(count, layoutOf(ball, count)).get(count)!

test('the skin lies on the model and faces outwards', () => {
  const { positions, normals, area, grain }: Skin = ball.skin
  expect(Math.abs(area / areaOf(ballCorners()) - 1)).toBeLessThan(0.06)
  for (let i = 0; i < positions.length / 3; i++) {
    const [x, y, z] = at(positions, i)
    expect(Math.abs(Math.hypot(x, y / 0.85, z / 0.9) - 1)).toBeLessThan(2 * grain)
    expect(dot(at(normals, i), [x, y, z])).toBeGreaterThan(0)
  }
})

test('a large opening stays open, and the inside is left alone', () => {
  const bowl = ballCorners(24, true)
  const { area, positions } = wrap(bowl)
  // Following the inside as well would give almost twice as much.
  expect(area / areaOf(bowl)).toBeGreaterThan(0.85)
  expect(area / areaOf(bowl)).toBeLessThan(1.25)
  const lowest = Math.min(...positions.filter((_, i) => i % 3 === 1))
  expect(lowest).toBeGreaterThan(-0.65)
})

test('makes exactly as many pieces as asked for, which all connect', () => {
  for (const count of [12, 50, 120]) {
    const { pieces } = ballCut(count)
    expect(pieces).toHaveLength(count)
    const reached = new Set([0])
    for (const id of reached) for (const n of pieces[id].neighbours) reached.add(n)
    expect(reached.size).toBe(count)
    for (const p of pieces) for (const n of p.neighbours) expect(pieces[n].neighbours).toContain(p.id)
  }
})

test('the same seed repeats a cut and another seed changes it', () => {
  const lines = (l: Layout) => l.edges.map((e) => e.line)
  expect(lines(layoutOf(ball, 20))).toEqual(lines(layoutOf(ball, 20)))
  expect(lines(layoutOf(ball, 20, 6))).not.toEqual(lines(layoutOf(ball, 20)))
})

test('pieces share out the whole surface, without gaps or overlaps', () => {
  const layout = ballCut(50)
  expect(layout.edges.filter((e) => e.lobes.length).length).toBeGreaterThan(100)
  const pieces = buildPieces(ball, layout)
  const total = pieces.reduce((sum, p) => sum + areaOf(p!.surfaces[0].positions), 0)
  expect(total / areaOf(ballCorners())).toBeCloseTo(1, 4)
  let strays = 0
  pieces.forEach((p, id) => {
    expect(p!.plain.positions.length).toBeGreaterThan(0)
    const { positions } = p!.surfaces[0]
    middles(p!.surfaces[0]).forEach((m, t) => {
      if (layout.pieceAt(m) !== id) strays += areaOf(positions.slice(t * 9, t * 9 + 9))
    })
  })
  // Slivers thinner than rounding errors may land on either side.
  expect(strays / total).toBeLessThan(0.0005)
})

test('the plain inside stays within thin parts, and never spans the gap between them', () => {
  const model = modelOf(hoseCorners())
  const pieces = buildPieces(model, layoutOf(model, 12))
  let inside = 0
  let outside = 0
  for (const { plain } of pieces.map((p) => p!)) {
    middles(plain).forEach(([x, , z], t) => {
      const area = areaOf(plain.positions.slice(t * 9, t * 9 + 9))
      if (Math.hypot(Math.abs(x) - hoses.apart / 2, z) < 1.1 * hoses.radius) inside += area
      else outside += area
    })
  }
  expect(inside).toBeGreaterThan(0) // The hoses' cut ends are still closed.
  expect(outside / (inside + outside)).toBeLessThan(0.02)
})

test('building a few pieces gives the same ones as building them all', () => {
  const layout = ballCut(12)
  const all = buildPieces(ball, layout)
  const some = buildPieces(ball, layout, new Set([3]))
  expect(some[3]).toEqual(all[3])
  expect(some.filter(Boolean)).toHaveLength(1)
})

test('a model in separate parts still makes one puzzle', () => {
  const far = ballCorners(12).map((v, i) => (i % 3 === 0 ? v + 3 : v))
  const { pieces } = layoutOf(modelOf([...ballCorners(12), ...far]), 16)
  const reached = new Set([0])
  for (const id of reached) for (const n of pieces[id].neighbours) reached.add(n)
  expect(reached.size).toBe(16)
})

test('on the table, pieces join only where their shared edge lines up from above', () => {
  const { pieces } = ballCut(50)
  const one = pieces[0]
  const two = pieces[one.neighbours[0]]
  const flat = (x: number, z = 0): ShellPose => ({ air: false, p: [x, 0, z], q: [0, 0, 0, 1] })
  expect(edgesLineUp.fits(flat(0), flat(0.01), 0.05, [one, two])).toBe(true)
  expect(edgesLineUp.fits(flat(0), flat(0.01, 0.4), 0.05, [one, two])).toBe(true) // Height doesn't show from above.
  expect(edgesLineUp.fits(flat(0), flat(0.2), 0.05, [one, two])).toBe(false)
  expect(edgesLineUp.fits(flat(0), { ...flat(0), air: true }, 0.05, [one, two])).toBe(false)
})
