/**
 * Everything the app needs from the outside world. All storage is async and all
 * records are plain JSON with UUID ids, so an HTTP implementation can replace
 * the browser one in `createServices` without touching the UI or the game.
 */
import type { GameSnapshot, ShapeValues } from '../core/contracts'

export interface PuzzleSettings {
  styleId: string
  shapeId: string
  shapeValues: ShapeValues
  targetPieces: number
  seed: number
}

export type TryStatus = 'active' | 'unfinished' | 'completed'

export interface TryRecord {
  id: string
  seed: number
  status: TryStatus
  /** Epoch milliseconds. Null until the first piece is moved. */
  startedAt: number | null
  finishedAt: number | null
  /** Active time only. */
  elapsedMs: number
  /** 0 to 1. */
  progress: number
}

export interface PuzzleRecord {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  imageId: string
  imageWidth: number
  imageHeight: number
  /** Small data URL, so the list needs no extra requests. */
  thumbnail: string
  settings: PuzzleSettings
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

export type SurfaceTexture = 'plain' | 'felt' | 'wood'

export interface Preferences {
  /** Null follows the system theme. */
  surfaceColor: string | null
  surfaceTexture: SurfaceTexture
  muted: boolean
  showReference: boolean
  /** The two history layouts being compared. */
  historyView: 'all' | 'by-cut'
}

export interface PreferencesStore {
  load(): Promise<Preferences>
  save(preferences: Preferences): Promise<void>
}

export interface ImportedImage {
  blob: Blob
  bitmap: ImageBitmap
  width: number
  height: number
  thumbnail: string
  suggestedTitle: string
}

export interface ImageImporter {
  /** Rejects with a message that can be shown to the player. */
  import(file: File): Promise<ImportedImage>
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
}
