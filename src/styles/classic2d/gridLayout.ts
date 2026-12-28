import type { Curve, CutLayout, PieceDef, PlanRequest, Vec } from '../../core/contracts'
import { boundsOf, concat, line, reverse, sample } from '../../core/curve'
import { deriveRng } from '../../core/rng'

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

export const gridLayout: CutLayout = {
  id: 'grid',

  plan(request) {
    const { cols, rows } = chooseGrid(request)
    return { pieceCount: cols * rows, label: `${cols} × ${rows}` }
  },

  cut(request) {
    const { seed, shape, values, imageWidth, imageHeight } = request
    const { cols, rows } = chooseGrid(request)
    const cellAspect = imageWidth / cols / (imageHeight / rows)
    const cw = PIECE_SIZE * Math.sqrt(cellAspect)
    const ch = PIECE_SIZE / Math.sqrt(cellAspect)
    const scale = Math.min(cw, ch)
    const drift = shape.cornerDrift(values) * scale

    let stream = 0
    const nextRng = () => deriveRng(seed, stream++)

    const corners: Vec[][] = []
    for (let y = 0; y <= rows; y++) {
      corners.push([])
      for (let x = 0; x <= cols; x++) {
        const rng = nextRng()
        const dx = (rng() * 2 - 1) * drift
        const dy = (rng() * 2 - 1) * drift
        corners[y].push({
          x: x * cw + (x === 0 || x === cols ? 0 : dx),
          y: y * ch + (y === 0 || y === rows ? 0 : dy),
        })
      }
    }

    const edge = (from: Vec, to: Vec, onBorder: boolean): Curve => {
      const rng = nextRng()
      return onBorder ? line(from, to) : shape.createEdge({ from, to, scale, rng, values })
    }
    const across = corners.map((row, y) =>
      row.slice(1).map((to, x) => edge(row[x], to, y === 0 || y === rows)),
    )
    const down = corners
      .slice(1)
      .map((row, y) => row.map((to, x) => edge(corners[y][x], to, x === 0 || x === cols)))

    const pieces: PieceDef[] = []
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const id = y * cols + x
        const outline = concat([
          across[y][x],
          down[y][x + 1],
          reverse(across[y + 1][x]),
          reverse(down[y][x]),
        ])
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
        })
      }
    }
    return { width: cols * cw, height: rows * ch, pieces }
  },
}
