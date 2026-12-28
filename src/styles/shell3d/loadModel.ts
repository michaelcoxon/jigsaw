import { LoadingManager, Matrix3, Mesh, MeshStandardMaterial, type Material, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ShownError } from '../../core/errors'
import type { Surface } from './slice'

/** A model, sized so that its longest side is 2 and moved to the middle of space. */
export interface LoadedModel {
  surfaces: readonly Surface[]
  /** One for each surface. */
  materials: readonly Material[]
  /** Distance from the middle to the furthest point. */
  radius: number
  dispose(): void
}

const MAX_TRIANGLES = 400_000
const elsewhere = () => new ShownError('Parts of this model are in other files. Export it as a single .glb file, then try again.')
const compressed = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression', 'KHR_texture_basisu']

/** Checks what the file asks for before anything is loaded, because models come from strangers. */
function check(bytes: ArrayBuffer) {
  const damaged = new ShownError('This model is damaged or isn’t a .glb file. Try exporting it again.')
  const view = new DataView(bytes)
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) throw damaged
  const size = view.getUint32(12, true)
  if (20 + size > bytes.byteLength || view.getUint32(16, true) !== 0x4e4f534a) throw damaged
  // Three.js reads the last description in a file, so a second one could hide things from these checks.
  for (let at = 20 + size; at + 8 <= bytes.byteLength; at += 8 + view.getUint32(at, true)) {
    if (view.getUint32(at + 4, true) === 0x4e4f534a) throw damaged
  }
  let content: { extensionsUsed?: unknown; images?: unknown; buffers?: unknown }
  try {
    content = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, size)))
  } catch {
    throw damaged
  }
  if (!content || [content.images, content.buffers].some((list) => list !== undefined && !Array.isArray(list))) throw damaged
  const used = Array.isArray(content.extensionsUsed) ? content.extensionsUsed : []
  if (compressed.some((name) => used.includes(name))) {
    throw new ShownError('This model is compressed, which isn’t supported yet. Export it without compression, then try again.')
  }
  // Loading these would contact whatever address the file names.
  const parts = [content.images, content.buffers].flatMap((list) => (Array.isArray(list) ? (list as { uri?: unknown }[]) : []))
  if (parts.some((p) => p?.uri !== undefined && !String(p.uri).startsWith('data:'))) {
    throw elsewhere()
  }
}

interface Gathered {
  material: Material
  positions: number[]
  normals: number[]
  uvs: number[] | null
  colors: number[] | null
}

/** Opens a .glb as plain triangles. Animations are ignored, so the model keeps its first pose. */
export async function loadModel(blob: Blob): Promise<LoadedModel> {
  const bytes = await blob.arrayBuffer()
  check(bytes)
  // Whatever the checks miss is stopped here, where every address is about to be fetched.
  let blocked = false
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (/^(data|blob):/i.test(url)) return url
    blocked = true
    return 'data:,'
  })
  const { scene } = await new GLTFLoader(manager).parseAsync(bytes, '').catch((error: unknown) => {
    if (blocked) throw elsewhere()
    console.error(error)
    throw new ShownError('This model couldn’t be opened. Try exporting it again.')
  })
  if (blocked) throw elsewhere()
  scene.updateMatrixWorld(true)

  const found = new Map<string, Gathered>()
  let count = 0
  scene.traverse((item) => {
    if (!(item instanceof Mesh)) return
    const { geometry } = item as Mesh
    const { position, normal, uv, color, tangent } = geometry.attributes
    if (!position) return
    const corners = geometry.index?.count ?? position.count
    count += corners / 3
    if (count > MAX_TRIANGLES) throw new ShownError('This model is too detailed for a puzzle. Try one with fewer than 400,000 triangles.')

    const material: Material = Array.isArray(item.material) ? item.material[0] : item.material
    const key = `${material.uuid} ${Boolean(uv)} ${Boolean(color)} ${Boolean(tangent)}`
    if (!found.has(key)) {
      const own = material.clone()
      // The cut pieces have no tangents. Without them, Three.js reads these pictures the other way up.
      if (tangent && own instanceof MeshStandardMaterial) own.normalScale.y *= -1
      found.set(key, { material: own, positions: [], normals: [], uvs: uv ? [] : null, colors: color ? [] : null })
    }
    const out = found.get(key)!
    const turn = new Matrix3().getNormalMatrix(item.matrixWorld)
    const mirrored = item.matrixWorld.determinant() < 0
    const posed = 'isSkinnedMesh' in item || geometry.morphAttributes.position
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
    const n = new Vector3()
    for (let t = 0; t + 2 < corners; t += 3) {
      const order = (mirrored ? [t, t + 2, t + 1] : [t, t + 1, t + 2]).map((i) => geometry.index?.getX(i) ?? i)
      ;[a, b, c].forEach((v, k) => (item as Mesh).getVertexPosition(order[k], v).applyMatrix4(item.matrixWorld))
      if (![a, b, c].every((v) => Number.isFinite(v.x + v.y + v.z))) continue
      const flat = b.clone().sub(a).cross(c.clone().sub(a))
      // Triangles without a size can't be seen or cut.
      if (flat.lengthSq() < 1e-24) continue
      flat.normalize()
      ;[a, b, c].forEach((v, k) => {
        out.positions.push(v.x, v.y, v.z)
        // A pose bends the surface, so its stored directions no longer fit.
        if (normal && !posed) n.fromBufferAttribute(normal, order[k]).applyMatrix3(turn).normalize()
        else n.copy(flat)
        out.normals.push(n.x, n.y, n.z)
        out.uvs?.push(uv.getX(order[k]), uv.getY(order[k]))
        out.colors?.push(color.getX(order[k]), color.getY(order[k]), color.getZ(order[k]), color.itemSize > 3 ? color.getW(order[k]) : 1)
      })
    }
  })
  const parts = [...found.values()].filter((p) => p.positions.length)
  if (!parts.length) throw new ShownError('There is nothing to cut in this model. It has no surfaces.')

  const low = [Infinity, Infinity, Infinity]
  const high = [-Infinity, -Infinity, -Infinity]
  for (const { positions } of parts) {
    positions.forEach((v, i) => {
      low[i % 3] = Math.min(low[i % 3], v)
      high[i % 3] = Math.max(high[i % 3], v)
    })
  }
  const size = 2 / Math.max(...high.map((v, k) => v - low[k]))
  let radius = 0
  const surfaces = parts.map(({ positions, normals, uvs, colors }): Surface => {
    const moved = positions.map((v, i) => (v - (low[i % 3] + high[i % 3]) / 2) * size)
    for (let i = 0; i < moved.length; i += 3) radius = Math.max(radius, Math.hypot(moved[i], moved[i + 1], moved[i + 2]))
    return {
      positions: Float32Array.from(moved),
      normals: Float32Array.from(normals),
      uvs: uvs && Float32Array.from(uvs),
      colors: colors && Float32Array.from(colors),
    }
  })
  const materials = parts.map((p) => p.material)
  return {
    surfaces,
    materials,
    radius,
    dispose() {
      for (const material of materials) {
        for (const value of Object.values(material)) if (value && typeof value === 'object' && 'isTexture' in value) value.dispose()
        material.dispose()
      }
    },
  }
}
