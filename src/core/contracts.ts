/**
 * The seams of the app. Everything outside `src/styles` and `src/services/browser`
 * depends on these interfaces, never on a concrete implementation.
 *
 *  - EdgeShape    what the line between two pieces looks like
 *  - CutLayout    how a picture is divided into pieces
 *  - Scatter      where loose pieces start
 *  - JoinRule     when two pieces count as fitting together
 *  - PuzzleStyle  bundles the above with a playable view (2D canvas today, WebGL later)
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

export interface PieceDef {
  id: number
  /** Closed outline, in the coordinates of the solved puzzle. */
  outline: Curve
  bounds: Rect
  centre: Vec
  neighbours: readonly number[]
  /** The outline without knobs or holes. Together with `outline`, everywhere the piece can be held. */
  grip: Curve
}

export interface Cut {
  width: number
  height: number
  pieces: readonly PieceDef[]
}

export interface CutPlan {
  pieceCount: number
  /** For people, for example "17 × 12". */
  label: string
}

export interface PlanRequest {
  imageWidth: number
  imageHeight: number
  targetPieces: number
}

export interface CutRequest extends PlanRequest {
  seed: number
  shape: EdgeShape
  values: ShapeValues
}

export interface CutLayout {
  id: string
  plan(request: PlanRequest): CutPlan
  cut(request: CutRequest): Cut
}

/**
 * A pose is a piece's displacement from its solved position. Pieces that fit
 * together therefore share a pose. 2D uses a vector; 3D could add rotation.
 */
export interface JoinRule<Pose> {
  fits(a: Pose, b: Pose, tolerance: number): boolean
}

export interface Scatter<Pose> {
  place(cut: Cut, rng: Rng, viewAspect: number): Pose[]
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
  /** Must stay open until the game is disposed. */
  image: ImageBitmap
  cut: Cut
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
  image: ImageBitmap | null
  cut: Cut
  /** "detail" shows a few middle pieces, pulled slightly apart. */
  mode: 'whole' | 'detail'
  bevel: PlayOptions['bevel']
}

export interface PuzzleStyle {
  id: string
  name: string
  layout: CutLayout
  shapes: readonly EdgeShape[]
  drawPreview(options: PreviewOptions): void
  createGame(options: GameOptions): Game
}
