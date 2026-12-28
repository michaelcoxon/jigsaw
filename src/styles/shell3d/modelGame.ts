import {
  CanvasTexture,
  Group as Holder,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  ShadowMaterial,
  Vector2,
  Vector3,
  BufferGeometry,
  Float32BufferAttribute,
  BufferAttribute,
} from 'three'
import { Assembly, type Group } from '../../core/assembly'
import type { Game, GameOptions, JoinRule, Rng, Vec } from '../../core/contracts'
import { deriveRng, shuffle } from '../../core/rng'
import type { Layout, ShellPiece } from './layout'
import type { CuttableModel } from './engine'
import { buildPieces } from './slice'
import { createRenderer, createScene, createSurroundings, materialsOf, pieceGeometry } from './studio'
import { firstTurn, turnBy } from './preview'
import type { V3 } from './vec3'

/**
 * Where a group is, as JSON. On the table, `q` turns it from the model's directions to the table's
 * (x right, y away from the player, z up) and `p` then moves it. In the air, groups are in their true place.
 */
export interface ShellPose {
  air: boolean
  p: V3
  q: readonly [number, number, number, number]
}

const IN_AIR: ShellPose = { air: true, p: [0, 0, 0], q: [0, 0, 0, 1] }

const SCATTER_STREAM = 1_000_003
const TABLE_FOV = 34
/** How far the view of the table leans back, so that pieces look solid. */
const LEAN = 0.3
const AIR_FOV = 28
const AIR_AWAY = 7
const DOUBLE_TAP_MS = 380
/** The zoom buttons cover this much of the bottom right corner. */
const BUTTONS = { width: 72, height: 150 }
/** The held piece is shown above a finger, which would cover it. */
const ABOVE_FINGER = 38

const vec = (v: V3) => new Vector3(v[0], v[1], v[2])
const list = (v: Vector3): V3 => [v.x, v.y, v.z]
const turnOf = ({ q }: ShellPose) => new Quaternion(q[0], q[1], q[2], q[3])

/** Turns "right, up and outwards" into the directions of a point on the model that faces `normal`. */
function facing(normal: Vector3) {
  const z = normal.clone().normalize()
  // On top of the model there is no up, so it becomes the back, and the front below.
  const up = new Vector3(0, 1, -0.35 * z.y)
  const y = up.addScaledVector(z, -up.dot(z)).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z), y, z))
}

/**
 * Pieces fit on the table when the edge they share lines up as seen from above. Each lies flat in its
 * own way, so their edges can be at different heights.
 */
export const edgesLineUp: JoinRule<ShellPose, ShellPiece> = {
  fits(a, b, tolerance, [one, two]) {
    if (a.air || b.air) return a.air && b.air
    const [qa, qb] = [turnOf(a), turnOf(b)]
    return one.shared.get(two.id)!.every((point) => {
      const p = vec(point).applyQuaternion(qa)
      const q = vec(point).applyQuaternion(qb)
      return Math.hypot(p.x + a.p[0] - q.x - b.p[0], p.y + a.p[1] - q.y - b.p[1]) <= tolerance
    })
  },
}

/** Places on the table around an empty middle, over which the model is built. */
function ring(count: number, apart: number, hole: number, aspect: number, rng: Rng): Vec[] {
  const wide = aspect < 1 ? 0.55 : 1.5
  const slots: (Vec & { reach: number })[] = []
  const extent = Math.ceil((2 * hole) / apart + Math.sqrt(count)) + 2
  for (let j = -extent; j <= extent; j++) {
    for (let i = -extent; i <= extent; i++) {
      const [x, y] = [(i + (j & 1) / 2) * apart, j * apart * 0.9]
      if (Math.hypot(x, y) < hole + apart * 0.45) continue
      slots.push({ x, y, reach: Math.max(Math.abs(x) / wide, Math.abs(y)) })
    }
  }
  slots.sort((a, b) => a.reach - b.reach)
  return shuffle(slots.slice(0, count), rng).map(({ x, y }) => ({
    x: x + (rng() - 0.5) * 0.12 * apart,
    y: y + (rng() - 0.5) * 0.12 * apart,
  }))
}

type Piece = Group<ShellPose>

interface Drag {
  pointer: number
  touch: boolean
  group: Piece
  /** The piece that was picked up. */
  piece: number
  /** From the pointer to the group, on the table. */
  grab: Vec
  origin: Vec
  at: Vec
  before: ShellPose
  moved: boolean
}

/** Pieces lie on a table, and the model is put together in the air above it. */
export function createModelGame(model: CuttableModel, layout: Layout, { host, seed, snapshot, events }: GameOptions): Game {
  const { pieces, pitch } = layout
  const renderer = createRenderer()
  renderer.shadowMap.enabled = true
  // Shadows are drawn again only when something on the table moves, not each time the model turns.
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.type = PCFShadowMap
  const canvas = renderer.domElement
  canvas.className = 'absolute inset-0 size-full touch-none select-none'
  canvas.dataset.testid = 'board'
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', 'Puzzle table. Double-tap a piece to lift it, then drag others onto it.')
  const hint = document.createElement('p')
  const coarse = matchMedia('(pointer: coarse)').matches
  hint.textContent = `${coarse ? 'Double-tap' : 'Double-click'} a piece to lift it here, then build onto it. Drag it to turn it.`
  hint.className = 'pointer-events-none absolute top-1/2 left-1/2 w-52 -translate-1/2 rounded-xl bg-raised/85 px-4 py-3 text-center text-sm text-ink shadow-md'
  host.append(canvas, hint)
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

  const surroundings = createSurroundings(renderer)
  const table = createScene(surroundings)
  const air = createScene(surroundings)
  /** Holds what is in the air. Turning the model turns this. */
  const holder = new Holder()
  air.scene.add(holder)

  // Light for the table comes from where the player's top left is.
  table.sun.position.set(-3, 4, 9)
  table.sun.castShadow = true
  table.sun.shadow.mapSize.set(2048, 2048)
  table.sun.shadow.bias = -0.002
  table.sun.shadow.normalBias = 0.01
  const floor = new Mesh(new PlaneGeometry(400, 400), new ShadowMaterial({ opacity: 0.32 }))
  floor.receiveShadow = true
  table.scene.add(floor)

  const materials = materialsOf(model)
  const meshes = buildPieces(model, layout).map((built, id) => {
    const mesh = new Mesh(pieceGeometry(built!, model), materials)
    mesh.geometry.computeBoundingSphere()
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData.id = id
    return mesh
  })
  /** Enough of each piece's corners to know how high it stands. */
  const outlines = meshes.map(({ geometry }) => {
    const { array } = geometry.getAttribute('position')
    const step = 3 * Math.max(1, Math.floor(array.length / 3 / 160))
    const points: Vector3[] = []
    for (let i = 0; i + 2 < array.length; i += step) points.push(new Vector3(array[i], array[i + 1], array[i + 2]))
    return points
  })
  /** The whole outside, never shown. It says where a pointer over the model is. */
  const { rough, positions, normals } = model.skin
  const shell = new Mesh(new BufferGeometry(), new MeshBasicMaterial())
  shell.geometry.setAttribute('position', new Float32BufferAttribute(Float32Array.from(rough.positions), 3))
  shell.geometry.setIndex(new BufferAttribute(rough.triangles, 1))
  /** Points spread over each piece's place, for telling whether it can be seen. */
  const spots = pieces.map((): { p: Vector3; n: Vector3 }[] => [])
  for (let i = 0; i < positions.length / 3; i++) {
    const p: V3 = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]
    spots[layout.pieceAt(p)].push({ p: vec(p), n: new Vector3(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]) })
  }
  const samples = spots.map((all) => all.filter((_, i) => i % Math.max(1, Math.floor(all.length / 40)) === 0))

  /** How a group lies on the table: outside up, with the model's top away from the player. `at` is where the point `of` goes. */
  function rest(ids: readonly number[], of: Vector3, at: Vec): ShellPose {
    const normal = ids.reduce((sum, id) => sum.add(vec(pieces[id].normal)), new Vector3())
    // Something that faces every way, such as an almost finished model, lies with its front up.
    if (normal.length() < 0.3 * ids.length) normal.set(0, 0, 1)
    const q = facing(normal).invert()
    let low = Infinity
    const point = new Vector3()
    for (const id of ids) for (const p of outlines[id]) low = Math.min(low, point.copy(p).applyQuaternion(q).z)
    const moved = of.clone().applyQuaternion(q)
    return { air: false, p: [at.x - moved.x, at.y - moved.y, -low], q: [q.x, q.y, q.z, q.w] }
  }
  const centreOf = (id: number) => vec(pieces[id].centre)
  const onTable = (point: Vector3, pose: ShellPose) => point.applyQuaternion(turnOf(pose)).add(vec(pose.p))
  const middleOf = (ids: readonly number[]) => ids.reduce((sum, id) => sum.addScaledVector(centreOf(id), 1 / ids.length), new Vector3())

  let size = { width: host.clientWidth || 1, height: host.clientHeight || 1 }
  const apart = 1.32 * pitch
  /** Large enough for the model to float in front of, without hiding the pieces around it. */
  const hole = Math.max(1.05 * model.radius, Math.sqrt((pieces.length * apart * apart * 0.42) / Math.PI))
  const saved = snapshot && Assembly.restore<ShellPose, ShellPiece>(pieces, edgesLineUp, snapshot)
  const start = () => {
    const slots = ring(pieces.length, apart, hole, size.width / size.height, deriveRng(seed, SCATTER_STREAM))
    return pieces.map(({ id }) => rest([id], centreOf(id), slots[id]))
  }
  const assembly = saved || Assembly.fromPoses<ShellPose, ShellPiece>(pieces, edgesLineUp, start())

  /** How the model in the air is turned. */
  const spin = new Quaternion()
  const wantedSpin = new Quaternion()
  if (saved && Array.isArray(snapshot!.spin) && snapshot!.spin.length === 4) wantedSpin.fromArray(snapshot!.spin as number[]).normalize()
  spin.copy(wantedSpin)

  const tableCamera = new PerspectiveCamera(TABLE_FOV, 1, 0.1, 400)
  const airCamera = new PerspectiveCamera(AIR_FOV, 1, 1, 30)
  airCamera.position.set(0, 0, AIR_AWAY)
  const middle = { x: 0, y: 0 }
  let away = 10
  let closest = 1
  let furthest = 60
  /** How large the model in the air is on screen, as a share of the shorter side. */
  let airShare = 0.3
  let airZoom = 1

  const airRadius = () => airShare * airZoom * Math.min(size.width, size.height)
  const airFocal = () => size.height / 2 / Math.tan((AIR_FOV * Math.PI) / 360)
  const airScale = () => (airRadius() * AIR_AWAY) / (airFocal() * model.radius)

  function aim() {
    tableCamera.aspect = airCamera.aspect = size.width / size.height
    tableCamera.position.set(middle.x, middle.y - away * Math.sin(LEAN), away * Math.cos(LEAN))
    tableCamera.up.set(0, 1, 0)
    tableCamera.lookAt(middle.x, middle.y, 0)
    tableCamera.near = away * 0.05
    tableCamera.far = away * 4
    for (const c of [tableCamera, airCamera]) {
      c.updateProjectionMatrix()
      c.updateMatrixWorld()
    }
    const sun = table.sun
    sun.position.set(middle.x - 3, middle.y + 4, 9)
    sun.target.position.set(middle.x, middle.y, 0)
    const reach = Math.min(18, away * 0.75)
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: 30 })
    sun.shadow.camera.updateProjectionMatrix()
    renderer.shadowMap.needsUpdate = true
    holder.scale.setScalar(airScale())
  }

  /** A soft shadow under the model, which makes it float. */
  const blot = document.createElement('canvas')
  blot.width = blot.height = 128
  const ink = blot.getContext('2d')!
  const fade = ink.createRadialGradient(64, 64, 8, 64, 64, 64)
  fade.addColorStop(0, 'rgba(0,0,0,0.3)')
  fade.addColorStop(1, 'rgba(0,0,0,0)')
  ink.fillStyle = fade
  ink.fillRect(0, 0, 128, 128)
  const shade = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: new CanvasTexture(blot), transparent: true, depthWrite: false, toneMapped: false }))
  shade.renderOrder = -1
  air.scene.add(shade)

  const airGroup = () => assembly.groups.find((g) => g.pose.air) ?? null
  let drag: Drag | null = null
  /** Where the held group is shown in the air: its turn and place in the model's own directions. */
  let hover: { p: Vector3; q: Quaternion } | null = null
  const pointers = new Map<number, Vec>()
  let turning: number | null = null
  let lastTap: { group: Piece; time: number; at: Vec } | null = null
  let frame = 0
  let lastFrame = 0

  const ray = new Raycaster()
  const flat = new Plane(new Vector3(0, 0, 1), 0)
  const toNdc = ({ x, y }: Vec) => new Vector2((x / size.width) * 2 - 1, 1 - (y / size.height) * 2)
  const toScreen = (p: Vector3, camera: PerspectiveCamera): Vec => {
    const q = p.project(camera)
    return { x: ((q.x + 1) / 2) * size.width, y: ((1 - q.y) / 2) * size.height }
  }
  function toTable(at: Vec): Vec {
    ray.setFromCamera(toNdc(at), tableCamera)
    const p = ray.ray.intersectPlane(flat, new Vector3())
    return p ? { x: p.x, y: p.y } : { ...middle }
  }
  /** A point on screen, in the model's directions, level with its middle. */
  function toAir({ x, y }: Vec) {
    const k = AIR_AWAY / airFocal() / airScale()
    return new Vector3((x - size.width / 2) * k, -(y - size.height / 2) * k, 0).applyQuaternion(spin.clone().invert())
  }
  const overAir = ({ x, y }: Vec) => Math.hypot(x - size.width / 2, y - size.height / 2) < airRadius() * 1.05

  const invalidate = () => {
    frame ||= requestAnimationFrame(draw)
  }

  function targetOf(group: Piece): { inAir: boolean; p: Vector3; q: Quaternion } {
    if (drag?.group === group && hover) return { inAir: true, ...hover }
    const p = vec(group.pose.p)
    if (drag?.group === group && drag.moved && !group.pose.air) p.z += 0.35 * pitch
    return { inAir: group.pose.air, p, q: turnOf(group.pose) }
  }

  /** Moves a mesh between the table and the air without it seeming to jump. */
  function moveOver(mesh: Mesh, inAir: boolean) {
    const centre = centreOf(mesh.userData.id)
    const now = centre.clone().applyQuaternion(mesh.quaternion).add(mesh.position)
    if (inAir) {
      // The table is seen from above and the air from the front, so "up" there is "towards the player" here.
      const place = toAir(toScreen(now, tableCamera))
      mesh.quaternion.premultiply(spin.clone().invert())
      mesh.position.copy(place).sub(centre.applyQuaternion(mesh.quaternion))
    } else {
      const { x, y } = toTable(toScreen(holder.localToWorld(now), airCamera))
      mesh.quaternion.premultiply(spin)
      mesh.position.set(x, y, pitch).sub(centre.applyQuaternion(mesh.quaternion))
    }
  }

  function draw(now: number) {
    frame = 0
    const passed = Math.min(50, now - lastFrame || 16)
    lastFrame = now
    let moving = false
    const step = (time: number) => (reducedMotion || !lastFrame ? 1 : 1 - Math.exp(-passed / time))

    if (spin.angleTo(wantedSpin) > 0.002) {
      spin.slerp(wantedSpin, step(90))
      moving = true
    } else spin.copy(wantedSpin)
    holder.quaternion.copy(spin)
    holder.updateMatrixWorld()

    for (const group of assembly.groups) {
      const { inAir, p, q } = targetOf(group)
      const pace = step(drag?.group === group ? 28 : 75)
      for (const id of group.pieces) {
        const mesh = meshes[id]
        const parent = inAir ? holder : table.scene
        if (mesh.parent !== parent) {
          const first = !mesh.parent
          if (first) {
            mesh.position.copy(p)
            mesh.quaternion.copy(q)
          } else moveOver(mesh, inAir)
          parent.add(mesh)
          renderer.shadowMap.needsUpdate = true
        }
        if (!inAir && !(mesh.position.equals(p) && mesh.quaternion.equals(q))) renderer.shadowMap.needsUpdate = true
        // A held group follows the pointer exactly, but turns gently.
        if (drag?.group === group && !inAir) mesh.position.copy(p)
        else mesh.position.lerp(p, pace)
        mesh.quaternion.slerp(q, pace)
        if (mesh.position.distanceTo(p) > 0.002 || mesh.quaternion.angleTo(q) > 0.003) moving = true
        else {
          mesh.position.copy(p)
          mesh.quaternion.copy(q)
        }
      }
    }

    const own = airGroup()
    hint.hidden = own !== null || assembly.isComplete
    shade.visible = own !== null
    const s = airScale() * model.radius
    // It grows with what has been built.
    const share = own ? 0.45 + 0.55 * Math.sqrt(own.pieces.length / pieces.length) : 0
    shade.position.set(0, -0.3 * s, -1.2 * s)
    shade.scale.set(3 * s * share, 2.4 * s * share, 1)

    renderer.clear()
    renderer.render(table.scene, tableCamera)
    renderer.clearDepth()
    renderer.render(air.scene, airCamera)
    if (moving) invalidate()
  }

  function pick(at: Vec, touch: boolean): { group: Piece; piece: number } | null {
    for (const [root, camera] of [[holder, airCamera], [table.scene, tableCamera]] as const) {
      ray.setFromCamera(toNdc(at), camera)
      const hit = ray.intersectObjects(root.children.filter((c) => c.userData.id !== undefined), false)[0]
      if (hit) return { group: assembly.groupContaining(hit.object.userData.id), piece: hit.object.userData.id }
    }
    if (!touch) return null
    // A fingertip is wider than a point.
    let best: { id: number; far: number } | null = null
    for (const { id } of pieces) {
      const group = assembly.groupContaining(id)
      if (group.pose.air) continue
      const p = toScreen(onTable(centreOf(id), group.pose), tableCamera)
      const far = Math.hypot(p.x - at.x, p.y - at.y)
      if (far < 26 && far < (best?.far ?? Infinity)) best = { id, far }
    }
    return best && { group: assembly.groupContaining(best.id), piece: best.id }
  }

  /** The point of the model under the pointer, whether or not there is a piece yet. */
  function pointOnModel(at: Vec) {
    ray.setFromCamera(toNdc(at), airCamera)
    const { origin, direction } = ray.ray
    holder.updateMatrixWorld()
    const inside = new Matrix4().copy(holder.matrixWorld).invert()
    const local = new Raycaster(origin.clone().applyMatrix4(inside), direction.clone().transformDirection(inside))
    return local.intersectObject(shell, false)[0] ?? null
  }

  /** Where a held piece is shown: on the surface under the pointer and tilted like it, or facing the player beside it. */
  function hoverAt(at: Vec, piece: number) {
    const hit = pointOnModel(at)
    const back = spin.clone().invert()
    const place = hit ? hit.point : toAir(at)
    const outwards = hit ? hit.face!.normal.clone() : new Vector3(0, 0, 1).applyQuaternion(back)
    if (hit) {
      // The surface's own directions change suddenly from triangle to triangle. The skin's don't.
      const v = model.find(list(place))
      if (v !== null) outwards.set(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2])
    }
    const q = facing(outwards).multiply(facing(vec(pieces[piece].normal)).invert())
    const p = place.clone().addScaledVector(outwards, 0.22 * pitch).sub(centreOf(piece).applyQuaternion(q))
    return { p, q }
  }

  /** Whether the pointer is on the place where a piece belongs, and that place can be seen from outside. */
  function onItsSpot(at: Vec, piece: number, build: Piece) {
    const eye = holder.worldToLocal(airCamera.position.clone())
    const placed = build.pieces.map((id) => meshes[id])
    const still = placed.map(({ geometry }) => new Mesh(geometry, materials))
    return samples[piece].some(({ p, n }) => {
      const towards = eye.clone().sub(p)
      const distance = towards.length()
      towards.divideScalar(distance)
      if (n.dot(towards) < 0.06) return false
      const shown = toScreen(holder.localToWorld(p.clone()), airCamera)
      if (Math.hypot(shown.x - at.x, shown.y - at.y) > (0.2 * pitch * airRadius()) / model.radius) return false
      // Anything in front of it hides it. What touches it doesn't.
      return !new Raycaster(p.clone().addScaledVector(n, 0.05 * pitch), towards, 0.12 * pitch, distance).intersectObjects(still, false).length
    })
  }

  /** Lies on top of whatever is already there, instead of through it. */
  function stack(group: Piece) {
    const own = group.pieces.map((id) => onTable(centreOf(id), group.pose))
    let height = 0
    for (const other of assembly.groups) {
      if (other === group || other.pose.air) continue
      for (const id of other.pieces) {
        const c = onTable(centreOf(id), other.pose)
        if (own.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < 0.72 * pitch)) height = Math.max(height, c.z + 0.05 * pitch)
      }
    }
    if (height) group.pose = { ...group.pose, p: [group.pose.p[0], group.pose.p[1], group.pose.p[2] + height] }
  }

  /** Where there is room for something that comes down from the air. */
  function freePlace(): Vec {
    const taken = assembly.groups.filter((g) => !g.pose.air).flatMap((g) => g.pieces.map((id) => onTable(centreOf(id), g.pose)))
    const places = [{ x: 0, y: 0 }, ...ring(60, apart, 0, size.width / size.height, () => 0.5)]
    const room = (p: Vec) => Math.min(3 * apart, ...taken.map((t) => Math.hypot(t.x - p.x, t.y - p.y)))
    return places.reduce((best, p) => (room(p) > room(best) ? p : best))
  }

  function lower(group: Piece, at: Vec) {
    group.pose = rest(group.pieces, middleOf(group.pieces), at)
  }

  function lift(group: Piece) {
    const vacated = onTable(middleOf(group.pieces), group.pose)
    const before = airGroup()
    if (before) lower(before, vacated)
    group.pose = IN_AIR
    const normal = group.pieces.reduce((sum, id) => sum.add(vec(pieces[id].normal)), new Vector3())
    if (normal.length() < 0.3 * group.pieces.length) normal.set(0, 0, 1)
    wantedSpin.copy(facing(normal).invert())
  }

  function finish() {
    const group = assembly.groups[0]
    if (!group.pose.air) lift(group)
    wantedSpin.copy(firstTurn())
    fit()
    events.onComplete()
  }

  /** After pieces join on the table, the larger group settles into a new balance. */
  function joined(group: Piece, added: readonly number[]) {
    if (!added.length) return false
    if (!group.pose.air) {
      const of = middleOf(group.pieces)
      group.pose = rest(group.pieces, of, onTable(of.clone(), group.pose))
    }
    events.onJoin()
    return true
  }

  function drop(cancelled = false) {
    if (!drag) return
    const { group, piece, at, before, moved } = drag
    const build = airGroup()
    const wasOver = hover !== null
    const touchesBuild = build && group.pieces.some((id) => pieces[id].neighbours.some((n) => assembly.groupContaining(n) === build))
    const fits = !cancelled && wasOver && touchesBuild && onItsSpot(at, piece, build)
    drag = null
    hover = null
    invalidate()
    if (!moved) return
    let added: number[] = []
    if (fits) {
      group.pose = IN_AIR
      added = assembly.settle(group, 0)
    } else if (wasOver) {
      group.pose = before
    } else {
      const reach = Math.min(0.26, Math.max(0.13, (12 * away) / (size.height * pitch))) * pitch
      added = assembly.settle(group, reach)
      if (!added.length) stack(group)
    }
    const any = joined(group, added)
    events.onChange()
    if (any && assembly.isComplete) finish()
  }

  function toggle(group: Piece) {
    if (assembly.isComplete) return
    events.onMove()
    if (group.pose.air) lower(group, freePlace())
    else lift(group)
    events.onChange()
    invalidate()
  }

  function zoomTable(anchor: Vec, factor: number) {
    const before = toTable(anchor)
    away = Math.min(furthest, Math.max(closest, away / factor))
    aim()
    const after = toTable(anchor)
    middle.x += before.x - after.x
    middle.y += before.y - after.y
    aim()
    invalidate()
  }
  function zoomAir(factor: number) {
    airZoom = Math.min(3.5, Math.max(0.5, airZoom * factor))
    aim()
    invalidate()
  }
  const zoomAt = (at: Vec, factor: number) => (assembly.isComplete || (airGroup() && overAir(at)) ? zoomAir(factor) : zoomTable(at, factor))

  function fit() {
    airZoom = 1
    middle.x = middle.y = 0
    let [w, h] = [hole, hole]
    for (const group of assembly.groups) {
      if (group.pose.air) continue
      for (const id of group.pieces) {
        const p = onTable(centreOf(id), group.pose)
        w = Math.max(w, Math.abs(p.x) + 0.75 * pitch)
        h = Math.max(h, Math.abs(p.y) + 0.75 * pitch)
      }
    }
    const half = Math.tan((TABLE_FOV * Math.PI) / 360)
    // The near side of the table looks larger, so it needs a little more room.
    away = Math.max(h / half, w / (half * (size.width / size.height))) * 1.06 + h * Math.sin(LEAN)
    closest = 2.2 * pitch
    // Zooming out moves everything towards the middle, and so out from under the buttons.
    const covered = () => {
      aim()
      return assembly.groups.some(
        (group) =>
          !group.pose.air &&
          group.pieces.some((id) => {
            const at = toScreen(onTable(centreOf(id), group.pose), tableCamera)
            return at.x > size.width - BUTTONS.width && at.y > size.height - BUTTONS.height
          }),
      )
    }
    for (let tries = 0; tries < 15 && covered(); tries++) away *= 1.04
    furthest = away * 2.5
    const perUnit = size.height / 2 / half / away
    airShare = assembly.isComplete ? 0.44 : Math.min(0.4, (0.94 * hole * perUnit) / Math.min(size.width, size.height))
    aim()
    invalidate()
  }

  const local = (e: MouseEvent): Vec => {
    const r = canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function onPointerDown(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button === 2) return
    const at = local(e)
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, at)
    if (pointers.size > 1) {
      drop(true)
      return
    }
    const touch = e.pointerType !== 'mouse'
    const hit = e.button === 1 ? null : pick(at, touch)
    canvas.style.cursor = 'grabbing'
    if (hit?.group.pose.air || (!hit && airGroup() && overAir(at))) {
      turning = e.pointerId
      wantedSpin.copy(spin)
    }
    if (!hit) return
    const { group, piece } = hit
    const world = toTable(at)
    const [x, y] = group.pose.p
    drag = { pointer: e.pointerId, touch, group, piece, grab: { x: x - world.x, y: y - world.y }, origin: at, at, before: group.pose, moved: false }
  }

  function onPointerMove(e: PointerEvent) {
    const at = local(e)
    const previous = pointers.get(e.pointerId)
    if (!previous) {
      if (e.pointerType === 'mouse') canvas.style.cursor = pick(at, false) ? 'grab' : 'default'
      return
    }
    pointers.set(e.pointerId, at)
    const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1]
    if (other) {
      const mid = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 }
      const [before, after] = [Math.hypot(previous.x - other.x, previous.y - other.y), Math.hypot(at.x - other.x, at.y - other.y)]
      if (before > 0) zoomAt(mid, after / before)
      if (!(airGroup() && overAir(mid))) pan(previous, at, 0.5)
      return
    }

    if (drag && !drag.moved) {
      if (Math.hypot(at.x - drag.origin.x, at.y - drag.origin.y) < (drag.touch ? 6 : 3)) return
      drag.moved = true
      if (!drag.group.pose.air) {
        assembly.raise(drag.group)
        events.onMove()
      }
    }
    if (turning === e.pointerId) {
      const k = 1 / airRadius()
      turnBy(wantedSpin, (at.x - previous.x) * k, (at.y - previous.y) * k)
      spin.copy(wantedSpin)
      invalidate()
      return
    }
    if (!drag) {
      pan(previous, at, 1)
      return
    }
    const shown = drag.touch ? { x: at.x, y: at.y - ABOVE_FINGER } : at
    drag.at = shown
    const { group, grab } = drag
    hover = airGroup() && overAir(shown) ? hoverAt(shown, drag.piece) : null
    const world = toTable(at)
    const flatPose = rest(group.pieces, new Vector3(), { x: 0, y: 0 })
    group.pose = { ...flatPose, p: [world.x + grab.x, world.y + grab.y, flatPose.p[2]] }
    invalidate()
  }

  function pan(from: Vec, to: Vec, share: number) {
    if (assembly.isComplete) return
    const [a, b] = [toTable(from), toTable(to)]
    middle.x += (a.x - b.x) * share
    middle.y += (a.y - b.y) * share
    aim()
    invalidate()
  }

  function onPointerEnd(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return
    canvas.style.cursor = 'default'
    const tapped = drag?.pointer === e.pointerId && !drag.moved && e.type === 'pointerup' ? drag : null
    if (turning === e.pointerId) {
      turning = null
      if (drag?.moved) events.onChange()
      drag = null
    } else if (drag?.pointer === e.pointerId) drop(e.type === 'pointercancel')
    drag = null
    if (!tapped) {
      lastTap = null
      return
    }
    const { group, origin } = tapped
    const now = performance.now()
    const twice = lastTap?.group === group && now - lastTap.time < DOUBLE_TAP_MS && Math.hypot(origin.x - lastTap.at.x, origin.y - lastTap.at.y) < 30
    lastTap = twice ? null : { group, time: now, at: origin }
    if (twice) toggle(group)
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault()
    const pixels = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 32 : e.deltaY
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
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1))
    renderer.setSize(size.width, size.height, false)
    aim()
    if (frame) cancelAnimationFrame(frame)
    draw(performance.now())
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  fit()
  resize()

  if (import.meta.env.DEV) {
    // Lets the browser tests drive real pointer input without guessing positions.
    const onPage = ({ x, y }: Vec) => {
      const r = canvas.getBoundingClientRect()
      return { x: x + r.left, y: y + r.top }
    }
    Object.assign(window, {
      __jigsaw: {
        pieces: pieces.length,
        neighbours: (id: number) => pieces[id].neighbours,
        inAir: () => airGroup()?.pieces ?? [],
        together: (id: number) => assembly.groupContaining(id).pieces,
        still: () => frame === 0,
        /** The middle of a piece on screen, wherever it is. */
        point: (id: number) => {
          const { pose } = assembly.groupContaining(id)
          if (pose.air) return onPage(toScreen(holder.localToWorld(centreOf(id)), airCamera))
          return onPage(toScreen(onTable(centreOf(id), pose), tableCamera))
        },
        /** Somewhere the piece can be picked up, or null when something covers it. */
        handle: (id: number) => {
          const { pose } = assembly.groupContaining(id)
          for (const { p } of samples[id]) {
            const at = pose.air ? toScreen(holder.localToWorld(p.clone()), airCamera) : toScreen(onTable(p.clone(), pose), tableCamera)
            const page = onPage(at)
            // Buttons lie over the table too.
            if (document.elementFromPoint(page.x, page.y) === canvas && pick(at, false)?.piece === id) return page
          }
          return null
        },
        /** Somewhere the piece can be dropped into place, or null when its spot is out of sight. */
        landing: (id: number) => {
          const build = airGroup()
          for (const { p } of samples[id]) {
            const at = toScreen(holder.localToWorld(p.clone()), airCamera)
            if (build && onItsSpot(at, id, build)) return onPage(at)
          }
          return null
        },
        /** How far to drag a piece so that it meets another on the table, or null when their edge is too curved for that. */
        meeting: (id: number, anchor: number) => {
          const [a, b] = [id, anchor].map((i) => assembly.groupContaining(i).pose)
          const [one, two] = [pieces[id], pieces[anchor]]
          const gaps = one.shared.get(anchor)!.map((s) => onTable(vec(s), b).sub(onTable(vec(s), a)))
          const move = gaps.reduce((sum, g) => sum.addScaledVector(g, 1 / gaps.length), new Vector3())
          const moved: ShellPose = { ...a, p: [a.p[0] + move.x, a.p[1] + move.y, a.p[2]] }
          if (!edgesLineUp.fits(moved, b, 0.13 * pitch, [one, two])) return null
          const c = onTable(centreOf(id), a)
          const from = toScreen(new Vector3(c.x, c.y, 0), tableCamera)
          const to = toScreen(new Vector3(c.x + move.x, c.y + move.y, 0), tableCamera)
          return { x: to.x - from.x, y: to.y - from.y }
        },
        /** Where a piece belongs in the air, and which way that faces: `z` is towards the player. */
        spot: (id: number) => {
          const n = vec(pieces[id].normal).applyQuaternion(spin)
          return { ...onPage(toScreen(holder.localToWorld(centreOf(id)), airCamera)), facing: list(n), radius: airRadius() }
        },
        triangles: () => meshes.reduce((sum, m) => sum + m.geometry.getAttribute('position').count / 3, 0),
      },
    })
  }

  return {
    get progress() {
      return assembly.progress
    },
    snapshot: () => ({ ...assembly.snapshot(), spin: wantedSpin.toArray() }),
    zoomBy: (factor) => (assembly.isComplete ? zoomAir(factor) : zoomTable({ x: size.width / 2, y: size.height / 2 }, factor)),
    fit,
    // None of today's options apply to this style.
    setOptions() {},
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      for (const mesh of [...meshes, shell, floor, shade]) mesh.geometry.dispose()
      surroundings.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
      hint.remove()
    },
  }
}
