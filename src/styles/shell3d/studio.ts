import {
  BufferGeometry,
  DoubleSide,
  DirectionalLight,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  WebGLRenderer,
  type Camera,
  type Material,
  type Texture,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { LoadedModel } from './loadModel'
import type { Built, PieceMesh } from './slice'

/** The cut sides and the inside of every piece. */
export const plainMaterial = new MeshStandardMaterial({ color: '#b9ab8d', roughness: 0.95, side: DoubleSide })

export function createRenderer() {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true })
  renderer.toneMapping = NeutralToneMapping
  renderer.autoClear = false
  return renderer
}

/** Soft light from all around, which metal needs to look like metal. Belongs to one renderer. */
export function createSurroundings(renderer: WebGLRenderer): Texture {
  const maker = new PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const { texture } = maker.fromScene(room, 0.04)
  room.dispose()
  maker.dispose()
  return texture
}

/** A scene with the same light everywhere: soft, with a little more from the top left. */
export function createScene(surroundings: Texture) {
  const scene = new Scene()
  scene.environment = surroundings
  scene.environmentIntensity = 0.75
  const sun = new DirectionalLight('#fff6e8', 1.7)
  sun.position.set(-3, 5, 6)
  scene.add(sun, sun.target)
  return { scene, sun }
}

/** One geometry for a piece, with a group for each of the model's materials and one for the plain parts. */
export function pieceGeometry({ surfaces, plain }: PieceMesh, model: Pick<LoadedModel, 'surfaces'>) {
  const parts: Built[] = [...surfaces, plain]
  const geometry = new BufferGeometry()
  const colored = model.surfaces.some((s) => s.colors)
  const gather = (pick: (b: Built) => number[], width: number, blank: number) => {
    const out = new Float32Array(parts.reduce((sum, p) => sum + p.positions.length / 3, 0) * width).fill(blank)
    let from = 0
    for (const p of parts) {
      out.set(pick(p), from * width)
      from += p.positions.length / 3
    }
    return new Float32BufferAttribute(out, width)
  }
  geometry.setAttribute('position', gather((b) => b.positions, 3, 0))
  geometry.setAttribute('normal', gather((b) => b.normals, 3, 0))
  geometry.setAttribute('uv', gather((b) => b.uvs, 2, 0))
  if (colored) geometry.setAttribute('color', gather((b) => b.colors, 4, 1))
  let start = 0
  parts.forEach((p, i) => {
    const count = p.positions.length / 3
    if (count) geometry.addGroup(start, count, i)
    start += count
  })
  return geometry
}

export const materialsOf = (model: Pick<LoadedModel, 'materials'>): Material[] => [...model.materials, plainMaterial]

/** The whole model, uncut. */
export function modelMesh(model: Pick<LoadedModel, 'surfaces' | 'materials'>) {
  const nothing: Built = { positions: [], normals: [], uvs: [], colors: [] }
  const whole = model.surfaces.map(({ positions, normals, uvs, colors }) => ({ positions, normals, uvs: uvs ?? [], colors: colors ?? [] }) as unknown as Built)
  return new Mesh(pieceGeometry({ surfaces: whole, plain: nothing }, model), materialsOf(model))
}

/** A camera that has all of a ball of this size in view, from slightly above. */
export function ballCamera(radius: number, tilt = 0.12) {
  const away = (radius / Math.sin((15 * Math.PI) / 180)) * 1.02
  const camera = new PerspectiveCamera(30, 1, away - 1.3 * radius, away + 1.3 * radius)
  camera.position.set(0, away * Math.sin(tilt), away * Math.cos(tilt))
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  return camera
}

let shared: { renderer: WebGLRenderer; surroundings: Texture } | null = null

/**
 * One renderer for every still picture. Browsers allow only a few at a time, so previews copy
 * the result to a canvas of their own.
 */
export function studio() {
  if (!shared) {
    const renderer = createRenderer()
    shared = { renderer, surroundings: createSurroundings(renderer) }
  }
  const { renderer, surroundings } = shared
  return {
    surroundings,
    /** Draws each layer over the last. */
    draw(canvas: HTMLCanvasElement, layers: readonly { scene: Scene; camera: Camera }[], backdrop?: string) {
      const { width, height } = canvas
      renderer.setSize(width, height, false)
      renderer.clear()
      for (const { scene, camera } of layers) renderer.render(scene, camera)
      const ctx = canvas.getContext('2d')!
      ctx.clearRect(0, 0, width, height)
      if (backdrop) {
        ctx.fillStyle = backdrop
        ctx.fillRect(0, 0, width, height)
      }
      // In the same task as the drawing, while the renderer still has it.
      ctx.drawImage(renderer.domElement, 0, 0, width, height)
    },
  }
}

/** Turns something by dragging. Returns a function that stops it. */
export function dragToTurn(target: HTMLElement, turn: (dx: number, dy: number) => void) {
  let last: { x: number; y: number } | null = null
  let moved = 0
  const down = (e: PointerEvent) => {
    last = { x: e.clientX, y: e.clientY }
    moved = 0
    target.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    if (!last) return
    const [dx, dy] = [e.clientX - last.x, e.clientY - last.y]
    last = { x: e.clientX, y: e.clientY }
    moved += Math.abs(dx) + Math.abs(dy)
    turn(dx, e.pointerType === 'mouse' ? dy : 0)
  }
  const up = () => {
    last = null
  }
  // A drag shouldn't also press the button that the canvas is in.
  const click = (e: MouseEvent) => {
    if (moved > 4) e.stopPropagation()
    if (moved > 4) e.preventDefault()
  }
  // Up and down still scrolls the page on a phone.
  target.style.touchAction = 'pan-y'
  target.style.cursor = 'grab'
  target.addEventListener('pointerdown', down)
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', up)
  target.addEventListener('pointercancel', up)
  target.addEventListener('click', click)
  return () => {
    target.removeEventListener('pointerdown', down)
    target.removeEventListener('pointermove', move)
    target.removeEventListener('pointerup', up)
    target.removeEventListener('pointercancel', up)
    target.removeEventListener('click', click)
  }
}
