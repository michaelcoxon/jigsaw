import type { Curve, Cut, PlayOptions, PreviewOptions, Rect, Vec } from '../../core/contracts'
import { boundsOf } from '../../core/curve'

/** A piece as the renderer needs it: its path and where that path lies. */
export interface Shape {
  path: Path2D
  bounds: Rect
}

const cornersOf = ({ x, y, width, height }: Rect): Vec[] => [{ x, y }, { x: x + width, y: y + height }]

export function toPath2D({ start, segments }: Curve): Path2D {
  const path = new Path2D()
  path.moveTo(start.x, start.y)
  for (const [a, b, p] of segments) path.bezierCurveTo(a.x, a.y, b.x, b.y, p.x, p.y)
  path.closePath()
  return path
}

/** A rounded edge: light from the top left, shade at the bottom right. Sizes in world units. */
const roundings = {
  soft: { shift: 1.3, blur: 4, light: 0.75, shade: 0.7 },
  softer: { shift: 2, blur: 7.5, light: 0.8, shade: 0.75 },
} as const

interface Strength {
  light: number
  shade: number
}

const FULL: Strength = { light: 1, shade: 1 }

/** What is left of the bevel where two joined pieces meet. */
const seamStrength: Record<PlayOptions['seams'], Strength> = {
  full: FULL,
  faint: { light: 0.22, shade: 0.4 },
  none: { light: 0, shade: 0 },
}

/** Further than any shadow reaches. */
const MARGIN = 24

/** Thickness of the original two-line rim. */
const RIM = 1.6

/** The original hard rim: a light and a dark line just inside the edge. */
function drawRim(ctx: CanvasRenderingContext2D, path: Path2D, { light, shade }: Strength) {
  ctx.lineWidth = RIM * 1.6
  ctx.translate(RIM * 0.5, RIM * 0.5)
  ctx.strokeStyle = `rgba(255,255,255,${0.42 * light})`
  ctx.stroke(path)
  ctx.translate(-RIM, -RIM)
  ctx.strokeStyle = `rgba(0,0,0,${0.42 * shade})`
  ctx.stroke(path)
  ctx.translate(RIM * 0.5, RIM * 0.5)
}

/**
 * Shades the inside of a piece along its edge, except where it touches `joined` pieces.
 * Everything around them casts a soft shadow inwards. The caller limits where it lands.
 */
function drawBevel(
  ctx: CanvasRenderingContext2D,
  piece: Shape,
  joined: readonly Shape[],
  bevel: PlayOptions['bevel'],
  strength: Strength,
) {
  if (!strength.light && !strength.shade) return
  ctx.save()
  if (bevel === 'sharp') {
    drawRim(ctx, piece.path, strength)
    ctx.restore()
    return
  }
  const { shift, blur, light, shade } = roundings[bevel]
  const shapes = [piece, ...joined]
  // The frame must hold every shape: outside it, "everything around them" would turn inside out.
  const frame = boundsOf(shapes.flatMap((s) => cornersOf(s.bounds)), MARGIN)
  const around = new Path2D()
  around.rect(frame.x, frame.y, frame.width, frame.height)
  for (const s of shapes) around.addPath(s.path)
  // Drawn out of sight to the left, so that only its shadow lands on the piece.
  const away = frame.width + MARGIN
  ctx.translate(-away, 0)
  // Shadow sizes ignore the transform.
  const pixels = ctx.getTransform().a
  ctx.shadowBlur = blur * pixels
  for (const [colour, alpha, direction] of [['255,255,255', light * strength.light, 1], ['0,0,0', shade * strength.shade, -1]] as const) {
    ctx.shadowColor = `rgba(${colour},${alpha})`
    ctx.shadowOffsetX = (away + shift * direction) * pixels
    ctx.shadowOffsetY = shift * direction * pixels
    ctx.fill(around, 'evenodd')
  }
  ctx.restore()
}

/** How far apart the close-up pulls pieces, as a share of their size. */
const GAP = 0.45

/** Longest side of the whole picture, in sprite pixels. Bounds memory on phones. */
const SPRITE_EXTENT = 2400

/** How far a joined piece's picture runs under its neighbour, so no table shows through the cut. */
const BLEED = 0.6

export interface SpriteLook extends Pick<PlayOptions, 'seams' | 'bevel'> {
  /** Outlines of the nearby pieces this one is joined to. */
  joined: readonly Shape[]
}

export function createSprite({ bounds }: Shape, cut: Cut) {
  const density = SPRITE_EXTENT / Math.max(cut.width, cut.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(bounds.width * density)
  canvas.height = Math.ceil(bounds.height * density)
  return canvas
}

export function paintSprite(
  canvas: HTMLCanvasElement,
  piece: Shape,
  cut: Cut,
  image: ImageBitmap,
  { joined, seams, bevel }: SpriteLook,
) {
  const { path, bounds } = piece
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.scale(canvas.width / bounds.width, canvas.height / bounds.height)
  ctx.translate(-bounds.x, -bounds.y)

  ctx.save()
  if (joined.length) {
    const together = new Path2D()
    for (const s of [piece, ...joined]) together.addPath(s.path)
    ctx.clip(together)
    ctx.lineWidth = BLEED * 2
    ctx.stroke(path)
  }
  ctx.fill(path)
  ctx.restore()
  ctx.globalCompositeOperation = 'source-in'
  ctx.drawImage(image, 0, 0, cut.width, cut.height)
  ctx.globalCompositeOperation = 'source-over'

  // The seams' share goes all round; loose edges then get the rest.
  const seam = joined.length ? seamStrength[seams] : FULL
  ctx.save()
  ctx.clip(path)
  drawBevel(ctx, piece, [], bevel, seam)
  ctx.restore()
  if (seam === FULL) return
  const rest = { light: 1 - seam.light, shade: 1 - seam.shade }
  if (bevel === 'sharp') drawLooseRim(ctx, path, joined, rest)
  else {
    // Covers the bleed too, or it would show as a light nick where a seam meets a loose edge.
    ctx.globalCompositeOperation = 'source-atop'
    drawBevel(ctx, piece, joined, bevel, rest)
    ctx.globalCompositeOperation = 'source-over'
  }
}

/** The hard rim is made of lines, so it is drawn aside and rubbed out along the joined pieces. */
function drawLooseRim(ctx: CanvasRenderingContext2D, path: Path2D, joined: readonly Shape[], strength: Strength) {
  const layer = document.createElement('canvas')
  layer.width = ctx.canvas.width
  layer.height = ctx.canvas.height
  const rim = layer.getContext('2d')!
  rim.setTransform(ctx.getTransform())
  rim.save()
  rim.clip(path)
  drawRim(rim, path, strength)
  rim.restore()
  rim.globalCompositeOperation = 'destination-out'
  rim.lineWidth = RIM * 3
  for (const s of joined) rim.stroke(s.path)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(layer, 0, 0)
  ctx.restore()
}

export function drawPreview({ canvas, image, cut, mode, bevel }: PreviewOptions) {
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
    const path = toPath2D(piece.outline)
    ctx.save()
    ctx.clip(path)
    if (image) ctx.drawImage(image, 0, 0, cut.width, cut.height)
    else {
      ctx.fillStyle = '#7f9c93'
      ctx.fillRect(0, 0, cut.width, cut.height)
    }
    drawBevel(ctx, { path, bounds: piece.bounds }, [], bevel, FULL)
    ctx.restore()
    ctx.restore()
  }
}
