import type { Curve, Cut, PieceDef, PreviewOptions } from '../../core/contracts'
import { boundsOf } from '../../core/curve'

export function toPath2D({ start, segments }: Curve): Path2D {
  const path = new Path2D()
  path.moveTo(start.x, start.y)
  for (const [a, b, p] of segments) path.bezierCurveTo(a.x, a.y, b.x, b.y, p.x, p.y)
  path.closePath()
  return path
}

/** Paints one piece at its solved position: picture, then a light and a dark inner rim. */
function paintPiece(
  ctx: CanvasRenderingContext2D,
  cut: Cut,
  path: Path2D,
  image: ImageBitmap | null,
  rim: number,
) {
  ctx.save()
  ctx.clip(path)
  if (image) ctx.drawImage(image, 0, 0, cut.width, cut.height)
  else {
    ctx.fillStyle = '#7f9c93'
    ctx.fillRect(0, 0, cut.width, cut.height)
  }
  ctx.lineWidth = rim * 1.6
  ctx.translate(rim * 0.5, rim * 0.5)
  ctx.strokeStyle = 'rgba(255,255,255,0.42)'
  ctx.stroke(path)
  ctx.translate(-rim, -rim)
  ctx.strokeStyle = 'rgba(0,0,0,0.42)'
  ctx.stroke(path)
  ctx.restore()
}

/** How far apart the close-up pulls pieces, as a share of their size. */
const GAP = 0.45

/** Longest side of the whole picture, in sprite pixels. Bounds memory on phones. */
const SPRITE_EXTENT = 2400

export function createSprite(piece: PieceDef, path: Path2D, cut: Cut, image: ImageBitmap) {
  const { bounds } = piece
  const density = SPRITE_EXTENT / Math.max(cut.width, cut.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(bounds.width * density)
  canvas.height = Math.ceil(bounds.height * density)
  const ctx = canvas.getContext('2d')!
  ctx.scale(canvas.width / bounds.width, canvas.height / bounds.height)
  ctx.translate(-bounds.x, -bounds.y)
  paintPiece(ctx, cut, path, image, 1.6)
  return canvas
}

export function drawPreview({ canvas, image, cut, mode }: PreviewOptions) {
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)

  if (mode === 'whole') {
    const scale = canvas.width / cut.width
    ctx.scale(scale, canvas.height / cut.height)
    if (image) ctx.drawImage(image, 0, 0, cut.width, cut.height)
    for (const [style, width] of [['rgba(0,0,0,0.5)', 4.5], ['rgba(255,255,255,0.85)', 2]] as const) {
      ctx.strokeStyle = style
      ctx.lineWidth = Math.min(width / scale, 5)
      for (const piece of cut.pieces) ctx.stroke(toPath2D(piece.outline))
    }
    return
  }

  const mid = { x: cut.width / 2, y: cut.height / 2 }
  const nearest = [...cut.pieces]
    .sort((a, b) => Math.hypot(a.centre.x - mid.x, a.centre.y - mid.y) - Math.hypot(b.centre.x - mid.x, b.centre.y - mid.y))
  const lead = nearest[0]
  // The piece to the right and the one below are enough to show both directions.
  const after = lead.neighbours.filter((n) => n > lead.id)
  const shown = [lead, ...(after.length ? after : lead.neighbours)].map((p) => {
    const piece = typeof p === 'number' ? cut.pieces[p] : p
    const shift = { x: (piece.centre.x - lead.centre.x) * GAP, y: (piece.centre.y - lead.centre.y) * GAP }
    return { piece, shift }
  })
  const box = boundsOf(
    shown.flatMap(({ piece: { bounds: b }, shift }) => [
      { x: b.x + shift.x, y: b.y + shift.y },
      { x: b.x + b.width + shift.x, y: b.y + b.height + shift.y },
    ]),
    4,
  )
  const scale = Math.min(canvas.width / box.width, canvas.height / box.height)
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.scale(scale, scale)
  ctx.translate(-(box.x + box.width / 2), -(box.y + box.height / 2))
  for (const { piece, shift } of shown) {
    ctx.save()
    ctx.translate(shift.x, shift.y)
    paintPiece(ctx, cut, toPath2D(piece.outline), image, 2)
    ctx.restore()
  }
}
