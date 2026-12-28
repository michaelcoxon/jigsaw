/**
 * Everything the app needs from the outside world. All storage is async and all
 * records are plain JSON with UUID ids, so an HTTP implementation can replace
 * the browser one in `createServices` without touching the UI or the game.
 */
import type { GameSnapshot, PlayOptions, ShapeValues } from '../core/contracts'

export interface PuzzleSettings {
  styleId: string
  shapeId: string
  shapeValues: ShapeValues
  targetPieces: number
  seed: number
}

/**
 * Everything needed to cut the same pieces again from the same picture, in one
 * self-contained JSON object. The picture itself is stored separately.
 */
export interface PuzzleDefinition extends PuzzleSettings {
  /** The format of this object, not of the cutting code. */
  version: 1
  /** The grid follows the picture's proportions. */
  imageWidth: number
  imageHeight: number
}

export type TryStatus = 'active' | 'unfinished' | 'completed'

export interface TryRecord {
  id: string
  status: TryStatus
  /** Epoch milliseconds. Null until the first piece is moved. */
  startedAt: number | null
  finishedAt: number | null
  /** Active time only. */
  elapsedMs: number
  /** 0 to 1. */
  progress: number
}

/** What the pieces lie on. */
export interface Background {
  /** Null follows the system theme. Otherwise #rrggbb. */
  color: string | null
  texture: 'plain' | 'felt' | 'wood'
}

/** One picture and one cut. Once made, only its name and tries change. */
export interface PuzzleRecord {
  /** The format of this record, apart from its definition, which has its own. */
  version: 1
  id: string
  title: string
  createdAt: number
  /** When it was last actually played. Orders the list. */
  updatedAt: number
  imageId: string
  /** Small data URL, so the list needs no extra requests. */
  thumbnail: string
  readonly definition: PuzzleDefinition
  readonly background: Background
  pieceCount: number
  layoutLabel: string
  /** Oldest first. The last one is the current try. */
  tries: TryRecord[]
}

export interface PuzzleRepository {
  list(): Promise<PuzzleRecord[]>
  save(puzzle: PuzzleRecord): Promise<void>
  delete(id: string): Promise<void>
}

export interface ImageStore {
  save(image: Blob): Promise<string>
  load(id: string): Promise<Blob | null>
  delete(id: string): Promise<void>
}

/** Piece positions, kept apart from the puzzle because they are large and change on every drop. */
export interface ProgressStore {
  load(tryId: string): Promise<GameSnapshot | null>
  save(tryId: string, snapshot: GameSnapshot): Promise<void>
  delete(tryId: string): Promise<void>
}

export interface Preferences extends PlayOptions {
  /** The `spread` that new puzzles are cut with. See `core/spread.ts`. */
  spread: number
  muted: boolean
  showReference: boolean
}

export interface PreferencesStore {
  load(): Promise<Preferences>
  save(preferences: Preferences): Promise<void>
}

export interface Picture {
  blob: Blob
  width: number
  height: number
  thumbnail: string
}

export interface ImportedImage extends Picture {
  bitmap: ImageBitmap
  suggestedTitle: string
}

export interface ImageImporter {
  /** Rejects with a message that can be shown to the player. */
  import(file: File): Promise<ImportedImage>
  /** Opens a picture that is already in the app's own format, without recompressing it. */
  open(blob: Blob): Promise<Picture>
}

export interface FileSender {
  /** Hands a file to the player: the share menu on phones where that works, otherwise a download. */
  send(file: File): Promise<void>
}

export interface SoundPlayer {
  join(): void
  complete(): void
}

export interface Services {
  puzzles: PuzzleRepository
  images: ImageStore
  progress: ProgressStore
  preferences: PreferencesStore
  importer: ImageImporter
  sound: SoundPlayer
  files: FileSender
}
