import type { SourceFacts } from '../core/contracts'

/** Hides text inside a player's file, which stays an ordinary file for other programs. */
export interface Container {
  mime: string
  embed(source: Uint8Array<ArrayBuffer>, text: string): BlobPart[]
  /** The text, the file as it was without it, and what the file says about itself. Throws when the structure doesn't add up. */
  extract(file: Uint8Array<ArrayBuffer>): { text: string; source: Blob; facts: SourceFacts }
}

/** APP15: free for any application to use. */
const OUR_MARKER = 0xef
const SIGNATURE = 'jigsaw-puzzle\0'

interface Segment {
  marker: number
  /** Where the marker starts, and where the next one does. */
  start: number
  end: number
}

/** The blocks before the picture data. Throws when the structure doesn't add up. */
function segmentsOf(bytes: Uint8Array): Segment[] {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('Not a JPEG')
  const segments: Segment[] = []
  let at = 2
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]
    // Start of scan: only picture data follows.
    if (marker === 0xda) return segments
    const end = at + 2 + ((bytes[at + 2] << 8) | bytes[at + 3])
    if (end < at + 4 || end > bytes.length) break
    segments.push({ marker, start: at, end })
    at = end
  }
  throw new Error('JPEG ends early')
}

const bodyOf = (bytes: Uint8Array, { start, end }: Segment) => bytes.subarray(start + 4, end)

/** Reads the size from the frame header, so a huge picture is refused before it is opened. */
function sizeOf(bytes: Uint8Array, segments: readonly Segment[]) {
  const frame = segments.find(({ marker: m }) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
  if (!frame || frame.end - frame.start < 9) throw new Error('No frame header')
  const b = bodyOf(bytes, frame)
  return { width: (b[3] << 8) | b[4], height: (b[1] << 8) | b[2] }
}

/** A JPEG with one more block, which picture viewers skip. The picture itself is never recompressed. */
export const jpegContainer: Container = {
  mime: 'image/jpeg',

  embed(bytes, text) {
    const body = new TextEncoder().encode(SIGNATURE + text)
    const length = body.length + 2
    if (length > 0xffff) throw new Error('Puzzle data is too large for one block')
    const block = new Uint8Array([0xff, OUR_MARKER, length >> 8, length & 0xff, ...body])
    // The standard wants the JFIF block, when there is one, to stay first.
    const first = segmentsOf(bytes)[0]
    const at = first?.marker === 0xe0 ? first.end : 2
    return [bytes.slice(0, at), block, bytes.slice(at)]
  },

  extract(bytes) {
    const segments = segmentsOf(bytes)
    const text = (s: Segment) => new TextDecoder().decode(bodyOf(bytes, s))
    const ours = segments.find((s) => s.marker === OUR_MARKER && text(s).startsWith(SIGNATURE))
    if (!ours) throw new Error('No puzzle data')
    const { width, height } = sizeOf(bytes, segments)
    return {
      text: text(ours).slice(SIGNATURE.length),
      source: new Blob([bytes.slice(0, ours.start), bytes.slice(ours.end)], { type: this.mime }),
      facts: { imageWidth: width, imageHeight: height },
    }
  },
}

const GLB = 0x46546c67
/** "JGSW". Programs that open models must ignore blocks they don't know. */
const OUR_CHUNK = 0x5753474a

/** The start and end of every block in a .glb, headers included. */
function chunksOf(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 20 || view.getUint32(0, true) !== GLB || view.getUint32(4, true) !== 2) throw new Error('Not a GLB')
  if (view.getUint32(8, true) !== bytes.length) throw new Error('GLB has the wrong length')
  const chunks: { type: number; start: number; end: number }[] = []
  for (let start = 12; start < bytes.length; ) {
    if (start + 8 > bytes.length) throw new Error('GLB ends early')
    const end = start + 8 + view.getUint32(start, true)
    if (end > bytes.length) throw new Error('GLB ends early')
    chunks.push({ type: view.getUint32(start + 4, true), start, end })
    start = end
  }
  return chunks
}

function glbHeader(length: number) {
  const header = new DataView(new ArrayBuffer(12))
  header.setUint32(0, GLB, true)
  header.setUint32(4, 2, true)
  header.setUint32(8, length, true)
  return header.buffer
}

/** A .glb with one more block at the end. */
export const glbContainer: Container = {
  mime: 'model/gltf-binary',

  embed(bytes, text) {
    chunksOf(bytes)
    const data = new TextEncoder().encode(text)
    // Blocks must fill whole groups of four bytes. JSON may end in spaces.
    const body = new Uint8Array(Math.ceil(data.length / 4) * 4).fill(0x20)
    body.set(data)
    const head = new DataView(new ArrayBuffer(8))
    head.setUint32(0, body.length, true)
    head.setUint32(4, OUR_CHUNK, true)
    return [glbHeader(bytes.length + 8 + body.length), bytes.slice(12), head.buffer, body]
  },

  extract(bytes) {
    const ours = chunksOf(bytes).findLast((c) => c.type === OUR_CHUNK)
    if (!ours) throw new Error('No puzzle data')
    return {
      text: new TextDecoder().decode(bytes.subarray(ours.start + 8, ours.end)),
      source: new Blob([glbHeader(bytes.length - (ours.end - ours.start)), bytes.slice(12, ours.start), bytes.slice(ours.end)], { type: this.mime }),
      facts: {},
    }
  },
}
