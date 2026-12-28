import type { PuzzleStyle } from '../../core/contracts'
import { gridLayout } from '../classic2d/gridLayout'
import { knobEdge } from '../classic2d/knobEdge'
import { loadEngine } from './loadEngine'

/** A model's surface, cut into curved pieces. The heavy parts load when the first model is opened. */
export const shell3d: PuzzleStyle = {
  id: 'shell-3d',
  name: '3D shell',
  source: 'model',
  noun: 'model',
  pieces: { min: 12, max: 200, initial: 50 },
  shapes: [knobEdge],
  uses: [],

  // The cutter always makes exactly as many pieces as it is asked for.
  plan: (_, targetPieces) => ({ pieceCount: targetPieces, label: 'cut around the model' }),
  readFacts: () => ({}),
  open: async (source) => (await loadEngine()).openModel(source),
  samplePiece: (settings) => gridLayout.cut({ ...settings, targetPieces: 9, imageWidth: 1, imageHeight: 1 }).pieces[4].outline,
}
