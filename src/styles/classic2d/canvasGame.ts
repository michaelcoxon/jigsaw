import type { Game, GameOptions, Rect, Vec } from '../../core/contracts'
import { Assembly, type Group } from '../../core/assembly'
import { deriveRng } from '../../core/rng'
import type { FlatCut } from './flat'
import { nearby, ringScatter } from './ringScatter'
import { createSprite, paintSprite, toPath2D } from './sprites'

const SCATTER_STREAM = 1_000_003
const MIN_ZOOM = 0.03
const MAX_ZOOM = 6
const FLASH_MS = 320

interface Drag {
  pointer: number
  group: Group<Vec>
  grab: Vec
  origin: Vec
  moved: boolean
}

/** Classic flat jigsaw on a 2D canvas, with mouse, pen and touch input. */
export function createCanvasGame(image: ImageBitmap, cut: FlatCut, { host, seed, snapshot, options: initialOptions, events }: GameOptions): Game {
  const canvas = document.createElement('canvas')
  canvas.className = 'absolute inset-0 size-full touch-none select-none'
  canvas.dataset.testid = 'board'
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', 'Puzzle board. Drag pieces to move them.')
  host.append(canvas)
  const ctx = canvas.getContext('2d')!
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

  const paths = cut.pieces.map((p) => toPath2D(p.outline))
  const grips = cut.pieces.map((p) => toPath2D(p.grip))
  const shapes = cut.pieces.map((p, i) => ({ path: paths[i], bounds: p.bounds }))
  const sprites = shapes.map((s) => createSprite(s, cut))
  /** Pieces close enough for their joined edges to matter, including across corners. */
  const nearbyPieces = cut.pieces.map(({ id, neighbours, bounds: a }) =>
    [...new Set(neighbours.flatMap((n) => [n, ...cut.pieces[n].neighbours]))].filter((n) => {
      const { bounds: b } = cut.pieces[n]
      return n !== id && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    }),
  )
  let options = initialOptions

  let size = { width: host.clientWidth || 1, height: host.clientHeight || 1 }
  const assembly: Assembly<Vec> =
    (snapshot && Assembly.restore(cut.pieces, nearby, snapshot)) ||
    Assembly.fromPoses(
      cut.pieces,
      nearby,
      ringScatter.place(cut, deriveRng(seed, SCATTER_STREAM), size.width / size.height),
    )

  /** What each sprite was last painted with, so a join only repaints the pieces it touched. */
  const painted: string[] = []
  function paint() {
    for (const { id } of cut.pieces) {
      const group = assembly.groupContaining(id)
      const joined =
        options.seams === 'full' ? [] : nearbyPieces[id].filter((n) => assembly.groupContaining(n) === group)
      const look = `${options.bevel} ${options.seams} ${joined}`
      if (painted[id] === look) continue
      painted[id] = look
      const { seams, bevel } = options
      paintSprite(sprites[id], shapes[id], cut, image, { seams, bevel, joined: joined.map((n) => shapes[n]) })
    }
  }
  paint()

  /** World point at the middle of the board, and screen pixels per world unit. */
  let centre: Vec = { x: 0, y: 0 }
  let zoom = 1
  let drag: Drag | null = null
  let flash: { pieces: number[]; start: number } | null = null
  let frame = 0
  const pointers = new Map<number, Vec>()

  const toWorld = (p: Vec): Vec => ({
    x: centre.x + (p.x - size.width / 2) / zoom,
    y: centre.y + (p.y - size.height / 2) / zoom,
  })
  const toScreen = (p: Vec): Vec => ({
    x: (p.x - centre.x) * zoom + size.width / 2,
    y: (p.y - centre.y) * zoom + size.height / 2,
  })

  const invalidate = () => {
    frame ||= requestAnimationFrame(draw)
  }

  function drawGroup(group: Group<Vec>, view: Rect) {
    for (const id of group.pieces) {
      const { bounds: b } = cut.pieces[id]
      const x = b.x + group.pose.x
      const y = b.y + group.pose.y
      if (x > view.x + view.width || y > view.y + view.height || x + b.width < view.x || y + b.height < view.y) continue
      ctx.drawImage(sprites[id], x, y, b.width, b.height)
    }
  }

  function draw(now: number) {
    frame = 0
    const dpr = canvas.width / size.width
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const k = zoom * dpr
    ctx.setTransform(k, 0, 0, k, canvas.width / 2 - centre.x * k, canvas.height / 2 - centre.y * k)
    ctx.imageSmoothingQuality = 'medium'
    const topLeft = toWorld({ x: 0, y: 0 })
    const view = { ...topLeft, width: size.width / zoom, height: size.height / zoom }

    for (const group of assembly.groups) {
      if (group === drag?.group && drag.moved) {
        // Shadows first, then clean pieces on top, so no shadow falls inside the group.
        ctx.shadowColor = 'rgba(0,0,0,0.45)'
        ctx.shadowBlur = 14 * dpr
        ctx.shadowOffsetY = 6 * dpr
        drawGroup(group, view)
        ctx.shadowColor = 'transparent'
      }
      drawGroup(group, view)
    }

    if (flash) {
      const t = (now - flash.start) / FLASH_MS
      if (t >= 1) flash = null
      else {
        const { pose } = assembly.groupContaining(flash.pieces[0])
        ctx.translate(pose.x, pose.y)
        ctx.fillStyle = `rgba(255,255,255,${0.5 * (1 - Math.max(0, t))})`
        for (const id of flash.pieces) ctx.fill(paths[id])
        invalidate()
      }
    }
  }

  function pieceAt(world: Vec, reach: number): number | null {
    const groups = assembly.groups
    // Screen-space tests need an identity transform.
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.lineWidth = reach * 2
    const inside = (id: number, x: number, y: number) => ctx.isPointInPath(paths[id], x, y)
    const held = (id: number, x: number, y: number) => inside(id, x, y) || ctx.isPointInPath(grips[id], x, y)
    const near = (id: number, x: number, y: number) => ctx.isPointInStroke(paths[id], x, y)
    // Each test runs over the whole pile before the next, so an earlier one always wins.
    const tests = options.holes === 'top' ? [held] : [inside, held]
    if (reach > 0) tests.push(near)
    for (const hits of tests) {
      for (let g = groups.length - 1; g >= 0; g--) {
        const { pose, pieces } = groups[g]
        const x = world.x - pose.x
        const y = world.y - pose.y
        for (const id of pieces) {
          const b = cut.pieces[id].bounds
          if (x < b.x - reach || y < b.y - reach || x > b.x + b.width + reach || y > b.y + b.height + reach) continue
          if (hits(id, x, y)) return id
        }
      }
    }
    return null
  }

  function zoomAt(anchor: Vec, factor: number) {
    const before = toWorld(anchor)
    zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor))
    const after = toWorld(anchor)
    centre = { x: centre.x + before.x - after.x, y: centre.y + before.y - after.y }
    invalidate()
  }

  function fit() {
    let x0 = 0
    let y0 = 0
    let x1 = cut.width
    let y1 = cut.height
    if (assembly.isComplete) {
      const { pose } = assembly.groups[0]
      ;[x0, y0, x1, y1] = [pose.x, pose.y, pose.x + cut.width, pose.y + cut.height]
    } else {
      for (const { pose, pieces } of assembly.groups) {
        for (const id of pieces) {
          const b = cut.pieces[id].bounds
          x0 = Math.min(x0, b.x + pose.x)
          y0 = Math.min(y0, b.y + pose.y)
          x1 = Math.max(x1, b.x + pose.x + b.width)
          y1 = Math.max(y1, b.y + pose.y + b.height)
        }
      }
    }
    const pad = 24
    zoom = Math.min(
      Math.max(40, size.width - pad * 2) / (x1 - x0),
      Math.max(40, size.height - pad * 2) / (y1 - y0),
      2.5,
    )
    zoom = Math.max(MIN_ZOOM, zoom)
    centre = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
    invalidate()
  }

  function drop() {
    if (!drag) return
    const { group, moved } = drag
    drag = null
    invalidate()
    if (!moved) return
    const tolerance = Math.min(26, Math.max(13, 12 / zoom))
    const added = assembly.settle(group, tolerance)
    if (added.length) {
      paint()
      if (!reducedMotion) flash = { pieces: [...group.pieces], start: performance.now() }
      events.onJoin()
    }
    events.onChange()
    if (added.length && assembly.isComplete) {
      fit()
      events.onComplete()
    }
  }

  const local = (e: MouseEvent): Vec => {
    const r = canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function onPointerDown(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button === 2) return
    const p = local(e)
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, p)
    if (pointers.size > 1) {
      drop()
      return
    }
    const world = toWorld(p)
    const hit = e.button === 1 || assembly.isComplete ? null : pieceAt(world, e.pointerType === 'mouse' ? 0 : 14 / zoom)
    canvas.style.cursor = 'grabbing'
    if (hit === null) return
    const group = assembly.groupContaining(hit)
    assembly.raise(group)
    drag = {
      pointer: e.pointerId,
      group,
      grab: { x: world.x - group.pose.x, y: world.y - group.pose.y },
      origin: p,
      moved: false,
    }
  }

  function onPointerMove(e: PointerEvent) {
    const p = local(e)
    const previous = pointers.get(e.pointerId)
    if (!previous) {
      if (e.pointerType === 'mouse') {
        canvas.style.cursor = !assembly.isComplete && pieceAt(toWorld(p), 0) !== null ? 'grab' : 'default'
      }
      return
    }

    if (drag) {
      if (e.pointerId !== drag.pointer) return
      pointers.set(e.pointerId, p)
      if (!drag.moved) {
        if (Math.hypot(p.x - drag.origin.x, p.y - drag.origin.y) < 3) return
        drag.moved = true
        events.onMove()
      }
      const world = toWorld(p)
      drag.group.pose = { x: world.x - drag.grab.x, y: world.y - drag.grab.y }
      invalidate()
      return
    }

    const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1]
    pointers.set(e.pointerId, p)
    if (other) {
      const mid = { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 }
      const before = Math.hypot(previous.x - other.x, previous.y - other.y)
      const after = Math.hypot(p.x - other.x, p.y - other.y)
      if (before > 0) zoomAt(mid, after / before)
    }
    const share = other ? 2 : 1
    centre = {
      x: centre.x - (p.x - previous.x) / zoom / share,
      y: centre.y - (p.y - previous.y) / zoom / share,
    }
    invalidate()
  }

  function onPointerEnd(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return
    canvas.style.cursor = 'default'
    if (drag?.pointer === e.pointerId) drop()
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault()
    const pixels = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 32 : e.deltaY
    // Trackpad pinches arrive as small deltas with ctrlKey set.
    zoomAt(local(e), Math.exp(-pixels * (e.ctrlKey ? 0.01 : 0.0015)))
  }

  const swallow = (e: Event) => e.preventDefault()
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerEnd)
  canvas.addEventListener('pointercancel', onPointerEnd)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('contextmenu', swallow)

  function resize() {
    size = { width: host.clientWidth || 1, height: host.clientHeight || 1 }
    const dpr = Math.min(2, devicePixelRatio || 1)
    canvas.width = Math.round(size.width * dpr)
    canvas.height = Math.round(size.height * dpr)
    if (frame) cancelAnimationFrame(frame)
    draw(performance.now())
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  fit()
  resize()

  if (import.meta.env.DEV) {
    // Lets the browser tests drive real pointer input without guessing positions.
    Object.assign(window, {
      __jigsaw: {
        pieces: cut.pieces.length,
        zoom: () => zoom,
        point: (id: number) => {
          const { pose } = assembly.groupContaining(id)
          const c = cut.pieces[id].centre
          const s = toScreen({ x: c.x + pose.x, y: c.y + pose.y })
          const r = canvas.getBoundingClientRect()
          return { x: s.x + r.left, y: s.y + r.top }
        },
        solved: (id: number) => cut.pieces[id].centre,
        /** The middle of one of the piece's holes, relative to its centre, in world units. */
        hole: (id: number) => {
          const { bounds: b, centre: c } = cut.pieces[id]
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          let best: { x: number; y: number; depth: number } | null = null
          for (let x = b.x; x < b.x + b.width; x += 3) {
            for (let y = b.y; y < b.y + b.height; y += 3) {
              let depth = 0
              const clear = (r: number) =>
                [0, 1, 2, 3, 4, 5, 6, 7].every((i) => {
                  const px = x + r * Math.cos((i * Math.PI) / 4)
                  const py = y + r * Math.sin((i * Math.PI) / 4)
                  return ctx.isPointInPath(grips[id], px, py) && !ctx.isPointInPath(paths[id], px, py)
                })
              while (depth < 20 && clear(depth + 1)) depth++
              if (depth > (best?.depth ?? 0)) best = { x: x - c.x, y: y - c.y, depth }
            }
          }
          return best
        },
      },
    })
  }

  return {
    get progress() {
      return assembly.progress
    },
    snapshot: () => assembly.snapshot(),
    zoomBy: (factor) => zoomAt({ x: size.width / 2, y: size.height / 2 }, factor),
    fit,
    setOptions(next) {
      options = next
      paint()
      invalidate()
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      canvas.remove()
    },
  }
}
