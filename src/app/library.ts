import type { GameSnapshot } from '../core/contracts'
import type { ImportedImage, PuzzleRecord, PuzzleSettings, Services, TryRecord } from '../services/contracts'
import { resolveStyle } from '../styles/registry'

export interface LibraryState {
  status: 'loading' | 'ready' | 'failed'
  /** Most recently played first. */
  puzzles: readonly PuzzleRecord[]
  /** Set when the latest save failed. */
  saveError: string | null
}

export type PuzzleImage =
  | { kind: 'imported'; image: ImportedImage }
  | { kind: 'existing'; from: PuzzleRecord }

const newTry = (seed: number): TryRecord => ({
  id: crypto.randomUUID(),
  seed,
  status: 'active',
  startedAt: null,
  finishedAt: null,
  elapsedMs: 0,
  progress: 0,
})

export const currentTry = (puzzle: PuzzleRecord) => puzzle.tries[puzzle.tries.length - 1]

/** The puzzles, their tries, and the rules for changing them. Holds a copy in memory and writes through. */
export class PuzzleLibrary {
  private state: LibraryState = { status: 'loading', puzzles: [], saveError: null }
  private listeners = new Set<() => void>()
  private services: Services

  constructor(services: Services) {
    this.services = services
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  getState = () => this.state

  async load() {
    try {
      const puzzles = await this.services.puzzles.list()
      this.set({ status: 'ready', puzzles: puzzles.sort((a, b) => b.updatedAt - a.updatedAt) })
    } catch (error) {
      console.error(error)
      this.set({ status: 'failed' })
    }
  }

  find(id: string) {
    return this.state.puzzles.find((p) => p.id === id)
  }

  /** Rejects when the puzzle could not be stored, so the form can stay open. */
  async create(title: string, source: PuzzleImage, settings: PuzzleSettings): Promise<PuzzleRecord> {
    const { style } = resolveStyle(settings.styleId, settings.shapeId)
    const picture =
      source.kind === 'imported'
        ? {
            imageId: await this.services.images.save(source.image.blob),
            imageWidth: source.image.width,
            imageHeight: source.image.height,
            thumbnail: source.image.thumbnail,
          }
        : {
            imageId: source.from.imageId,
            imageWidth: source.from.imageWidth,
            imageHeight: source.from.imageHeight,
            thumbnail: source.from.thumbnail,
          }
    const plan = style.layout.plan({ ...picture, targetPieces: settings.targetPieces })
    const now = Date.now()
    const puzzle: PuzzleRecord = {
      id: crypto.randomUUID(),
      title: title.trim() || 'Untitled',
      createdAt: now,
      updatedAt: now,
      ...picture,
      settings,
      pieceCount: plan.pieceCount,
      layoutLabel: plan.label,
      tries: [newTry(settings.seed)],
    }
    await this.services.puzzles.save(puzzle)
    this.set({ puzzles: [puzzle, ...this.state.puzzles] })
    return puzzle
  }

  /** Starts another try. An unfinished one stays in the history, unless it was never begun. */
  async retry(id: string, seed: number) {
    const puzzle = this.find(id)
    if (!puzzle) return
    const old = currentTry(puzzle)
    const kept = puzzle.tries
      .filter((t) => t !== old || old.startedAt !== null)
      .map((t) => (t === old && t.status === 'active' ? { ...t, status: 'unfinished' as const } : t))
    await this.write({ ...puzzle, updatedAt: Date.now(), tries: [...kept, newTry(seed)] })
    await this.attempt(() => this.services.progress.delete(old.id))
  }

  /** Ignored once the try is no longer active, so late saves can't rewrite history. */
  async recordProgress(id: string, tryId: string, change: Partial<TryRecord>, snapshot: GameSnapshot) {
    const puzzle = this.find(id)
    const active = puzzle && currentTry(puzzle)
    if (!puzzle || active?.id !== tryId || active.status !== 'active') return
    const tries = puzzle.tries.map((t) => (t.id === tryId ? { ...t, ...change } : t))
    await Promise.all([
      this.write({ ...puzzle, updatedAt: Date.now(), tries }),
      this.attempt(() => this.services.progress.save(tryId, snapshot)),
    ])
  }

  async rename(id: string, title: string) {
    const puzzle = this.find(id)
    if (puzzle && title.trim()) await this.write({ ...puzzle, title: title.trim() })
  }

  async delete(id: string) {
    const puzzle = this.find(id)
    if (!puzzle) return
    const puzzles = this.state.puzzles.filter((p) => p.id !== id)
    this.set({ puzzles })
    await this.attempt(async () => {
      await this.services.puzzles.delete(id)
      await this.services.progress.delete(currentTry(puzzle).id)
      // Duplicated puzzles share one picture.
      if (!puzzles.some((p) => p.imageId === puzzle.imageId)) await this.services.images.delete(puzzle.imageId)
    })
  }

  private async write(puzzle: PuzzleRecord) {
    const others = this.state.puzzles.filter((p) => p.id !== puzzle.id)
    this.set({ puzzles: [...others, puzzle].sort((a, b) => b.updatedAt - a.updatedAt) })
    await this.attempt(() => this.services.puzzles.save(puzzle))
  }

  private async attempt(action: () => Promise<void>) {
    try {
      await action()
      if (this.state.saveError) this.set({ saveError: null })
    } catch (error) {
      console.error(error)
      this.set({ saveError: 'Your latest changes couldn’t be saved. Storage may be full; deleting old puzzles can help.' })
    }
  }

  private set(change: Partial<LibraryState>) {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }
}
