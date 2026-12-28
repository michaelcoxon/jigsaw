/** Simple models made in code, so that no model files are needed. */

type P = [number, number, number]

/** An egg-shaped surface as separate triangles. With `open`, its bottom is missing, like a helmet's. */
export function ballCorners(steps = 24, open = false): number[] {
  const out: number[] = []
  const at = (i: number, j: number): P => {
    const down = (Math.PI * j) / steps
    const round = (2 * Math.PI * i) / (2 * steps)
    return [Math.sin(down) * Math.sin(round), 0.85 * Math.cos(down), 0.9 * Math.sin(down) * Math.cos(round)]
  }
  for (let j = 0; j < (open ? Math.round(steps * 0.7) : steps); j++) {
    for (let i = 0; i < 2 * steps; i++) {
      const [a, b, c, d] = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)]
      if (j > 0) out.push(...a, ...b, ...d)
      if (j < steps - 1) out.push(...d, ...b, ...c)
    }
  }
  return out
}

/** Two closed hoses side by side, with a narrow gap between them. */
export const hoses = { radius: 0.09, apart: 0.3, half: 1 }
export function hoseCorners(): number[] {
  const out: number[] = []
  const [round, long] = [16, 24]
  for (const middle of [-hoses.apart / 2, hoses.apart / 2]) {
    const at = (i: number, j: number, r = hoses.radius): P => {
      const a = (2 * Math.PI * i) / round
      return [middle + r * Math.cos(a), hoses.half * ((2 * j) / long - 1), r * Math.sin(a)]
    }
    for (let i = 0; i < round; i++) {
      for (let j = 0; j < long; j++) out.push(...at(i, j), ...at(i, j + 1), ...at(i + 1, j), ...at(i + 1, j), ...at(i, j + 1), ...at(i + 1, j + 1))
      out.push(...at(i, 0), ...at(i + 1, 0), ...at(0, 0, 0), ...at(i + 1, long), ...at(i, long), ...at(0, long, 0))
    }
  }
  return out
}

/** A .glb with this content and data. */
export function glb(content: object, data: Uint8Array = new Uint8Array()): Buffer {
  const text = Buffer.from(JSON.stringify(content))
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
  const bin = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)])
  const block = (type: number, body: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32LE(body.length, 0)
    head.writeUInt32LE(type, 4)
    return Buffer.concat([head, body])
  }
  const blocks = Buffer.concat([block(0x4e4f534a, json), ...(bin.length ? [block(0x004e4942, bin)] : [])])
  const head = Buffer.alloc(12)
  head.writeUInt32LE(0x46546c67, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(12 + blocks.length, 8)
  return Buffer.concat([head, blocks])
}

/** A coloured ball as a .glb. */
export function ballGlb(changes: object = {}): Buffer {
  const corners = Float32Array.from(ballCorners(16))
  const colors = corners.map((v) => 0.5 + v / 2.2)
  const count = corners.length / 3
  const min = [0, 1, 2].map((k) => Math.min(...corners.filter((_, i) => i % 3 === k)))
  const max = [0, 1, 2].map((k) => Math.max(...corners.filter((_, i) => i % 3 === k)))
  return glb(
    {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 } }] }],
      accessors: [
        { bufferView: 0, componentType: 5126, count, type: 'VEC3', min, max },
        { bufferView: 1, componentType: 5126, count, type: 'VEC3' },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: corners.byteLength },
        { buffer: 0, byteOffset: corners.byteLength, byteLength: colors.byteLength },
      ],
      buffers: [{ byteLength: corners.byteLength + colors.byteLength }],
      ...changes,
    },
    Buffer.concat([Buffer.from(corners.buffer), Buffer.from(colors.buffer)]),
  )
}
