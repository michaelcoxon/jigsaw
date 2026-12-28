import { useEffect, useRef } from 'react'

const COLOURS = ['#e4572e', '#f3a712', '#2e9e83', '#3b82c4', '#9b5de5', '#f15bb5']
const PER_SIDE = 90
/** Pixels per second squared. */
const GRAVITY = 900
/** Share of its speed a piece keeps after one second. */
const DRAG = 0.3
const FADE_AFTER = 3
const LASTS = 4.2

/**
 * One burst from both bottom corners, over everything else. Purely decorative: it
 * ignores clicks, and calls `onDone` at once for players who prefer less motion.
 */
export function Confetti({ onDone }: { onDone(): void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done.current()
    const canvas = ref.current!
    // A popover opened after a dialog is drawn above it.
    canvas.showPopover?.()
    const { innerWidth: width, innerHeight: height } = window
    const dpr = Math.min(2, devicePixelRatio || 1)
    canvas.width = width * dpr
    canvas.height = height * dpr
    const ctx = canvas.getContext('2d')!

    const bits = Array.from({ length: PER_SIDE * 2 }, (_, i) => {
      const fromLeft = i % 2 === 0
      const angle = ((50 + Math.random() * 35) * Math.PI) / 180
      // Fast enough to reach the top of a tall screen.
      const speed = Math.sqrt(height * GRAVITY) * (0.9 + Math.random() * 1.1)
      return {
        x: fromLeft ? 0 : width,
        y: height,
        vx: Math.cos(angle) * speed * (fromLeft ? 1 : -1),
        vy: -Math.sin(angle) * speed,
        size: 6 + Math.random() * 6,
        colour: COLOURS[i % COLOURS.length],
        turn: Math.random() * 7,
        spin: (Math.random() - 0.5) * 12,
        flutter: 4 + Math.random() * 6,
      }
    })

    let frame = 0
    let last = performance.now()
    let age = 0
    function draw(now: number) {
      // Capped, so a slow frame or a hidden tab doesn't make the pieces jump.
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      age += dt
      if (age >= LASTS) return done.current()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.globalAlpha = Math.min(1, (LASTS - age) / (LASTS - FADE_AFTER))
      const keep = DRAG ** dt
      for (const b of bits) {
        b.vx *= keep
        b.vy = b.vy * keep + GRAVITY * dt
        b.x += b.vx * dt
        b.y += b.vy * dt
        const angle = b.turn + b.spin * age
        const cos = Math.cos(angle) * dpr
        const sin = Math.sin(angle) * dpr
        // Squashing one side makes the paper look as if it tumbles.
        const tumble = Math.cos(b.flutter * age + b.turn)
        ctx.setTransform(cos, sin, -sin * tumble, cos * tumble, b.x * dpr, b.y * dpr)
        ctx.fillStyle = b.colour
        ctx.fillRect(-b.size / 2, -b.size * 0.35, b.size, b.size * 0.7)
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      // Or a dialog that reopens would cover it.
      canvas.hidePopover?.()
    }
  }, [])

  return (
    <canvas
      ref={ref}
      popover="manual"
      aria-hidden
      data-testid="confetti"
      className="pointer-events-none fixed inset-0 m-0 h-dvh max-h-none w-dvw max-w-none border-0 bg-transparent p-0"
    />
  )
}
