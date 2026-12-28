import type { GameSnapshot } from '../core/contracts'
import { plainBackground } from '../core/background'
import { randomSeed } from '../core/rng'
import { numberedTitle } from '../core/titles'
import { newTry } from '../core/tries'
import { BlockedUpgradeError, NewerVersionError } from '../core/versions'
import type { Background, PuzzleDefinition, PuzzleRecord, PuzzleSettings, PuzzleSource, Services, SourceServices, TryRecord } from '../services/contracts'
import { resolveStyle } from '../styles/registry'
import { PuzzleFileError, readPuzzleFile, writePuzzleFile } from './puzzleFile'

export interface LibraryState {
  status: 'loading' | 'ready' | 'failed'
  /** Most recently played first. Opening or retrying a puzzle doesn't count as playing it. */
  puzzles: readonly PuzzleRecord[]
  /** Set when the puzzles couldn't be loaded. */
  loadError: string | null
  /** Set when the latest save failed. */
  saveError: string | null
}

export type PuzzleImage =
  | { kind: 'imported'; image: PuzzleSource }
  | { kind: 'existing'; from: PuzzleRecord }

/** For the player, when a new puzzle can't be stored. */
export const notSaved = (error: unknown) => outdated(error) ?? 'The puzzle couldn’t be saved. Storage may be full; deleting old puzzles can help.'

/** For when tabs running different versions of the app get in each other's way. */
function outdated(error: unknown) {
  if (error instanceof NewerVersionError) return 'This page is running an older version of the app. Reload it to carry on.'
  if (error instanceof BlockedUpgradeError) return 'An older version of the app is open in another tab. Close that tab, then reload this page.'
  return null
}

export const currentTry = (puzzle: PuzzleRecord) => puzzle.tries[puzzle.tries.length - 1]

/** Whether the list offers a retry: only for a solved puzzle that isn't being played again already. */
export function canReplay(puzzle: PuzzleRecord) {
  const { status, startedAt } = currentTry(puzzle)
  return puzzle.tries.some((t) => t.status === 'completed') && !(status === 'active' && startedAt !== null)
}

/** The puzzles, their tries, and the rules for changing them. Holds a copy in memory and writes through. */
export class PuzzleLibrary {
  private state: LibraryState = { status: 'loading', puzzles: [], loadError: null, saveError: null }
  private listeners = new Set<() => void>()
  private services: Services
  /** The services that keep each puzzle, by its id. */
  private keepers = new Map<string, SourceServices>()

  constructor(services: Services) {
    this.services = services
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  getState = () => this.state

  async load() {
    const puzzles: PuzzleRecord[] = []
    let loadError: string | null = null
    // One kind of puzzle failing to load doesn't hide the others.
    await Promise.all(
      this.services.sources.map(async (keeper) => {
        try {
          for (const puzzle of await keeper.puzzles.list()) {
            this.keepers.set(puzzle.id, keeper)
            puzzles.push(puzzle)
          }
        } catch (error) {
          console.error(error)
          loadError = outdated(error) ?? 'Your saved puzzles couldn’t be opened. Check that this browser allows site storage, then reload.'
        }
      }),
    )
    this.set({ status: loadError ? 'failed' : 'ready', loadError, puzzles: puzzles.sort((a, b) => b.updatedAt - a.updatedAt) })
  }

  find(id: string) {
    return this.state.puzzles.find((p) => p.id === id)
  }

  /** Rejects when the puzzle could not be stored, so the form can stay open. */
  async create(
    title: string,
    source: PuzzleImage,
    settings: PuzzleSettings,
    background: Background = plainBackground,
  ): Promise<PuzzleRecord> {
    const { style } = resolveStyle(settings.styleId, settings.shapeId)
    const keeper = this.services.sources.find((s) => s.source === style.source)
    if (!keeper) throw new Error(`Nowhere to keep puzzles made from a ${style.source}`)
    const facts = source.kind === 'imported' ? source.image.facts : style.readFacts(source.from.definition)
    if (!facts) throw new Error('The puzzle this is made from has no usable source')
    const definition: PuzzleDefinition = { ...settings, version: 1, ...facts }
    const plan = style.plan(facts, settings.targetPieces)
    const picture =
      source.kind === 'imported'
        ? { imageId: await keeper.images.save(source.image.blob), thumbnail: source.image.thumbnail }
        : { imageId: source.from.imageId, thumbnail: source.from.thumbnail }
    const now = Date.now()
    const puzzle: PuzzleRecord = {
      version: 1,
      id: crypto.randomUUID(),
      title: title.trim() || 'Untitled',
      createdAt: now,
      updatedAt: now,
      ...picture,
      definition,
      background,
      pieceCount: plan.pieceCount,
      layoutLabel: plan.label,
      tries: [newTry()],
    }
    await keeper.puzzles.save(puzzle)
    this.keepers.set(puzzle.id, keeper)
    this.set({ puzzles: [puzzle, ...this.state.puzzles] })
    return puzzle
  }

  /** A name for another puzzle like this one. */
  titleAfter(title: string) {
    return numberedTitle(title, this.state.puzzles.map((p) => p.title))
  }

  /** Makes a separate puzzle with the same picture and settings, but new pieces. */
  recut(from: PuzzleRecord) {
    const settings = { ...from.definition, seed: randomSeed() }
    return this.create(this.titleAfter(from.title), { kind: 'existing', from }, settings, from.background)
  }

  /** Where a puzzle's source file and positions are kept. */
  storesOf(id: string): SourceServices {
    const keeper = this.keepers.get(id)
    if (!keeper) throw new Error(`Unknown puzzle ${id}`)
    return keeper
  }

  /** The puzzle as a file for someone else: never the tries or times. */
  async export(id: string): Promise<File> {
    const puzzle = this.find(id)
    const image = puzzle && (await this.storesOf(id).images.load(puzzle.imageId))
    if (!puzzle || !image) throw new Error('Image is missing')
    return writePuzzleFile({ title: puzzle.title, definition: puzzle.definition, background: puzzle.background, image })
  }

  /** Always adds a puzzle, and never changes one that is already here. Rejects with a PuzzleFileError for a bad file. */
  async import(file: File): Promise<PuzzleRecord> {
    const { title, definition, background, image } = await readPuzzleFile(file)
    const { style } = resolveStyle(definition.styleId, definition.shapeId)
    const importer = this.services.sources.find((s) => s.source === style.source)!.importer
    const picture = await importer.open(image).catch((error) => {
      console.error(error)
      throw new PuzzleFileError(`The ${style.noun} in “${file.name}” is damaged. Ask for it to be sent again.`)
    })
    return this.create(this.titleAfter(title), { kind: 'imported', image: picture }, definition, background)
  }

  /** Starts another try at the same pieces. An unfinished one stays in the history, unless it was never begun. */
  async retry(id: string) {
    const puzzle = this.find(id)
    if (!puzzle) return
    const old = currentTry(puzzle)
    const kept = puzzle.tries
      .filter((t) => t !== old || old.startedAt !== null)
      .map((t) => (t === old && t.status === 'active' ? { ...t, status: 'unfinished' as const } : t))
    await this.write({ ...puzzle, tries: [...kept, newTry()] })
    await this.attempt(() => this.storesOf(id).progress.delete(old.id))
  }

  /** Ignored once the try is no longer active, so late saves can't rewrite history. */
  async recordProgress(id: string, tryId: string, change: Partial<TryRecord>, snapshot: GameSnapshot) {
    const puzzle = this.find(id)
    const active = puzzle && currentTry(puzzle)
    if (!puzzle || active?.id !== tryId || active.status !== 'active') return
    const now = { ...active, ...change }
    const tries = puzzle.tries.map((t) => (t === active ? now : t))
    // Looking at a puzzle also saves it. Only playing moves it up the list.
    const played = now.elapsedMs > active.elapsedMs || now.progress !== active.progress || now.status !== active.status
    await Promise.all([
      this.write({ ...puzzle, updatedAt: played ? Date.now() : puzzle.updatedAt, tries }),
      this.attempt(() => this.storesOf(id).progress.save(tryId, snapshot)),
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
    const keeper = this.storesOf(id)
    this.set({ puzzles })
    await this.attempt(async () => {
      await keeper.puzzles.delete(id)
      await keeper.progress.delete(currentTry(puzzle).id)
      // Puzzles made from one another share a picture.
      if (!puzzles.some((p) => p.imageId === puzzle.imageId)) await keeper.images.delete(puzzle.imageId)
    })
  }

  private async write(puzzle: PuzzleRecord) {
    const others = this.state.puzzles.filter((p) => p.id !== puzzle.id)
    this.set({ puzzles: [...others, puzzle].sort((a, b) => b.updatedAt - a.updatedAt) })
    await this.attempt(() => this.storesOf(puzzle.id).puzzles.save(puzzle))
  }

  private async attempt(action: () => Promise<void>) {
    try {
      await action()
      if (this.state.saveError) this.set({ saveError: null })
    } catch (error) {
      console.error(error)
      this.set({ saveError: outdated(error) ?? 'Your latest changes couldn’t be saved. Storage may be full; deleting old puzzles can help.' })
    }
  }

  private set(change: Partial<LibraryState>) {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }
}
