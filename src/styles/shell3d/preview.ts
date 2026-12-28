import { Group, Mesh, Quaternion, Vector3 } from 'three'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import type { PreviewOptions } from '../../core/contracts'
import type { Layout } from './layout'
import type { CuttableModel } from './engine'
import { buildPieces } from './slice'
import { ballCamera, createScene, dragToTurn, materialsOf, modelMesh, pieceGeometry, studio } from './studio'

const UP = new Vector3(0, 1, 0)
const RIGHT = new Vector3(1, 0, 0)

/** The first look at a model: slightly from the side, so that it is clearly solid. */
export const firstTurn = () => new Quaternion().setFromAxisAngle(UP, -0.45)

export function turnBy(turn: Quaternion, dx: number, dy: number) {
  turn.premultiply(new Quaternion().setFromAxisAngle(UP, dx)).premultiply(new Quaternion().setFromAxisAngle(RIGHT, dy))
}

/** The model with its cuts drawn on, which turns when dragged. `turn` is kept between cuts. */
export function previewWhole(model: CuttableModel, layout: Layout, { canvas }: PreviewOptions, turn: Quaternion) {
  const { draw, surroundings } = studio()
  const { scene } = createScene(surroundings)
  const mesh = modelMesh(model)
  scene.add(mesh)
  const lines = createScene(surroundings).scene
  const holder = new Group()
  lines.add(holder)
  const points: number[] = []
  for (const { line } of layout.edges) for (let i = 1; i < line.length; i++) points.push(...line[i - 1], ...line[i])
  const geometry = new LineSegmentsGeometry().setPositions(points)
  const strokes = [
    new LineMaterial({ color: '#000', linewidth: 5, transparent: true, opacity: 0.55 }),
    new LineMaterial({ color: '#fff', linewidth: 2.2, transparent: true, opacity: 0.95 }),
  ]
  strokes.forEach((material, i) => {
    material.resolution.set(canvas.width, canvas.height)
    // The first would otherwise hide the second.
    material.depthWrite = false
    const stroke = new LineSegments2(geometry, material)
    stroke.renderOrder = i
    holder.add(stroke)
  })
  const camera = ballCamera(0.9 * model.radius)
  // Lines lie on the smooth skin, so they are drawn as if they were a little nearer than the model's details.
  const nearer = camera.clone()
  nearer.projectionMatrix.elements[10] += 0.04
  let frame = 0
  const render = () => {
    frame = 0
    mesh.quaternion.copy(turn)
    holder.quaternion.copy(turn)
    draw(canvas, [{ scene, camera }, { scene: lines, camera: nearer }])
  }
  render()
  const stop = dragToTurn(canvas, (dx, dy) => {
    const size = canvas.clientWidth || 1
    turnBy(turn, (dx / size) * 4, (dy / size) * 4)
    frame ||= requestAnimationFrame(render)
  })
  return () => {
    stop()
    cancelAnimationFrame(frame)
    mesh.geometry.dispose()
    geometry.dispose()
    for (const m of strokes) m.dispose()
  }
}

/** A piece from the front and two of its neighbours, pulled slightly apart. */
export function previewDetail(model: CuttableModel, layout: Layout, { canvas }: PreviewOptions) {
  const { draw, surroundings } = studio()
  const lead = layout.pieces.reduce((best, p) => {
    const worth = (q: typeof p) => q.normal[2] + 0.12 * Math.min(6, q.neighbours.length)
    return worth(p) > worth(best) ? p : best
  })
  const shown = [lead.id, ...lead.neighbours.slice(0, 2)]
  const meshes = buildPieces(model, layout, new Set(shown))
  const { scene } = createScene(surroundings)
  const holder = new Group()
  scene.add(holder)
  const middle = new Vector3()
  const materials = materialsOf(model)
  const made = shown.map((id) => {
    const mesh = new Mesh(pieceGeometry(meshes[id]!, model), materials)
    const apart = new Vector3(...layout.pieces[id].centre).sub(new Vector3(...lead.centre))
    mesh.position.copy(apart).multiplyScalar(0.4)
    middle.addScaledVector(new Vector3(...layout.pieces[id].centre).add(mesh.position), 1 / shown.length)
    holder.add(mesh)
    return mesh
  })
  // Seen from the front, but tilted enough to show how thick they are.
  const facing = new Quaternion().setFromUnitVectors(new Vector3(...lead.normal).normalize(), new Vector3(0, 0, 1))
  holder.quaternion.setFromAxisAngle(RIGHT, -0.5).multiply(facing)
  holder.position.copy(middle).applyQuaternion(holder.quaternion).negate()
  draw(canvas, [{ scene, camera: ballCamera((shown.length > 1 ? 1.35 : 0.9) * layout.pitch, 0) }])
  for (const mesh of made) mesh.geometry.dispose()
}
