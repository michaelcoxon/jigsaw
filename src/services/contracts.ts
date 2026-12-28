/**
 * Everything the app needs from the outside world. All storage is async and all
 * records are plain JSON with UUID ids, so an HTTP implementation can replace
 * the browser one in `createServices` without touching the UI or the game.
 */
import type { GameSnapshot, PlayOptions, ShapeValues, SourceFacts } from '../core/contracts'

export interface PuzzleSettings {
  styleId: string
  shapeId: string
  shapeValues: ShapeValues
  targetPieces: number
  seed: number
}

/**
 * Everything needed to cut the same pieces again from the same source, in one
 * self-contained JSON object. The source itself, such as a picture, is stored separately.
 */
export interface PuzzleDefinition extends PuzzleSettings {
  /** The format of this object, not of the cutting code. */
  version: 1
  /** What the style's `readFacts` returned, such as `imageWidth` and `imageHeight` for a picture. */
  readonly [fact: string]: unknown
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

/** One source, such as a picture, and one cut. Once made, only its name and tries change. */
export interface PuzzleRecord {
  /** The format of this record, apart from its definition, which has its own. */
  version: 1
  id: string
  title: string
  createdAt: number
  /** When it was last actually played. Orders the list. */
  updatedAt: number
  /** The source file. Named after pictures, which came first. */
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

/** The files that puzzles are made from. */
export interface SourceStore {
  save(source: Blob): Promise<string>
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

/** A file as a puzzle will store it. */
export interface PuzzleSource {
  blob: Blob
  facts: SourceFacts
  thumbnail: string
}

export interface ImportedSource extends PuzzleSource {
  suggestedTitle: string
}

export interface SourceImporter {
  accepts(file: File): boolean
  /** Rejects with a message that can be shown to the player. */
  import(file: File): Promise<ImportedSource>
  /** Opens a file that is already in the app's own format, without changing it. */
  open(blob: Blob): Promise<PuzzleSource>
}

export interface FileSender {
  /** Hands a file to the player: the share menu on phones where that works, otherwise a download. */
  send(file: File): Promise<void>
}

export interface SoundPlayer {
  join(): void
  complete(): void
}

/** Everything for puzzles made from one kind of source. Each kind has its own, with the same interface. */
export interface SourceServices {
  /** The `source` of the styles these are for. */
  source: string
  importer: SourceImporter
  puzzles: PuzzleRepository
  images: SourceStore
  progress: ProgressStore
}

export interface Services {
  /** The first importer that accepts a file gets it, so the last should accept anything. */
  sources: readonly SourceServices[]
  preferences: PreferencesStore
  sound: SoundPlayer
  files: FileSender
}
