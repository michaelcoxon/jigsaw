import type { Curve, CutSettings, PieceLinks, PlayOptions, Rect, Vec } from '../../core/contracts'

export interface FlatPiece extends PieceLinks {
  /** Closed outline, in the coordinates of the solved puzzle. */
  outline: Curve
  bounds: Rect
  centre: Vec
  /** The outline without knobs or holes. Together with `outline`, everywhere the piece can be held. */
  grip: Curve
}

export interface FlatCut {
  width: number
  height: number
  pieces: readonly FlatPiece[]
}

export interface PlanRequest {
  imageWidth: number
  imageHeight: number
  targetPieces: number
}

export interface CutRequest extends CutSettings, PlanRequest {}

export interface FlatPreviewOptions {
  canvas: HTMLCanvasElement
  image: ImageBitmap
  cut: FlatCut
  mode: 'whole' | 'detail'
  bevel: PlayOptions['bevel']
}
