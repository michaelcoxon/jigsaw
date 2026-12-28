import { plainBackground } from '../core/background'
import { MAX_PICTURE_SIDE, MAX_PIECES, MIN_PIECES } from '../core/limits'
import { MAX_SEED } from '../core/rng'
import { latestVersion, migrate, NewerVersionError, type Migration } from '../core/versions'
import type { Background, PuzzleDefinition } from '../services/contracts'
import { styles } from '../styles/registry'

/**
 * A .jigsaw file is an ordinary JPEG with the puzzle stored in an extra block, which picture
 * viewers skip. The picture itself is never recompressed.
 */
export interface PuzzleFile {
  title: string
  definition: PuzzleDefinition
  background: Background
  image: Blob
}

/** The message can be shown to the player. */
export class PuzzleFileError extends Error {}

/** The extension alone decides. A renamed puzzle file is treated as a picture. */
export const isPuzzleFile = (name: string) => /\.jigsaw$/i.test(name)

const MAX_FILE_BYTES = 50_000_000
const MAX_TITLE = 200
/** APP15: free for any application to use. */
const OUR_MARKER = 0xef
const SIGNATURE = 'jigsaw-puzzle\0'

/** For everything in the block, definition included. Their input comes from strangers and isn't checked until after. */
const migrations: readonly Migration[] = []
const FORMAT = latestVersion(migrations)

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

const fileName = (title: string) =>
  `${title.replace(/[\s\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '') || 'puzzle'}.jigsaw`

export async function writePuzzleFile({ title, definition, background, image }: PuzzleFile): Promise<File> {
  const bytes = new Uint8Array(await image.arrayBuffer())
  const name = title.slice(0, MAX_TITLE)
  const body = new TextEncoder().encode(SIGNATURE + JSON.stringify({ format: FORMAT, title: name, definition, background }))
  const length = body.length + 2
  if (length > 0xffff) throw new Error('Puzzle data is too large for one block')
  const block = new Uint8Array([0xff, OUR_MARKER, length >> 8, length & 0xff, ...body])
  // The standard wants the JFIF block, when there is one, to stay first.
  const first = segmentsOf(bytes)[0]
  const at = first?.marker === 0xe0 ? first.end : 2
  // A neutral type, so other apps don't take it for a photo and recompress it.
  return new File([bytes.slice(0, at), block, bytes.slice(at)], fileName(name), { type: 'application/octet-stream' })
}

export async function readPuzzleFile(file: File): Promise<PuzzleFile> {
  const damaged = new PuzzleFileError(`“${file.name}” is damaged or isn’t a puzzle file. Ask for it to be sent again.`)
  if (file.size > MAX_FILE_BYTES) throw damaged
  const newer = new PuzzleFileError(`“${file.name}” was made with a newer version of this app. Update it, then try again.`)
  const bytes = new Uint8Array(await file.arrayBuffer())
  let content: Record<string, unknown>
  let size: { width: number; height: number }
  let image: Blob
  try {
    const segments = segmentsOf(bytes)
    const text = (s: Segment) => new TextDecoder().decode(bodyOf(bytes, s))
    const ours = segments.find((s) => s.marker === OUR_MARKER && text(s).startsWith(SIGNATURE))
    if (!ours) throw new Error('No puzzle data')
    const parsed: unknown = JSON.parse(text(ours).slice(SIGNATURE.length))
    if (!isObject(parsed)) throw new Error('Not an object')
    // Files from before the format was stored are version 1.
    const { format = 1, ...rest } = parsed
    content = migrate(rest, format, migrations)
    size = sizeOf(bytes, segments)
    image = new Blob([bytes.slice(0, ours.start), bytes.slice(ours.end)], { type: 'image/jpeg' })
  } catch (error) {
    throw error instanceof NewerVersionError ? newer : damaged
  }
  const definition = checkDefinition(content.definition, file.name, damaged, newer)
  if (definition.imageWidth !== size.width || definition.imageHeight !== size.height) throw damaged
  const title = typeof content.title === 'string' ? content.title.trim().slice(0, MAX_TITLE) : ''
  return { title: title || 'Untitled', definition, background: checkBackground(content.background), image }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const textures: readonly unknown[] = ['plain', 'felt', 'wood'] satisfies Background['texture'][]

/** The background never affects the pieces, so anything unknown or missing falls back to plain. */
function checkBackground(value: unknown): Background {
  const { color, texture } = isObject(value) ? value : {}
  return {
    color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : plainBackground.color,
    texture: textures.includes(texture) ? (texture as Background['texture']) : plainBackground.texture,
  }
}

/**
 * Files come from other people, so nothing is taken on trust. Unknown settings are refused
 * rather than skipped: skipping one would quietly cut different pieces.
 */
function checkDefinition(value: unknown, name: string, damaged: PuzzleFileError, newer: PuzzleFileError): PuzzleDefinition {
  if (!isObject(value)) throw damaged
  if (typeof value.version !== 'number') throw damaged
  if (value.version !== 1) throw newer
  const style = styles.find((s) => s.id === value.styleId)
  const shape = style?.shapes.find((s) => s.id === value.shapeId)
  if (!style || !shape) throw newer

  const number = (n: unknown, min: number, max: number, whole = true): number => {
    if (typeof n !== 'number' || !Number.isFinite(n) || (whole && !Number.isInteger(n)) || n < min || n > max) {
      throw new PuzzleFileError(`“${name}” has settings that are out of range, so it can’t be opened.`)
    }
    return n
  }
  const { shapeValues } = value
  if (!isObject(shapeValues)) throw damaged
  if (Object.keys(shapeValues).some((key) => !shape.params.some((p) => p.key === key))) throw newer
  const values: Record<string, number> = {}
  for (const { key, min, max, whenMissing } of shape.params) {
    if (key in shapeValues) values[key] = number(shapeValues[key], min, max, false)
    // Left out on purpose: puzzles from before this setting existed are cut without it.
    else if (!whenMissing) throw damaged
  }
  return {
    version: 1,
    styleId: style.id,
    shapeId: shape.id,
    shapeValues: values,
    targetPieces: number(value.targetPieces, MIN_PIECES, MAX_PIECES),
    seed: number(value.seed, 1, MAX_SEED),
    imageWidth: number(value.imageWidth, 1, MAX_PICTURE_SIDE),
    imageHeight: number(value.imageHeight, 1, MAX_PICTURE_SIDE),
  }
}
