import type { PuzzleStyle } from '../../core/contracts'
import { createCanvasGame } from './canvasGame'
import { gridLayout } from './gridLayout'
import { knobEdge } from './knobEdge'
import { drawPreview } from './sprites'

export const classic2d: PuzzleStyle = {
  id: 'classic-2d',
  name: 'Classic',
  layout: gridLayout,
  shapes: [knobEdge],
  drawPreview,
  createGame: createCanvasGame,
}
