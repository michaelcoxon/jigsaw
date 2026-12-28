import type { Vec } from '../../core/contracts'
import { enclosureOf } from './enclosure'
import { toFrame, type Edge, type Layout, type SkinIndex } from './layout'
import type { Skin } from './skin'
import { along, at, cross, distance, dot, length, mix, scale, sub, unit, type V3 } from './vec3'

/** The plain inside goes no deeper than where this share of the view is open, or it would show on the outside of thin parts such as hoses. */
const SHOWN = 0.1

/** A corner of a cut triangle: where it is, and how much it takes from each original corner. */
interface Corner {
  p: V3
  share: V3
  /** Whether the side that starts here was made by a cut. */
  cut: boolean
}

type Shape = readonly Corner[]

const between = (a: Corner, b: Corner, t: number, cut: boolean): Corner => ({ p: mix(a.p, b.p, t), share: mix(a.share, b.share, t), cut })

/** Splits a convex shape by the sign of `side`, which must be linear. */
function split(shape: Shape, side: (p: V3) => number): [inside: Shape, outside: Shape] {
  const values = shape.map((c) => side(c.p))
  if (values.every((v) => v >= -1e-10)) return [shape, []]
  if (values.every((v) => v <= 1e-10)) return [[], shape]
  const inside: Corner[] = []
  const outside: Corner[] = []
  shape.forEach((c, i) => {
    const next = shape[(i + 1) % shape.length]
    const [v, w] = [values[i], values[(i + 1) % shape.length]]
    if (v >= 0) inside.push(c)
    else outside.push(c)
    if (v >= 0 === w >= 0) return
    const t = v / (v - w)
    // After the crossing, the side that is being left runs along the cut.
    if (v >= 0) {
      inside.push(between(c, next, t, true))
      outside.push(between(c, next, t, c.cut))
    } else {
      outside.push(between(c, next, t, true))
      inside.push(between(c, next, t, c.cut))
    }
  })
  return [inside, outside]
}

const usable = (shape: Shape) => shape.length > 2

/** Calls `emit` with every part of a triangle and the piece that it belongs to. */
function slice(corners: readonly [V3, V3, V3], layout: Layout, near: (p: V3, reach: number) => number[], emit: (piece: number, shape: Shape) => void) {
  const { pieces, edgesOf, depth } = layout
  const middle = scale([corners[0][0] + corners[1][0] + corners[2][0], corners[0][1] + corners[1][1] + corners[2][1], corners[0][2] + corners[1][2] + corners[2][2]], 1 / 3)
  const size = Math.max(...corners.map((c) => distance(c, middle)))
  const whole: Shape = corners.map((p, i) => ({ p, share: [Number(i === 0), Number(i === 1), Number(i === 2)], cut: false }))
  const candidates = near(middle, size)

  for (const own of candidates) {
    let shape = whole
    for (const other of candidates) {
      if (other === own || !usable(shape)) continue
      const [c, d] = [pieces[own].centre, pieces[other].centre]
      const direction = sub(c, d)
      const half = mix(c, d, 0.5)
      shape = split(shape, (p) => dot(sub(p, half), direction))[0]
    }
    if (!usable(shape)) continue

    // What is left of the shape, after giving away the parts under each neighbour's knobs.
    let rest: Shape[] = [shape]
    for (const edge of edgesOf[own]) {
      if (!edge.lobes.length || distance(middle, edge.frame.origin) > edge.reach + size) continue
      const taker = edge.a === own ? edge.b : edge.a
      for (const lobe of edge.lobes) {
        if (lobe.side !== (edge.a === own ? -1 : 1)) continue
        for (const hole of lobe.parts) {
          rest = rest.flatMap((part) => {
            const { taken, left } = carve(part, edge, hole, depth)
            if (usable(taken)) emit(taker, taken)
            return left
          })
        }
      }
    }
    for (const part of rest) emit(own, part)
  }
}

/** Cuts a hole with a convex outline, which runs along the frame's z axis, out of a convex shape. */
function carve(shape: Shape, { frame }: Edge, hole: readonly Vec[], depth: number): { taken: Shape; left: Shape[] } {
  const flat = shape.map((c) => toFrame(frame, c.p))
  const missed = [0, 1].some((k) => {
    const key = k ? 'y' : 'x'
    const own = flat.map((p) => p[k])
    const other = hole.map((p) => p[key])
    return Math.max(...own) < Math.min(...other) || Math.min(...own) > Math.max(...other)
  })
  if (missed || flat.every((p) => p[2] > depth) || flat.every((p) => p[2] < -depth)) return { taken: [], left: [shape] }
  const left: Shape[] = []
  let inside = shape
  const keep = (side: (p: V3) => number) => {
    if (!usable(inside)) return
    const [within, beyond] = split(inside, side)
    if (usable(beyond)) left.push(beyond)
    inside = within
  }
  keep((p) => depth - dot(sub(p, frame.origin), frame.z))
  keep((p) => depth + dot(sub(p, frame.origin), frame.z))
  for (let i = 0; i < hole.length; i++) {
    const [a, b] = [hole[i], hole[(i + 1) % hole.length]]
    keep((p) => {
      const d = sub(p, frame.origin)
      return (b.x - a.x) * (dot(d, frame.y) - a.y) - (b.y - a.y) * (dot(d, frame.x) - a.x)
    })
  }
  // Untouched, so it stays in one part.
  return usable(inside) ? { taken: inside, left } : { taken: [], left: [shape] }
}

/** Triangles of a model that share a look. Three numbers for every position and normal, two for every uv, four for every colour. */
export interface Surface {
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array | null
  colors: Float32Array | null
}

export interface Built {
  positions: number[]
  normals: number[]
  uvs: number[]
  colors: number[]
}

export interface PieceMesh {
  /** One for each of the model's surfaces, in the same order. */
  surfaces: Built[]
  /** The cut sides and the inside, which have no picture. */
  plain: Built
}

const empty = (): Built => ({ positions: [], normals: [], uvs: [], colors: [] })

/** Everything the slicer needs that stays the same for every cut of a model. */
export interface Model {
  surfaces: readonly Surface[]
  skin: Skin
  find: SkinIndex
}

/** How thick a piece is. */
export const thicknessOf = ({ pitch }: Layout, skin: Skin) => Math.min(0.2 * pitch, 5 * skin.grain)

/**
 * Cuts the model into pieces: the model's own surface, on a plain slab that follows the skin.
 * With `only`, the rest are skipped and left out.
 */
export function buildPieces({ surfaces, skin, find }: Model, layout: Layout, only?: ReadonlySet<number>): (PieceMesh | null)[] {
  const { pieces, pitch, pieceAt } = layout
  const thickness = thicknessOf(layout, skin)
  const meshes = pieces.map(({ id }) => (only && !only.has(id) ? null : { surfaces: surfaces.map(empty), plain: empty() }))

  const { escapes, opennessAt } = enclosureOf(surfaces)
  /** Finds how deep the plain inside goes below each vertex of a sheet. Zero where the sheet only spans a gap, so there is nothing to fill. */
  const bottomsOf = ({ positions, normals, dips }: Pick<Skin, 'positions' | 'normals' | 'dips'>) => {
    const known = new Map<number, number>()
    return (v: number) => {
      let depth = known.get(v)
      if (depth === undefined) {
        const most = bottomAt(dips[v])
        const n = at(normals, v)
        const share = [1, 0.8, 0.6, 0.45, 0.3, 0.15].find((s) => {
          const p = along(at(positions, v), n, -s * most)
          return !escapes(p, n) && opennessAt(p) <= SHOWN
        })
        depth = (share ?? 0) * most
        known.set(v, depth)
      }
      return depth
    }
  }
  const [bottomOf, roughBottomOf] = [bottomsOf(skin), bottomsOf(skin.rough)]
  /** Pieces are thicker where the model has a dent, or the plain inside would show at the bottom of it. */
  const bottomAt = (dip: number) => Math.max(thickness, Math.min(dip, 2.5 * thickness) + 0.45 * thickness)
  const near = nearbyPieces(layout)
  const nudge = 2e-4 * pitch
  /** Cuts sides into short steps, because only part of a side may lie between two pieces. */
  const step = 0.04 * pitch

  /** Adds a wall under the parts of a shape's sides where the piece really ends. */
  const wall = (piece: number, shape: Shape, isEnd: (a: Corner, b: Corner) => boolean, drop: (p: V3) => [top: V3, bottom: V3] | null) => {
    const mesh = meshes[piece]!
    const facing = cross(sub(shape[1].p, shape[0].p), sub(shape[2].p, shape[0].p))
    shape.forEach((a, i) => {
      const b = shape[(i + 1) % shape.length]
      const end = isEnd(a, b)
      if (!a.cut && !end) return
      const side = sub(b.p, a.p)
      const long = length(side)
      if (long < 1e-9) return
      const outward = unit(cross(side, facing))
      const parts = end ? 1 : Math.ceil(long / step)
      const ends = (k: number) => end || pieceAt(along(mix(a.p, b.p, (k + 0.5) / parts), outward, nudge)) !== piece
      for (let k = 0; k < parts; k++) {
        if (!ends(k)) continue
        const start = k
        while (k + 1 < parts && ends(k + 1)) k++
        const [from, to] = [drop(mix(a.p, b.p, start / parts)), drop(mix(a.p, b.p, (k + 1) / parts))]
        if (from && to) quad(mesh.plain, from[0], from[1], to[1], to[0], outward)
      }
    })
  }

  // The slab.
  const { rough } = skin
  const border = borderOf(rough.triangles)
  for (let t = 0; t < rough.triangles.length; t += 3) {
    const v = [rough.triangles[t], rough.triangles[t + 1], rough.triangles[t + 2]]
    const corners = v.map((i) => at(rough.positions, i)) as [V3, V3, V3]
    const normals = v.map((i) => at(rough.normals, i))
    const bottoms = v.map(roughBottomOf)
    if (only && ![...corners.map(pieceAt)].some((p) => layout.edgesOf[p].some((e) => only.has(e.a) || only.has(e.b)) || only.has(p))) continue
    slice(corners, layout, near, (piece, shape) => {
      const mesh = meshes[piece]
      if (!mesh) return
      const lower = shape.map(({ p, share }) => {
        const n = unit(blend(normals, share))
        const depth = share.reduce((s, w, k) => s + w * bottoms[k], 0)
        return { p, n, depth, bottom: along(p, n, -depth) }
      })
      if (v.some((i) => !roughBottomOf(i))) return
      for (let k = 2; k < shape.length; k++) {
        const [a, b, c] = [lower[0], lower[k - 1], lower[k]]
        triangle(mesh.plain, [a.bottom, c.bottom, b.bottom], [scale(a.n, -1), scale(c.n, -1), scale(b.n, -1)])
      }
      const onBorder = (a: Corner, b: Corner) =>
        !a.cut && [0, 1, 2].some((k) => a.share[k] === 0 && b.share[k] === 0 && border.has(`${v[(k + 1) % 3]} ${v[(k + 2) % 3]}`))
      const walls = (top: number, isEnd: (a: Corner, b: Corner) => boolean, part: Shape) => wall(piece, part, isEnd, (p) => {
        const own = lower.reduce((best, l) => (distance(l.p, p) < distance(best.p, p) ? l : best))
        // Between two corners the direction is close enough to either.
        const ends = lower.filter((l) => l !== own)
        const other = ends.reduce((best, l) => (alongside(own.p, l.p, p) < alongside(own.p, best.p, p) ? l : best), ends[0])
        const share = distance(own.p, p) / Math.max(1e-12, distance(own.p, other.p))
        const n = share < 1e-6 ? own.n : unit(mix(own.n, other.n, Math.min(1, share)))
        const depth = own.depth + (other.depth - own.depth) * Math.min(1, share)
        return [along(p, n, -top * Math.min(thickness, depth)), along(p, n, -depth)]
      })
      // Along the cuts, the model's own walls come down to meet these. At a rim there is nothing else.
      walls(0.5, () => false, shape)
      walls(0.1, onBorder, shape.map((c) => ({ ...c, cut: false })))
    })
  }

  // The model itself.
  surfaces.forEach((surface, index) => {
    for (let t = 0; t < surface.positions.length / 9; t++) {
      const corners = [0, 1, 2].map((k) => at(surface.positions, t * 3 + k)) as [V3, V3, V3]
      if (only && !corners.some((c) => only.has(pieceAt(c)) || layout.edgesOf[pieceAt(c)].some((e) => only.has(e.a) || only.has(e.b)))) continue
      const normals = [0, 1, 2].map((k) => at(surface.normals, t * 3 + k))
      slice(corners, layout, near, (piece, shape) => {
        const mesh = meshes[piece]
        if (!mesh) return
        const middle = shape.reduce<V3>((s, c) => along(s, c.p, 1 / shape.length), [0, 0, 0])
        // Whatever lies below the slab would only stick out of the plain inside, unless it can be seen from outside.
        const under = find(middle)
        const facing = cross(sub(shape[1].p, shape[0].p), sub(shape[2].p, shape[0].p))
        const seen = (v: number) => opennessAt(along(middle, unit(facing), 1e-3 * pitch)) > (dot(facing, at(skin.normals, v)) > 0 ? 0 : SHOWN)
        if (under !== null && depthBelow(skin, under, middle) > bottomAt(skin.dips[under]) && !seen(under)) return
        const out = mesh.surfaces[index]
        for (let k = 2; k < shape.length; k++) {
          for (const { p, share } of [shape[0], shape[k - 1], shape[k]]) {
            out.positions.push(...p)
            out.normals.push(...unit(blend(normals, share)))
            if (surface.uvs) for (let c = 0; c < 2; c++) out.uvs.push(share.reduce((s, w, j) => s + w * surface.uvs![(t * 3 + j) * 2 + c], 0))
            if (surface.colors) for (let c = 0; c < 4; c++) out.colors.push(share.reduce((s, w, j) => s + w * surface.colors![(t * 3 + j) * 4 + c], 0))
          }
        }
        wall(piece, shape, () => false, (p) => {
          const v = find(p)
          if (v === null) return null
          const n = at(skin.normals, v)
          const depth = depthBelow(skin, v, p)
          const bottom = 0.7 * bottomOf(v)
          return depth < bottom ? [p, along(p, n, depth - bottom)] : null
        })
      })
    }
  })
  return meshes
}

/** How far `p` is from the line between two points. */
const alongside = (a: V3, b: V3, p: V3) => distance(a, p) + distance(p, b) - distance(a, b)

const blend = (values: readonly V3[], share: V3): V3 => [0, 1, 2].map((k) => values.reduce((s, v, j) => s + v[k] * share[j], 0)) as unknown as V3

const depthBelow = (skin: Skin, vertex: number, p: V3) => dot(sub(at(skin.positions, vertex), p), at(skin.normals, vertex))

function triangle(out: Built, points: readonly V3[], normals: readonly V3[]) {
  for (const p of points) out.positions.push(...p)
  for (const n of normals) out.normals.push(...n)
}

/** A flat side that faces `outward`, whichever way round its corners are. */
function quad(out: Built, a: V3, b: V3, c: V3, d: V3, outward: V3) {
  const flip = dot(cross(sub(b, a), sub(c, a)), outward) < 0
  const [p, q] = flip ? [d, b] : [b, d]
  triangle(out, [a, p, c, a, c, q], Array<V3>(6).fill(outward))
}

/** The skin's own ends, such as the rim of a helmet, as directed sides. */
function borderOf(triangles: Uint32Array) {
  const sides = new Set<string>()
  for (let t = 0; t < triangles.length; t += 3) for (let k = 0; k < 3; k++) sides.add(`${triangles[t + k]} ${triangles[t + ((k + 1) % 3)]}`)
  for (const side of [...sides]) {
    const [a, b] = side.split(' ')
    if (sides.has(`${b} ${a}`)) {
      sides.delete(side)
      sides.delete(`${b} ${a}`)
    }
  }
  return sides
}

/** Finds the pieces that something of a given size could touch. */
function nearbyPieces({ pieces }: Layout) {
  return (p: V3, size: number) => {
    const away = pieces.map(({ centre }) => distance(centre, p))
    const least = Math.min(...away)
    return pieces.flatMap(({ id }) => (away[id] <= least + 2 * size + 1e-9 ? [id] : []))
  }
}
