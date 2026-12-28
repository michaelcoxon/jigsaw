import { plainBackground } from '../core/background'
import { MAX_SEED } from '../core/rng'
import { latestVersion, migrate, NewerVersionError, type Migration } from '../core/versions'
import type { Background, PuzzleDefinition } from '../services/contracts'
import { styles } from '../styles/registry'
import { glbContainer, jpegContainer, type Container } from './containers'

/** A puzzle as a file: the source it is made of, with the puzzle stored inside. */
export interface PuzzleFile {
  title: string
  definition: PuzzleDefinition
  background: Background
  image: Blob
}

/** The message can be shown to the player. */
export class PuzzleFileError extends Error {}

interface Format {
  /** The `source` of the styles whose puzzles it holds. */
  source: string
  extension: string
  container: Container
  /** For everything stored in the file, definition included. Their input comes from strangers and isn't checked until after. */
  migrations: readonly Migration[]
}

const formats: readonly Format[] = [
  { source: 'picture', extension: '.jigsaw', container: jpegContainer, migrations: [] },
  { source: 'model', extension: '.jigsaw3d', container: glbContainer, migrations: [] },
]

const formatOf = (name: string) => formats.find((f) => name.toLowerCase().endsWith(f.extension))

/** The extension alone decides. A renamed puzzle file is treated as an ordinary picture or model. */
export const isPuzzleFile = (name: string) => formatOf(name) !== undefined

const MAX_FILE_BYTES = 51_000_000
const MAX_TITLE = 200

const fileName = (title: string, extension: string) =>
  `${title.replace(/[\s\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '') || 'puzzle'}${extension}`

export async function writePuzzleFile({ title, definition, background, image }: PuzzleFile): Promise<File> {
  const source = styles.find((s) => s.id === definition.styleId)?.source
  const { container, extension, migrations } = formats.find((f) => f.source === source) ?? formats[0]
  const name = title.slice(0, MAX_TITLE)
  const text = JSON.stringify({ format: latestVersion(migrations), title: name, definition, background })
  // A neutral type, so other apps don't take it for a photo and recompress it.
  return new File(container.embed(new Uint8Array(await image.arrayBuffer()), text), fileName(name, extension), { type: 'application/octet-stream' })
}

export async function readPuzzleFile(file: File): Promise<PuzzleFile> {
  const damaged = new PuzzleFileError(`“${file.name}” is damaged or isn’t a puzzle file. Ask for it to be sent again.`)
  const format = formatOf(file.name)
  if (!format || file.size > MAX_FILE_BYTES) throw damaged
  const newer = new PuzzleFileError(`“${file.name}” was made with a newer version of this app. Update it, then try again.`)
  let content: Record<string, unknown>
  let found: ReturnType<Container['extract']>
  try {
    found = format.container.extract(new Uint8Array(await file.arrayBuffer()))
    const parsed: unknown = JSON.parse(found.text)
    if (!isObject(parsed)) throw new Error('Not an object')
    // Files from before the format was stored are version 1.
    const { format: version = 1, ...rest } = parsed
    content = migrate(rest, version, format.migrations)
  } catch (error) {
    throw error instanceof NewerVersionError ? newer : damaged
  }
  const definition = checkDefinition(content.definition, format.source, file.name, damaged, newer)
  if (Object.entries(found.facts).some(([key, value]) => definition[key] !== value)) throw damaged
  const title = typeof content.title === 'string' ? content.title.trim().slice(0, MAX_TITLE) : ''
  return { title: title || 'Untitled', definition, background: checkBackground(content.background), image: found.source }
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
function checkDefinition(value: unknown, source: string, name: string, damaged: PuzzleFileError, newer: PuzzleFileError): PuzzleDefinition {
  if (!isObject(value)) throw damaged
  if (typeof value.version !== 'number') throw damaged
  if (value.version !== 1) throw newer
  const style = styles.find((s) => s.id === value.styleId && s.source === source)
  const shape = style?.shapes.find((s) => s.id === value.shapeId)
  if (!style || !shape) throw newer

  const outOfRange = new PuzzleFileError(`“${name}” has settings that are out of range, so it can’t be opened.`)
  const number = (n: unknown, min: number, max: number, whole = true): number => {
    if (typeof n !== 'number' || !Number.isFinite(n) || (whole && !Number.isInteger(n)) || n < min || n > max) throw outOfRange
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
  const facts = style.readFacts(value)
  if (!facts) throw outOfRange
  return {
    version: 1,
    styleId: style.id,
    shapeId: shape.id,
    shapeValues: values,
    targetPieces: number(value.targetPieces, style.pieces.min, style.pieces.max),
    seed: number(value.seed, 1, MAX_SEED),
    ...facts,
  }
}
