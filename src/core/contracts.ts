/**
 * The seams of the app. Everything outside `src/styles` and `src/services/browser`
 * depends on these interfaces, never on a concrete implementation.
 *
 *  - EdgeShape    what the line between two pieces looks like
 *  - JoinRule     when two pieces count as fitting together
 *  - PuzzleStyle  one way of making puzzles, such as flat pictures or 3D models
 *  - OpenSource   a player's file, opened by a style and ready to cut
 *  - Cut          its pieces, which can be previewed and played
 *
 * What a source, a piece or a position is differs by style, so it never leaves the style.
 */

export interface Vec {
  x: number
  y: number
}

export interface Rect extends Vec {
  width: number
  height: number
}

/** Two control points and an end point. */
export type Cubic = readonly [Vec, Vec, Vec]

/** A renderer-independent path. */
export interface Curve {
  start: Vec
  segments: readonly Cubic[]
}

/** Returns numbers in [0, 1). */
export type Rng = () => number

export type ShapeValues = Readonly<Record<string, number>>

/** Describes one tunable value, so the settings form needs no knowledge of the shape. */
export interface ShapeParam {
  key: string
  label: string
  low: string
  high: string
  min: number
  max: number
  step: number
  /** Not on the settings form: marks which behaviour a puzzle was made with, or is still being tested. */
  hidden?: true
  /**
   * For values added after puzzles had already been saved: what the shape did before
   * the value existed. Never change a value's unit, only its range.
   */
  whenMissing?(values: ShapeValues): number
}

export interface ShapePreset {
  id: string
  name: string
  values: ShapeValues
}

/** One slider that moves several values together, from `none` to `full`. */
export interface ShapeVariance {
  label: string
  low: string
  high: string
  none: ShapeValues
  full: ShapeValues
}

export interface EdgeRequest {
  from: Vec
  to: Vec
  /** Reference length for sizing connectors: the shorter side of a piece. */
  scale: number
  rng: Rng
  values: ShapeValues
  /**
   * From 0, exactly as asked, to 1, as modest as the shape can be. The layout raises
   * it for edges that would collide with another side of the same piece.
   */
  calm?: number
}

export interface EdgeShape {
  id: string
  name: string
  params: readonly ShapeParam[]
  presets: readonly ShapePreset[]
  defaults: ShapeValues
  variance?: ShapeVariance
  createEdge(request: EdgeRequest): Curve
  /** The same edge as if it had no knob or hole. */
  withoutConnector(edge: Curve): Curve
  /** How far shared corners may drift, as a fraction of the piece size. */
  cornerDrift(values: ShapeValues): number
  /** Whether the layout must check for collisions and calm the edges involved. */
  needsFitting(values: ShapeValues): boolean
}

/** All that joining needs to know about a piece. Each style adds its own geometry. */
export interface PieceLinks {
  id: number
  neighbours: readonly number[]
}

export interface CutPlan {
  pieceCount: number
  /** For people, for example "17 × 12". */
  label: string
}

/**
 * A pose is where a piece is, relative to its solved position. 2D uses an offset; 3D adds rotation.
 * The rule also gets the two pieces, for styles where fitting depends on the edge they share.
 */
export interface JoinRule<Pose, Piece extends PieceLinks = PieceLinks> {
  fits(a: Pose, b: Pose, tolerance: number, pieces: readonly [Piece, Piece]): boolean
}

/** JSON-safe saved positions. Only the style that wrote it can interpret it. */
export type GameSnapshot = { version: number; [key: string]: unknown }

export interface GameEvents {
  /** A piece was moved by the player. */
  onMove(): void
  /** Pieces joined. */
  onJoin(): void
  /** Something worth saving changed. */
  onChange(): void
  onComplete(): void
}

/** Things a player can change in the middle of a game. */
export interface PlayOptions {
  /** Who gets a drag that starts in a hole: the piece around it, or whatever shows through. */
  holes: 'top' | 'visible'
  /** How strongly cuts show between joined pieces. */
  seams: 'full' | 'faint' | 'none'
  bevel: 'sharp' | 'soft' | 'softer'
}

export interface GameOptions {
  host: HTMLElement
  seed: number
  snapshot: GameSnapshot | null
  options: PlayOptions
  events: GameEvents
}

export interface Game {
  /** 0 when nothing is joined, 1 when complete. */
  readonly progress: number
  snapshot(): GameSnapshot
  zoomBy(factor: number): void
  fit(): void
  setOptions(options: PlayOptions): void
  dispose(): void
}

export interface PreviewOptions {
  canvas: HTMLCanvasElement
  /** "detail" shows a few pieces, pulled slightly apart. */
  mode: 'whole' | 'detail'
  bevel: PlayOptions['bevel']
}

export interface CutSettings {
  targetPieces: number
  seed: number
  shape: EdgeShape
  values: ShapeValues
}

/** The pieces of one puzzle. */
export interface Cut {
  /** Width over height of the "whole" preview. */
  aspect: number
  /** For the player, when the source doesn't make good pieces. */
  warning: string | null
  /** May return a function that stops the preview from responding. */
  preview(options: PreviewOptions): (() => void) | void
  createGame(options: GameOptions): Game
}

/** A player's file, ready to cut. Must stay open until its games and previews are done. */
export interface OpenSource {
  cut(settings: CutSettings): Cut
  /** Shows the finished puzzle, small, for the player to compare with. Returns a function that removes it. */
  showReference(host: HTMLElement): () => void
  close(): void
}

/** JSON-safe facts about a source that its puzzles store, such as a picture's size. */
export type SourceFacts = Readonly<Record<string, unknown>>

export interface PuzzleStyle {
  id: string
  name: string
  /** What its puzzles are made of. The services for the same kind of source keep them. */
  source: string
  /** For people: what the finished puzzle is. */
  noun: string
  pieces: { min: number; max: number; initial: number }
  shapes: readonly EdgeShape[]
  /** The play options that make a difference in this style. */
  uses: readonly (keyof PlayOptions)[]
  /** What a cut will give, without opening the source. */
  plan(facts: SourceFacts, targetPieces: number): CutPlan
  /** Takes the facts it needs from untrusted data. Null when they are missing or out of range. */
  readFacts(data: Readonly<Record<string, unknown>>): SourceFacts | null
  /** Rejects with a message for the player when the file can't be used. */
  open(source: Blob, facts: SourceFacts): Promise<OpenSource>
  /** One piece as a flat outline, for decoration while there is no source yet. */
  samplePiece(settings: CutSettings): Curve
}
