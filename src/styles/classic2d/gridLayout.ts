import type { Curve, CutPlan, Vec } from '../../core/contracts'
import { boundsOf, concat, line, reverse, sample } from '../../core/curve'
import { deriveRng } from '../../core/rng'
import { varied } from '../../core/spread'
import { collide, folds } from './collisions'
import type { CutRequest, FlatCut, FlatPiece, PlanRequest } from './flat'

/** An edge between two corners, which can be redrawn more calmly from the same random numbers. */
interface Edge {
  draw(calm: number): Curve
  calm: number
  curve: Curve
  points: Vec[]
  fixed: boolean
}

const CALM_STEPS = 10

/** Fewer points than for drawing: enough to notice a collision, and quick for 500 pieces. */
const pointsOf = (curve: Curve) => sample(curve, 6)

/**
 * Calms edges until no piece has two sides in each other's way. Pieces are always
 * visited in the same order, so a seed still gives the same cut everywhere.
 */
function settle(pieces: readonly (readonly Edge[])[], corners: readonly (readonly Vec[])[], scale: number) {
  const calmDown = (e: Edge) => {
    // Calming in steps can pass through a shape that folds over itself, so go on until it doesn't.
    do {
      e.calm++
      e.curve = e.draw(e.calm / CALM_STEPS)
    } while (e.calm < CALM_STEPS && folds(sample(e.curve, 8)))
    e.points = pointsOf(e.curve)
  }
  const touching = new Map<Edge, number[]>()
  pieces.forEach((sides, id) => sides.forEach((e) => touching.set(e, [...(touching.get(e) ?? []), id])))
  for (const e of touching.keys()) if (!e.fixed && folds(sample(e.curve, 8))) calmDown(e)
  const waiting = pieces.map((_, id) => id)
  const queued = new Set(waiting)
  for (let next = 0; next < waiting.length; next++) {
    const id = waiting[next]
    queued.delete(id)
    const sides = pieces[id]
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        // Side i runs from corner i to corner i + 1, clockwise.
        const shared = j === i + 1 ? corners[id][j] : i === 0 && j === 3 ? corners[id][0] : null
        if (!collide(sides[i].points, sides[j].points, shared, scale)) continue
        for (const e of [sides[i], sides[j]]) {
          if (e.fixed || e.calm >= CALM_STEPS) continue
          calmDown(e)
          for (const other of touching.get(e)!) {
            if (queued.has(other)) continue
            queued.add(other)
            waiting.push(other)
          }
        }
      }
    }
  }
}

/** Average piece side, in world units. */
export const PIECE_SIZE = 100

/** Rows and columns that keep pieces close to square while staying near the requested count. */
export function chooseGrid({ imageWidth, imageHeight, targetPieces }: PlanRequest) {
  const aspect = imageWidth / imageHeight
  let best = { cols: 1, rows: 1, cost: Infinity }
  const ideal = Math.sqrt(targetPieces * aspect)
  for (let cols = Math.max(1, Math.floor(ideal * 0.6)); cols <= Math.ceil(ideal * 1.6); cols++) {
    const rows = Math.max(1, Math.round(targetPieces / cols))
    for (const r of [rows - 1, rows, rows + 1]) {
      if (r < 1 || r * cols < 2) continue
      const cost =
        Math.abs(Math.log((aspect * r) / cols)) + 2 * Math.abs(Math.log((r * cols) / targetPieces))
      if (cost < best.cost) best = { cols, rows: r, cost }
    }
  }
  return { cols: best.cols, rows: best.rows }
}

export const gridLayout = {
  plan(request: PlanRequest): CutPlan {
    const { cols, rows } = chooseGrid(request)
    return { pieceCount: cols * rows, label: `${cols} × ${rows}` }
  },

  cut(request: CutRequest): FlatCut {
    const { seed, shape, values, imageWidth, imageHeight } = request
    const { cols, rows } = chooseGrid(request)
    const cellAspect = imageWidth / cols / (imageHeight / rows)
    const cw = PIECE_SIZE * Math.sqrt(cellAspect)
    const ch = PIECE_SIZE / Math.sqrt(cellAspect)
    const scale = Math.min(cw, ch)
    const fitting = shape.needsFitting(values)
    /** Only where collisions are checked, because no shared limit covers values that differ by edge. */
    const own = (index: number) => (fitting ? varied(values, shape.params, seed, index) : values)

    let stream = 0
    const nextRng = () => deriveRng(seed, stream++)

    const corners: Vec[][] = []
    for (let y = 0; y <= rows; y++) {
      corners.push([])
      for (let x = 0; x <= cols; x++) {
        const drift = shape.cornerDrift(own(stream)) * scale
        const rng = nextRng()
        const dx = (rng() * 2 - 1) * drift
        const dy = (rng() * 2 - 1) * drift
        corners[y].push({
          x: x * cw + (x === 0 || x === cols ? 0 : dx),
          y: y * ch + (y === 0 || y === rows ? 0 : dy),
        })
      }
    }

    const edge = (from: Vec, to: Vec, onBorder: boolean): Edge => {
      const index = stream++
      const mine = own(index)
      const draw = (calm: number) =>
        onBorder ? line(from, to) : shape.createEdge({ from, to, scale, rng: deriveRng(seed, index), values: mine, calm })
      const curve = draw(0)
      return { draw, calm: 0, curve, points: pointsOf(curve), fixed: onBorder }
    }
    const across = corners.map((row, y) =>
      row.slice(1).map((to, x) => edge(row[x], to, y === 0 || y === rows)),
    )
    const down = corners
      .slice(1)
      .map((row, y) => row.map((to, x) => edge(corners[y][x], to, x === 0 || x === cols)))

    if (fitting) {
      const cells = Array.from({ length: rows * cols }, (_, id) => ({ x: id % cols, y: Math.floor(id / cols) }))
      settle(
        cells.map(({ x, y }) => [across[y][x], down[y][x + 1], across[y + 1][x], down[y][x]]),
        cells.map(({ x, y }) => [corners[y][x], corners[y][x + 1], corners[y + 1][x + 1], corners[y + 1][x]]),
        scale,
      )
    }

    const pieces: FlatPiece[] = []
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const id = y * cols + x
        const sides = [
          across[y][x].curve,
          down[y][x + 1].curve,
          reverse(across[y + 1][x].curve),
          reverse(down[y][x].curve),
        ]
        const outline = concat(sides)
        const neighbours: number[] = []
        if (x > 0) neighbours.push(id - 1)
        if (x < cols - 1) neighbours.push(id + 1)
        if (y > 0) neighbours.push(id - cols)
        if (y < rows - 1) neighbours.push(id + cols)
        pieces.push({
          id,
          outline,
          bounds: boundsOf(sample(outline), 1),
          centre: { x: (x + 0.5) * cw, y: (y + 0.5) * ch },
          neighbours,
          grip: concat(sides.map(shape.withoutConnector)),
        })
      }
    }
    return { width: cols * cw, height: rows * ch, pieces }
  },
}
