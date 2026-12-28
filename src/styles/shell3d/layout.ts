import type { CutSettings, Curve, PieceLinks, Vec } from '../../core/contracts'
import { sample } from '../../core/curve'
import { deriveRng } from '../../core/rng'
import { varied } from '../../core/spread'
import type { Skin } from './skin'
import { across, add, along, at, cross, distance, dot, mix, scale, sub, unit, type V3 } from './vec3'

/** A flat patch of space in which one edge is drawn: x along the edge, y from one piece to the other, z outwards. */
export interface Frame {
  origin: V3
  x: V3
  y: V3
  z: V3
}


/** One side of the straight edge that the drawn edge gives to the other piece, such as a knob. */
export interface Lobe {
  /** Which piece it is taken from: -1 for `a`, 1 for `b`. */
  side: -1 | 1
  /** The same area as convex shapes, clockwise or not. */
  parts: readonly (readonly Vec[])[]
  outline: readonly Vec[]
}

/** Where two pieces meet. Without its lobes it would be a flat cut, halfway between their centres. */
export interface Edge {
  a: number
  b: number
  frame: Frame
  /** Along the drawn edge, on the skin. */
  line: V3[]
  lobes: readonly Lobe[]
  /** Everything within this distance of the frame's origin may be affected. */
  reach: number
}

export interface ShellPiece extends PieceLinks {
  /** On the skin, in the middle of the piece. */
  centre: V3
  normal: V3
  /** Points on the edges it shares, by neighbour. */
  shared: ReadonlyMap<number, readonly V3[]>
}

export interface Layout {
  pieces: readonly ShellPiece[]
  edges: readonly Edge[]
  /** The edges of each piece. */
  edgesOf: readonly (readonly Edge[])[]
  /** Average distance between pieces. */
  pitch: number
  /** How far knobs cut into the model, below and above the skin. */
  depth: number
  /** Which piece a point in space belongs to. */
  pieceAt(p: V3): number
  /** The share of pieces that hold separate scraps of the outside. */
  scattered: number
}

const EVEN_ROUNDS = 14
/** Contacts shorter than this share of the pitch are too short to count as neighbours. */
const TOUCH = 0.2
/** Edges shorter than this share of the pitch get no knob. */
const PLAIN = 0.26
const CALM_STEPS = 5

const nearest = (centres: readonly V3[], p: V3) => {
  let best = 0
  let least = Infinity
  for (let i = 0; i < centres.length; i++) {
    const c = centres[i]
    const [x, y, z] = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]
    const d = x * x + y * y + z * z
    if (d < least) {
      least = d
      best = i
    }
  }
  return best
}

/** Spreads the pieces' centres evenly over the skin. Every centre is one of the skin's own points. */
export function spreadCentres(skin: Skin, count: number, seed: number): number[] {
  const total = skin.areas.length
  const points = Array.from({ length: total }, (_, i) => at(skin.positions, i))
  const rng = deriveRng(seed, 0)
  const far = new Float64Array(total).fill(Infinity)
  const chosen: number[] = [Math.floor(rng() * total)]
  while (chosen.length < Math.min(count, total)) {
    const last = points[chosen[chosen.length - 1]]
    let next = 0
    let most = -1
    for (let i = 0; i < total; i++) {
      const [x, y, z] = sub(points[i], last)
      far[i] = Math.min(far[i], x * x + y * y + z * z)
      if (far[i] > most) {
        most = far[i]
        next = i
      }
    }
    chosen.push(next)
  }
  for (let round = 0; round < EVEN_ROUNDS; round++) {
    const centres = chosen.map((i) => points[i])
    const sums = centres.map(() => [0, 0, 0, 0])
    const owner = points.map((p, i) => {
      const own = nearest(centres, p)
      const s = sums[own]
      for (let k = 0; k < 3; k++) s[k] += p[k] * skin.areas[i]
      s[3] += skin.areas[i]
      return own
    })
    const least = centres.map(() => Infinity)
    const middles = sums.map(([x, y, z, w]): V3 => [x / w, y / w, z / w])
    points.forEach((p, i) => {
      const d = distance(p, middles[owner[i]])
      if (d < least[owner[i]]) {
        least[owner[i]] = d
        chosen[owner[i]] = i
      }
    })
  }
  return chosen
}

const cross2 = (a: Vec, b: Vec, c: Vec) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

function insideTriangle(p: Vec, [a, b, c]: readonly [Vec, Vec, Vec]) {
  const [u, v, w] = [cross2(a, b, p), cross2(b, c, p), cross2(c, a, p)]
  return (u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)
}

/** For shapes that turn left at every corner, as `joinConvex` returns them. */
const insideConvex = (p: Vec, shape: readonly Vec[]) => {
  for (let i = 0; i < shape.length; i++) if (cross2(shape[i], shape[(i + 1) % shape.length], p) < 0) return false
  return true
}

/** Joins triangles into larger convex shapes, because every extra shape cuts the model into more scraps. */
function joinConvex(triangles: readonly (readonly Vec[])[]) {
  const shapes = triangles.map((t) => [...t])
  const convex = (s: readonly Vec[]) => s.every((p, i) => cross2(p, s[(i + 1) % s.length], s[(i + 2) % s.length]) >= -1e-12)
  const join = (s: readonly Vec[], t: readonly Vec[]) => {
    for (let i = 0; i < s.length; i++) {
      const j = t.indexOf(s[(i + 1) % s.length])
      if (j < 0 || t[(j + 1) % t.length] !== s[i]) continue
      const around = <T,>(list: readonly T[], from: number) => [...list.slice(from), ...list.slice(0, from)]
      // From the end of the shared side round to its start, then on round the other shape.
      const joined = [...around(s, (i + 1) % s.length), ...around(t, (j + 1) % t.length).slice(1, -1)]
      return convex(joined) ? joined : null
    }
    return null
  }
  for (let i = 0; i < shapes.length; i++) {
    for (let j = 0; j < shapes.length; j++) {
      const joined = i !== j && join(shapes[i], shapes[j])
      if (!joined) continue
      shapes[i] = joined
      shapes.splice(j, 1)
      if (j < i) i--
      j = -1
    }
  }
  return shapes
}

/** Cuts a simple outline into triangles, one corner at a time. */
function triangulate(outline: readonly Vec[]) {
  const area = outline.reduce((sum, p, i) => {
    const q = outline[(i + 1) % outline.length]
    return sum + p.x * q.y - q.x * p.y
  }, 0)
  const left = area < 0 ? [...outline].reverse() : [...outline]
  const out: [Vec, Vec, Vec][] = []
  while (left.length > 3) {
    const n = left.length
    let ear = -1
    let best = -Infinity
    for (let i = 0; i < n; i++) {
      const tri = [left[(i + n - 1) % n], left[i], left[(i + 1) % n]] as const
      const size = cross2(...tri)
      if (size <= 0 || left.some((p) => !tri.includes(p) && insideTriangle(p, tri))) continue
      // The roundest corner first, which avoids slivers.
      const longest = Math.max(...tri.map((p, k) => Math.hypot(p.x - tri[(k + 1) % 3].x, p.y - tri[(k + 1) % 3].y)))
      if (size / (longest * longest) > best) {
        best = size / (longest * longest)
        ear = i
      }
    }
    if (ear < 0) break
    out.push([left[(ear + n - 1) % n], left[ear], left[(ear + 1) % n]])
    left.splice(ear, 1)
  }
  if (left.length === 3 && cross2(left[0], left[1], left[2]) > 0) out.push([left[0], left[1], left[2]])
  return out
}

/** Splits the area between a drawn edge and the straight one wherever they cross. */
function lobesOf(points: readonly Vec[]): Lobe[] {
  const lobes: Lobe[] = []
  let run: Vec[] = []
  let side = 0
  const finish = () => {
    const height = Math.max(0, ...run.map((p) => Math.abs(p.y)))
    if (side && run.length > 2 && height > 1e-9) {
      // The knob's own side of the line belongs to the piece it pushes into.
      lobes.push({ side: side as -1 | 1, outline: run, parts: joinConvex(triangulate(run)) })
    }
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    const s = Math.abs(p.y) < 1e-12 ? 0 : Math.sign(p.y)
    if (s && side && s !== side) {
      const q = points[i - 1]
      const t = q.y / (q.y - p.y)
      const crossing = { x: q.x + (p.x - q.x) * t, y: 0 }
      run.push(crossing)
      finish()
      run = [crossing]
      side = 0
    }
    run.push(p)
    if (s) side = s
  }
  finish()
  return lobes
}

interface Contact {
  a: number
  b: number
  /** Along the skin. */
  path: V3[]
  normal: V3
}

/** Follows the lines on the skin that are equally far from two centres. */
function contactsOf(skin: Skin, centres: readonly V3[], pitch: number): Contact[] {
  const total = skin.areas.length
  const owner = new Int32Array(total)
  for (let i = 0; i < total; i++) owner[i] = nearest(centres, at(skin.positions, i))
  const nodes = new Map<string, number>()
  const places: { p: V3; n: V3 }[] = []
  const node = (key: string, make: () => { p: V3; n: V3 }) => {
    let id = nodes.get(key)
    if (id === undefined) {
      nodes.set(key, (id = places.length))
      places.push(make())
    }
    return id
  }
  const crossing = (i: number, j: number) => {
    const [u, v] = i < j ? [i, j] : [j, i]
    return node(`${u} ${v}`, () => {
      const [p, q] = [at(skin.positions, u), at(skin.positions, v)]
      const gap = (r: V3) => distance(r, centres[owner[u]]) ** 2 - distance(r, centres[owner[v]]) ** 2
      const [f, g] = [gap(p), gap(q)]
      const t = Math.min(1, Math.max(0, f === g ? 0.5 : f / (f - g)))
      return { p: mix(p, q, t), n: mix(at(skin.normals, u), at(skin.normals, v), t) }
    })
  }
  /** Lines between nodes, by pair of pieces. */
  const lines = new Map<string, [number, number][]>()
  const join = (i: number, j: number, from: number, to: number) => {
    if (from === to) return
    const key = i < j ? `${i} ${j}` : `${j} ${i}`
    if (!lines.has(key)) lines.set(key, [])
    lines.get(key)!.push([from, to])
  }
  for (let t = 0; t < skin.triangles.length; t += 3) {
    const v = [skin.triangles[t], skin.triangles[t + 1], skin.triangles[t + 2]]
    const [i, j, k] = v.map((x) => owner[x])
    if (i === j && j === k) continue
    if (i !== j && j !== k && i !== k) {
      const sides = [crossing(v[0], v[1]), crossing(v[1], v[2]), crossing(v[2], v[0])]
      const middle = node(`t${t}`, () => ({
        p: scale(sides.reduce<V3>((s, n) => add(s, places[n].p), [0, 0, 0]), 1 / 3),
        n: scale(sides.reduce<V3>((s, n) => add(s, places[n].n), [0, 0, 0]), 1 / 3),
      }))
      join(i, j, sides[0], middle)
      join(j, k, sides[1], middle)
      join(k, i, sides[2], middle)
    } else {
      const odd = i === j ? 2 : j === k ? 0 : 1
      const [p, q] = [v[(odd + 1) % 3], v[(odd + 2) % 3]]
      join(owner[v[odd]], owner[p], crossing(v[odd], p), crossing(v[odd], q))
    }
  }

  const contacts: Contact[] = []
  for (const [key, segments] of [...lines].sort(([p], [q]) => (p < q ? -1 : 1))) {
    const [a, b] = key.split(' ').map(Number)
    const next = new Map<number, number[]>()
    for (const [p, q] of segments) {
      next.set(p, [...(next.get(p) ?? []), q])
      next.set(q, [...(next.get(q) ?? []), p])
    }
    const used = new Set<number>()
    // Ends first, so that what is left are rings.
    for (const start of [...next.keys()].sort((p, q) => next.get(p)!.length - next.get(q)!.length)) {
      if (used.has(start)) continue
      const path = [start]
      used.add(start)
      for (let here = start; ; ) {
        const on = next.get(here)!.find((n) => !used.has(n))
        if (on === undefined) break
        used.add(on)
        path.push(on)
        here = on
      }
      const ring = path.length > 2 && next.get(start)!.length === 2 && next.get(path[path.length - 1])!.includes(start)
      if (ring) path.push(start)
      contacts.push(...split(a, b, path.map((n) => places[n]), pitch))
    }
  }
  return contacts
}

const pathLength = (path: readonly V3[]) => path.slice(1).reduce((sum, p, i) => sum + distance(p, path[i]), 0)

/** Edges are drawn on flat patches, so one that bends round a corner of the model is drawn as several. */
function split(a: number, b: number, places: readonly { p: V3; n: V3 }[], pitch: number): Contact[] {
  const out: Contact[] = []
  let from = 0
  const finish = (to: number) => {
    const part = places.slice(from, to + 1)
    from = to
    if (part.length < 2) return
    out.push({ a, b, path: part.map((q) => q.p), normal: part.reduce<V3>((s, q) => add(s, q.n), [0, 0, 0]) })
  }
  let run = 0
  for (let i = 1; i < places.length; i++) {
    run += distance(places[i].p, places[i - 1].p)
    const turned = dot(unit(places[i].n), unit(places[from].n)) < 0.2
    if ((turned && run > 0.3 * pitch) || run > 1.25 * pitch) {
      finish(i)
      run = 0
    }
  }
  finish(places.length - 1)
  return out
}

export const toFrame = ({ origin, x, y, z }: Frame, p: V3): V3 => {
  const d = sub(p, origin)
  return [dot(d, x), dot(d, y), dot(d, z)]
}
const fromFrame = ({ origin, x, y, z }: Frame, [u, v, w]: V3): V3 => along(along(along(origin, x, u), y, v), z, w)

/** Finds the nearest point of the skin quickly. Null when even that is far away. */
export function skinIndex(skin: Skin) {
  // Most questions are about points on the skin, so look close by first.
  const close = gridIndex(skin, 2.5 * skin.grain)
  const wide = gridIndex(skin, 10 * skin.grain)
  return (p: V3) => close(p) ?? wide(p)
}

function gridIndex(skin: Skin, reach: number) {
  const cells = new Map<number, number[]>()
  const key = (x: number, y: number, z: number) => x + 1024 * (y + 1024 * z)
  const cellOf = (v: number) => Math.floor(v / reach)
  for (let i = 0; i < skin.areas.length; i++) {
    const p = at(skin.positions, i)
    const k = key(cellOf(p[0]), cellOf(p[1]), cellOf(p[2]))
    if (!cells.has(k)) cells.set(k, [])
    cells.get(k)!.push(i)
  }
  /** The closest vertex, or null when there is none within reach. */
  return (p: V3): number | null => {
    const [cx, cy, cz] = [cellOf(p[0]), cellOf(p[1]), cellOf(p[2])]
    let best: number | null = null
    let least = reach * reach
    for (let x = cx - 1; x <= cx + 1; x++) {
      for (let y = cy - 1; y <= cy + 1; y++) {
        for (let z = cz - 1; z <= cz + 1; z++) {
          const cell = cells.get(key(x, y, z))
          if (!cell) continue
          for (const i of cell) {
            const [u, v, w] = [skin.positions[i * 3] - p[0], skin.positions[i * 3 + 1] - p[1], skin.positions[i * 3 + 2] - p[2]]
            const d = u * u + v * v + w * w
            if (d < least) {
              least = d
              best = i
            }
          }
        }
      }
    }
    return best
  }
}

export type SkinIndex = ReturnType<typeof skinIndex>

export const pitchOf = (skin: Skin, count: number) => 1.07 * Math.sqrt(skin.area / count)

/** An edge that can be redrawn more calmly from the same random numbers. */
interface Draft {
  contact: Contact
  frame: Frame
  points: Vec[]
  line: V3[]
  calm: number
  draw(): void
}

/** Decides where the pieces are and how their edges run, without cutting anything yet. */
export function layOut(skin: Skin, find: SkinIndex, chosen: readonly number[], { seed, shape, values }: CutSettings): Layout {
  const count = chosen.length
  const pitch = pitchOf(skin, count)
  const own = (index: number) => varied(values, shape.params, seed, index)

  // Corners drift by moving the centres around them.
  const centres = chosen.map((vertex, i): V3 => {
    const drift = shape.cornerDrift(own(i)) * pitch * 1.6
    const rng = deriveRng(seed, 1 + i)
    const move: V3 = [rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1]
    const wanted = along(at(skin.positions, vertex), across(move, at(skin.normals, vertex)), drift)
    const on = find(wanted)
    return at(skin.positions, on ?? vertex)
  })
  // Two centres in the same place would leave a piece with nothing.
  centres.forEach((c, i) => {
    if (centres.some((d, j) => j < i && distance(c, d) < 0.2 * pitch)) centres[i] = at(skin.positions, chosen[i])
  })

  const depth = 0.55 * pitch
  /** The point of the skin above or below a point in a frame. */
  const settleOn = (frame: Frame, { x, y }: Vec, guess: number): V3 => {
    let p = fromFrame(frame, [x, y, guess])
    for (let i = 0; i < 3; i++) {
      const v = find(p)
      if (v === null) break
      const n = at(skin.normals, v)
      const slope = dot(n, frame.z)
      if (slope < 0.25) break
      p = along(p, frame.z, dot(sub(at(skin.positions, v), p), n) / slope)
    }
    return p
  }

  const drafts = contactsOf(skin, centres, pitch).map((contact, index): Draft => {
    const { a, b, path } = contact
    const y = unit(sub(centres[b], centres[a]))
    const z = unit(across(contact.normal, y), unit(across([0.3, 1, 0.2], y)))
    const x = cross(y, z)
    const frame: Frame = { origin: path[Math.floor(path.length / 2)], x, y, z }
    const [from, to] = [toFrame(frame, path[0]), toFrame(frame, path[path.length - 1])]
    const span = Math.abs(to[0] - from[0])
    const heights = path.map((p) => toFrame(frame, p))
    const heightAt = (u: number) => heights.reduce((best, h) => (Math.abs(h[0] - u) < Math.abs(best[0] - u) ? h : best))[2]
    const draft: Draft = {
      contact,
      frame,
      points: [],
      line: path,
      calm: 0,
      draw() {
        // A short edge gets a smaller knob, and a very short or folded one none.
        const plain = span < PLAIN * pitch || pathLength(path) > 1.8 * span || draft.calm >= CALM_STEPS
        if (plain) {
          draft.points = []
          draft.line = path
          return
        }
        const curve: Curve = shape.createEdge({
          from: { x: from[0], y: 0 },
          to: { x: to[0], y: 0 },
          scale: Math.min(1.55 * span, 0.95 * pitch),
          rng: deriveRng(seed, 10_000 + index),
          values: own(10_000 + index),
          calm: draft.calm / CALM_STEPS,
        })
        draft.points = sample(curve, 4)
        draft.line = draft.points.map((p) => settleOn(frame, p, heightAt(p.x)))
      },
    }
    draft.draw()
    return draft
  })
  calmDown(drafts, centres, pitch)

  const edges = drafts.map(({ contact: { a, b }, frame, points, line }): Edge => {
    const width = Math.max(0, ...points.map((p) => Math.hypot(p.x, p.y)))
    return { a, b, frame, line, lobes: lobesOf(points), reach: Math.hypot(width, depth) }
  })
  const edgesOf = centres.map((_, i) => edges.filter((e) => e.a === i || e.b === i))

  const pieceAt = (p: V3) => {
    const base = nearest(centres, p)
    for (const e of edgesOf[base]) {
      if (!e.lobes.length || distance(p, e.frame.origin) > e.reach) continue
      const [x, y, z] = toFrame(e.frame, p)
      if (Math.abs(z) > depth) continue
      const side = base === e.a ? -1 : 1
      const flat = { x, y }
      if (e.lobes.some((l) => l.side === side && l.parts.some((s) => insideConvex(flat, s)))) return base === e.a ? e.b : e.a
    }
    return base
  }

  const shared = centres.map(() => new Map<number, V3[]>())
  for (const { contact } of drafts) {
    if (pathLength(contact.path) < TOUCH * pitch) continue
    const [a, b] = [contact.a, contact.b]
    if (shared[a].has(b)) continue
    const points = [contact.path[0], contact.path[Math.floor(contact.path.length / 2)], contact.path[contact.path.length - 1]]
    shared[a].set(b, points)
    shared[b].set(a, points)
  }
  linkIslands(centres, shared)

  return {
    pieces: centres.map((centre, id) => ({
      id,
      centre,
      normal: normalAt(skin, find, centre),
      neighbours: [...shared[id].keys()].sort((p, q) => p - q),
      shared: shared[id],
    })),
    edges,
    edgesOf,
    pitch,
    depth,
    pieceAt,
    scattered: scatteredShare(skin, centres),
  }
}

const normalAt = (skin: Skin, find: SkinIndex, p: V3): V3 => {
  const v = find(p)
  return v === null ? [0, 0, 1] : at(skin.normals, v)
}

/** Some models are several separate things. Their nearest pieces then count as neighbours, or the puzzle couldn't be finished. */
function linkIslands(centres: readonly V3[], shared: Map<number, V3[]>[]) {
  for (;;) {
    const reached = new Set([0])
    for (const i of reached) for (const n of shared[i].keys()) reached.add(n)
    if (reached.size === centres.length) return
    let best = { i: 0, j: 0, d: Infinity }
    for (const i of reached) {
      centres.forEach((c, j) => {
        if (reached.has(j)) return
        const d = distance(c, centres[i])
        if (d < best.d) best = { i, j, d }
      })
    }
    const between = [centres[best.i], mix(centres[best.i], centres[best.j], 0.5), centres[best.j]]
    shared[best.i].set(best.j, between)
    shared[best.j].set(best.i, between)
  }
}

/** How many pieces own more than one patch of the skin, which means that the model has thin or separate parts. */
function scatteredShare(skin: Skin, centres: readonly V3[]) {
  const owner = Int32Array.from(skin.areas, (_, i) => nearest(centres, at(skin.positions, i)))
  const parent = Int32Array.from(owner, (_, i) => i)
  const root = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  for (let t = 0; t < skin.triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [skin.triangles[t + k], skin.triangles[t + ((k + 1) % 3)]]
      if (owner[a] === owner[b]) parent[root(a)] = root(b)
    }
  }
  const patches = new Map<number, number>()
  for (let i = 0; i < owner.length; i++) patches.set(root(i), (patches.get(root(i)) ?? 0) + skin.areas[i])
  const large = centres.map(() => 0)
  // Slivers are lost among the pieces' edges.
  for (const [i, area] of patches) if (area > (0.06 * skin.area) / centres.length) large[owner[i]]++
  return large.filter((n) => n > 1).length / centres.length
}

/** Redraws edges more calmly where a piece has two of them in each other's way, or where a knob leaves its two pieces. */
function calmDown(drafts: readonly Draft[], centres: readonly V3[], pitch: number) {
  const of = centres.map((_, i) => drafts.filter((d) => d.contact.a === i || d.contact.b === i))
  const gap = 0.075 * pitch
  const strays = ({ contact: { a, b }, line, points }: Draft) =>
    points.length > 0 &&
    line.slice(1, -1).some((p) => {
      const own = Math.min(distance(p, centres[a]), distance(p, centres[b]))
      return distance(p, centres[nearest(centres, p)]) < own - 0.02 * pitch
    })
  const collide = (d: Draft, e: Draft) => {
    const ends = (x: Draft) => [x.contact.path[0], x.contact.path[x.contact.path.length - 1]]
    const corners = ends(d).filter((p) => ends(e).some((q) => distance(p, q) < 0.05 * pitch))
    return d.line.some((p) => {
      const near = Math.min(Infinity, ...corners.map((c) => distance(p, c)))
      const least = Math.min(gap, 0.3 * near)
      return e.line.some((q) => distance(p, q) < least)
    })
  }
  for (let round = 0; round < CALM_STEPS; round++) {
    const calmer = new Set<Draft>()
    for (const d of drafts) if (strays(d)) calmer.add(d)
    for (const list of of) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          if (!list[i].points.length && !list[j].points.length) continue
          if (!collide(list[i], list[j])) continue
          calmer.add(list[i])
          calmer.add(list[j])
        }
      }
    }
    if (!calmer.size) return
    for (const d of calmer) {
      d.calm++
      d.draw()
    }
  }
}

