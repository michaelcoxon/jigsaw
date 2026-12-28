import { add, along, at, cross, dot, length, mix, scale, sub, unit, type V3 } from './vec3'

/** A smooth sheet around the outside of a model. Pieces are laid out on it, then cut from the model. */
export interface Skin {
  positions: Float64Array
  normals: Float64Array
  triangles: Uint32Array
  /** The surface around each vertex. */
  areas: Float64Array
  area: number
  /** How far below each vertex the model's own surface starts, where it dips below the sheet. */
  dips: Float64Array
  /** The share of the view from a point that the model itself leaves open. */
  opennessAt: (p: V3) => number
  /** Smallest detail it can follow. */
  grain: number
  /** The same sheet with far fewer triangles, for shapes that nobody looks at closely. */
  rough: Pick<Skin, 'positions' | 'normals' | 'triangles' | 'dips'>
}

/** Cells along the longest side. More follows the model closer, but takes longer. */
const RESOLUTION = 56
/** Gaps up to about twice this many cells wide are bridged. */
const BRIDGE = 2.2
/** How far outside the surface the sheet is found, in cells, so that thin walls aren't lost. It is then moved back. */
const PUFF = 0.9
/** A point is outside when at least this share of the view from it is open. The inside of a helmet is not. */
const OPEN = 0.33
/** How far, in cells, the simpler sheet may lie from the real one. Further, and it cuts across the space between thin parts. */
const STRAY = 0.35
/** Loose scraps of the outside, and holes in it, smaller than this share of the whole are ignored. */
const SCRAP = 0.015

interface Grid {
  size: V3
  origin: V3
  cell: number
}

/** Exact squared distance, in cells, to the nearest cell that holds zero. The rest should hold Infinity. */
function spreadDistance(field: Float32Array, [nx, ny, nz]: V3) {
  const longest = Math.max(nx, ny, nz)
  const f = new Float64Array(longest)
  const v = new Int32Array(longest)
  const z = new Float64Array(longest + 1)
  const pass = (start: number, step: number, n: number) => {
    let k = -1
    for (let q = 0; q < n; q++) {
      f[q] = field[start + q * step]
      if (f[q] === Infinity) continue
      let s = -Infinity
      while (k >= 0) {
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]))
        if (s > z[k]) break
        k--
      }
      if (k < 0) s = -Infinity
      k++
      v[k] = q
      z[k] = s
      z[k + 1] = Infinity
    }
    if (k < 0) return
    for (let q = 0, i = 0; q < n; q++) {
      while (z[i + 1] < q) i++
      field[start + q * step] = (q - v[i]) * (q - v[i]) + f[v[i]]
    }
  }
  for (let y = 0; y < ny; y++) for (let k = 0; k < nz; k++) pass(nx * (y + ny * k), 1, nx)
  for (let x = 0; x < nx; x++) for (let k = 0; k < nz; k++) pass(x + nx * ny * k, nx, ny)
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) pass(x + nx * y, nx * ny, nz)
}

/**
 * How deep each cell is inside the model with its small gaps bridged, negative outside,
 * and the squared distance from each cell to the model's surface.
 */
function depthField(corners: ArrayLike<number>, { size, origin, cell }: Grid) {
  const [nx, ny, nz] = size
  const total = nx * ny * nz
  const field = new Float32Array(total).fill(Infinity)
  const mark = (p: V3) => {
    const x = Math.round((p[0] - origin[0]) / cell)
    const y = Math.round((p[1] - origin[1]) / cell)
    const z = Math.round((p[2] - origin[2]) / cell)
    field[x + nx * (y + ny * z)] = 0
  }
  for (let i = 0; i < corners.length / 3; i += 3) {
    const a = at(corners, i)
    const ab = sub(at(corners, i + 1), a)
    const ac = sub(at(corners, i + 2), a)
    const steps = Math.max(1, Math.ceil((Math.max(length(ab), length(ac), length(sub(ab, ac))) / cell) * 1.6))
    for (let u = 0; u <= steps; u++) {
      for (let w = 0; w <= steps - u; w++) mark(along(along(a, ab, u / steps), ac, w / steps))
    }
  }
  spreadDistance(field, size)

  // Everything that air can reach from outside without squeezing through a gap.
  const outside = new Float32Array(total).fill(Infinity)
  const reach = BRIDGE * BRIDGE
  const queue = new Int32Array(total)
  let end = 0
  const visit = (i: number) => {
    if (outside[i] === 0 || field[i] < reach) return
    outside[i] = 0
    queue[end++] = i
  }
  visit(0)
  for (let next = 0; next < end; next++) {
    const i = queue[next]
    const x = i % nx
    const y = Math.floor(i / nx) % ny
    if (x > 0) visit(i - 1)
    if (x < nx - 1) visit(i + 1)
    if (y > 0) visit(i - nx)
    if (y < ny - 1) visit(i + nx)
    if (i >= nx * ny) visit(i - nx * ny)
    if (i < total - nx * ny) visit(i + nx * ny)
  }
  spreadDistance(outside, size)
  const depth = outside.map((d) => Math.sqrt(d) - BRIDGE + PUFF)

  // Cells give a surface with steps. Blurring turns them into slopes.
  for (let round = 0; round < 2; round++) {
    const before = depth.slice()
    for (let z = 1; z < nz - 1; z++) {
      for (let y = 1; y < ny - 1; y++) {
        for (let x = 1; x < nx - 1; x++) {
          const i = x + nx * (y + ny * z)
          depth[i] =
            (2 * before[i] + before[i - 1] + before[i + 1] + before[i - nx] + before[i + nx] + before[i - nx * ny] + before[i + nx * ny]) / 8
        }
      }
    }
  }
  return { depth, toSurface: field }
}

interface Mesh {
  points: V3[]
  triangles: number[]
}

/** The surface where the depth is zero, by surface nets: one point in every cell that it passes through. */
function surfaceOf(depth: Float32Array, { size: [nx, ny, nz], origin, cell }: Grid): Mesh {
  const steps = [1, nx, nx * ny]
  const points: V3[] = []
  const triangles: number[] = []
  const pointIn = new Int32Array(depth.length).fill(-1)
  for (let z = 0; z < nz - 1; z++) {
    for (let y = 0; y < ny - 1; y++) {
      for (let x = 0; x < nx - 1; x++) {
        const base = x + nx * (y + ny * z)
        let sum: V3 = [0, 0, 0]
        let count = 0
        for (let axis = 0; axis < 3; axis++) {
          const [u, w] = [(axis + 1) % 3, (axis + 2) % 3]
          for (let corner = 0; corner < 4; corner++) {
            const p = [0, 0, 0]
            p[u] = corner & 1
            p[w] = corner >> 1
            const i = base + p[0] + nx * p[1] + nx * ny * p[2]
            const [a, b] = [depth[i], depth[i + steps[axis]]]
            if (a > 0 === b > 0) continue
            p[axis] = a / (a - b)
            sum = add(sum, p as unknown as V3)
            count++
          }
        }
        if (!count) continue
        pointIn[base] = points.length
        points.push(along(origin, add([x, y, z], scale(sum, 1 / count)), cell))
      }
    }
  }
  for (let z = 1; z < nz - 1; z++) {
    for (let y = 1; y < ny - 1; y++) {
      for (let x = 1; x < nx - 1; x++) {
        const i = x + nx * (y + ny * z)
        for (let axis = 0; axis < 3; axis++) {
          const inside = depth[i] > 0
          if (inside === depth[i + steps[axis]] > 0) continue
          const [u, w] = [steps[(axis + 1) % 3], steps[(axis + 2) % 3]]
          const [a, b, c, d] = [pointIn[i - u - w], pointIn[i - w], pointIn[i], pointIn[i - u]]
          if (inside) triangles.push(a, b, c, a, c, d)
          else triangles.push(a, c, b, a, d, c)
        }
      }
    }
  }
  return { points, triangles }
}

function neighboursOf({ points, triangles }: Mesh) {
  const near = points.map(() => new Set<number>())
  for (let t = 0; t < triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [triangles[t + k], triangles[t + ((k + 1) % 3)]]
      near[a].add(b)
      near[b].add(a)
    }
  }
  return near.map((s) => [...s])
}

const smooth = (values: Float64Array, near: readonly number[][], rounds: number) => {
  for (let round = 0; round < rounds; round++) {
    const before = values.slice()
    near.forEach((list, i) => {
      let sum = 0
      for (const n of list) sum += before[n]
      if (list.length) values[i] = (before[i] + sum / list.length) / 2
    })
  }
}

function smoothPoints(points: V3[], near: readonly number[][], rounds: number) {
  const axes = [0, 1, 2].map((k) => Float64Array.from(points, (p) => p[k]))
  for (const axis of axes) {
    // Out and back in, so that the whole doesn't shrink.
    for (let round = 0; round < rounds; round++) {
      const before = axis.slice()
      const push = round % 2 ? -0.53 : 0.5
      near.forEach((list, i) => {
        let sum = 0
        for (const n of list) sum += before[n]
        if (list.length) axis[i] = before[i] + push * (sum / list.length - before[i])
      })
    }
  }
  return points.map((_, i): V3 => [axes[0][i], axes[1][i], axes[2][i]])
}

function normalsOf({ points, triangles }: Mesh) {
  const normals = points.map((): V3 => [0, 0, 0])
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]]
    const n = cross(sub(points[b], points[a]), sub(points[c], points[a]))
    for (const i of [a, b, c]) normals[i] = add(normals[i], n)
  }
  return normals.map((n) => unit(n))
}

/** Directions spread evenly over a ball. */
const directions = Array.from({ length: 48 }, (_, i): V3 => {
  const y = 1 - (2 * i + 1) / 48
  const r = Math.sqrt(1 - y * y)
  return [r * Math.cos(i * 2.399963), y, r * Math.sin(i * 2.399963)]
})

/** The share of the view that is open, from each point. */
function opennessOf(points: readonly V3[], normals: readonly V3[], depth: Float32Array, { size: [nx, ny, nz], origin, cell }: Grid) {
  return Float64Array.from(points, (p, i) => {
    const n = normals[i]
    const from = along(scale(sub(p, origin), 1 / cell), n, 2.2)
    let open = 0
    let all = 0
    for (const d of directions) {
      const weight = dot(d, n)
      if (weight <= 0.05) continue
      all += weight
      let [x, y, z] = from
      for (;;) {
        const [i, j, k] = [Math.round(x), Math.round(y), Math.round(z)]
        if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) {
          open += weight
          break
        }
        if (depth[i + nx * (j + ny * k)] > 0) break
        x += d[0]
        y += d[1]
        z += d[2]
      }
    }
    return open / all - OPEN
  })
}

/** The share of the view from any point that the model's own surface, without its gaps bridged, leaves open. */
function opennessIn(toSurface: Float32Array, { size: [nx, ny, nz], origin, cell }: Grid) {
  return (p: V3) => {
    const from = scale(sub(p, origin), 1 / cell)
    let open = 0
    for (const d of directions) {
      let [x, y, z] = from
      for (;;) {
        const [i, j, k] = [Math.round(x), Math.round(y), Math.round(z)]
        if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) {
          open++
          break
        }
        const near = toSurface[i + nx * (j + ny * k)]
        if (near === 0) break
        // Nothing is closer than this, so most of the way can be skipped.
        const step = Math.max(0.8, Math.sqrt(near) - 1)
        x += d[0] * step
        y += d[1] * step
        z += d[2] * step
      }
    }
    return open / directions.length
  }
}

/** Turns small patches of `values` with one sign into the other. */
function dropScraps(values: Float64Array, near: readonly number[][], positive: boolean) {
  const seen = new Uint8Array(values.length)
  const patches: number[][] = []
  for (let i = 0; i < values.length; i++) {
    if (seen[i] || values[i] > 0 !== positive) continue
    seen[i] = 1
    const patch = [i]
    for (const v of patch) {
      for (const n of near[v]) {
        if (seen[n] || values[n] > 0 !== positive) continue
        seen[n] = 1
        patch.push(n)
      }
    }
    patches.push(patch)
  }
  patches.sort((a, b) => b.length - a.length)
  // The largest outside patch always stays, or there would be nothing to cut.
  for (const patch of patches.slice(positive ? 1 : 0)) {
    if (patch.length < SCRAP * values.length) for (const v of patch) values[v] = positive ? -1e-3 : 1e-3
  }
}

/** Keeps the part of a mesh where `values` are above zero, with a clean edge. */
function trim({ points, triangles }: Mesh, values: Float64Array): Mesh {
  const kept: V3[] = []
  const out: number[] = []
  const made = new Map<string, number>()
  const vertex = (key: string, make: () => V3) => {
    let id = made.get(key)
    if (id === undefined) {
      made.set(key, (id = kept.length))
      kept.push(make())
    }
    return id
  }
  for (let t = 0; t < triangles.length; t += 3) {
    const shape: number[] = []
    for (let k = 0; k < 3; k++) {
      const [a, b] = [triangles[t + k], triangles[t + ((k + 1) % 3)]]
      if (values[a] > 0) shape.push(vertex(`${a}`, () => points[a]))
      if (values[a] > 0 === values[b] > 0) continue
      const [i, j] = a < b ? [a, b] : [b, a]
      // Away from the ends, so that no triangle becomes too thin to have a direction.
      const cutAt = Math.min(0.95, Math.max(0.05, values[i] / (values[i] - values[j])))
      shape.push(vertex(`${i} ${j}`, () => mix(points[i], points[j], cutAt)))
    }
    for (let k = 2; k < shape.length; k++) out.push(shape[0], shape[k - 1], shape[k])
  }
  return { points: kept, triangles: out }
}

/** Looks straight down from each vertex for the model's surface. */
function dipsOf({ positions, normals }: Pick<Skin, 'positions' | 'normals'>, toSurface: Float32Array, { size: [nx, ny, nz], origin, cell }: Grid) {
  return Float64Array.from({ length: positions.length / 3 }, (_, v) => {
    const from = scale(sub(at(positions, v), origin), 1 / cell)
    for (let down = 0; down < 12; down += 0.5) {
      const [x, y, z] = along(from, at(normals, v), -down).map(Math.round)
      if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) break
      if (toSurface[x + nx * (y + ny * z)] <= 1) return down * cell
    }
    return 0
  })
}

/** Merges points that are close together, where that neither folds the sheet nor moves it by more than `stray`. */
function simplify({ points, triangles }: Mesh, normals: readonly V3[], limit: number, stray: number): Omit<Skin['rough'], 'dips'> {
  const places = [...points]
  const facing = [...normals]
  /** The points that each one stands for. */
  const members = points.map((_, v) => [v])
  const faces: (number[] | null)[] = []
  const facesOf: Set<number>[] = points.map(() => new Set())
  for (let t = 0; t < triangles.length; t += 3) {
    const face = triangles.slice(t, t + 3)
    for (const v of face) facesOf[v].add(faces.length)
    faces.push(face)
  }
  const around = (v: number) => new Set([...facesOf[v]].flatMap((f) => faces[f]!).filter((n) => n !== v))
  const sharedFaces = (a: number, b: number) => [...facesOf[a]].filter((f) => facesOf[b].has(f))
  const ends = new Uint8Array(points.length)
  points.forEach((_, v) => {
    for (const n of around(v)) if (sharedFaces(v, n).length === 1) ends[v] = 1
  })
  const merge = (a: number, b: number) => {
    const gone = sharedFaces(a, b)
    // Both on an end, but across the sheet from each other.
    if (ends[a] && ends[b] && gone.length !== 1) return false
    const common = [...around(a)].filter((n) => around(b).has(n))
    if (common.length !== gone.length) return false
    const to = ends[a] === ends[b] ? mix(places[a], places[b], 0.5) : places[ends[a] ? a : b]
    const all = [...members[a], ...members[b]]
    if (all.some((v) => Math.abs(dot(sub(to, points[v]), normals[v])) > stray)) return false
    const moved = [...facesOf[a], ...facesOf[b]].filter((f) => !gone.includes(f))
    for (const f of moved) {
      const [before, after] = [faces[f]!.map((v) => places[v]), faces[f]!.map((v) => (v === a || v === b ? to : places[v]))]
      const [m, n] = [before, after].map(([p, q, r]) => cross(sub(q, p), sub(r, p)))
      if (dot(unit(m), unit(n)) < 0.6) return false
    }
    places[a] = to
    members[a] = all
    facing[a] = unit(add(facing[a], facing[b]), facing[a])
    ends[a] ||= ends[b]
    for (const f of gone) {
      for (const v of faces[f]!) facesOf[v].delete(f)
      faces[f] = null
    }
    for (const f of facesOf[b]) {
      faces[f] = faces[f]!.map((v) => (v === b ? a : v))
      facesOf[a].add(f)
    }
    facesOf[b].clear()
    return true
  }
  // Shortest first, in steps, so that the result stays even.
  for (const share of [0.5, 0.75, 1]) {
    for (let a = 0; a < points.length; a++) {
      for (const b of facesOf[a].size ? around(a) : []) {
        if (facesOf[b].size && length(sub(places[a], places[b])) < limit * share) merge(a, b)
      }
    }
  }
  return {
    positions: Float64Array.from(places.flat()),
    normals: Float64Array.from(facing.flat()),
    triangles: Uint32Array.from(faces.flatMap((f) => f ?? [])),
  }
}

/**
 * Wraps a sheet around the outside of a model. Small gaps are bridged and large openings, such as the
 * neck of a helmet, stay open. It needs only the triangles' corners, so models may be badly made.
 */
export function wrap(corners: ArrayLike<number>): Skin {
  let low: V3 = [Infinity, Infinity, Infinity]
  let high: V3 = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < corners.length / 3; i++) {
    const p = at(corners, i)
    low = [Math.min(low[0], p[0]), Math.min(low[1], p[1]), Math.min(low[2], p[2])]
    high = [Math.max(high[0], p[0]), Math.max(high[1], p[1]), Math.max(high[2], p[2])]
  }
  const extent = sub(high, low)
  const cell = Math.max(...extent) / RESOLUTION
  const margin = Math.ceil(BRIDGE) + 3
  const grid: Grid = {
    cell,
    origin: along(low, [1, 1, 1], -margin * cell),
    size: extent.map((e) => Math.ceil(e / cell) + 2 * margin + 1) as unknown as V3,
  }
  const { depth, toSurface } = depthField(corners, grid)
  const whole = surfaceOf(depth, grid)
  if (!whole.points.length) throw new Error('The model has no surface to cut')
  const near = neighboursOf(whole)
  whole.points = smoothPoints(whole.points, near, 8)
  let normals = normalsOf(whole)
  const open = opennessOf(whole.points, normals, depth, grid)
  smooth(open, near, 8)
  dropScraps(open, near, false)
  dropScraps(open, near, true)
  whole.points = whole.points.map((p, i) => along(p, normals[i], -PUFF * cell))

  const outer = trim(whole, open)
  const links = neighboursOf(outer)
  normals = normalsOf(outer)
  const axes = [0, 1, 2].map((k) => Float64Array.from(normals, (n) => n[k]))
  for (const axis of axes) smooth(axis, links, 6)
  normals = normals.map((n, i) => unit([axes[0][i], axes[1][i], axes[2][i]], n))

  const areas = new Float64Array(outer.points.length)
  let area = 0
  for (let t = 0; t < outer.triangles.length; t += 3) {
    const [a, b, c] = outer.triangles.slice(t, t + 3)
    const own = length(cross(sub(outer.points[b], outer.points[a]), sub(outer.points[c], outer.points[a]))) / 2
    for (const i of [a, b, c]) areas[i] += own / 3
    area += own
  }
  const sheet = {
    positions: Float64Array.from(outer.points.flat()),
    normals: Float64Array.from(normals.flat()),
    triangles: Uint32Array.from(outer.triangles),
  }
  const rough = simplify(outer, normals, 3 * cell, STRAY * cell)
  return {
    ...sheet,
    dips: dipsOf(sheet, toSurface, grid),
    areas,
    area,
    opennessAt: opennessIn(toSurface, grid),
    grain: cell,
    rough: { ...rough, dips: dipsOf(rough, toSurface, grid) },
  }
}
