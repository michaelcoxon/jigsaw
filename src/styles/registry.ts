import type { EdgeShape, PuzzleStyle } from '../core/contracts'
import { classic2d } from './classic2d'
import { shell3d } from './shell3d'

/** Add new puzzle styles here. New edge shapes go in a style's `shapes`. */
export const styles: readonly PuzzleStyle[] = [classic2d, shell3d]

/** Throws for unknown ids: silently swapping the style would change a saved puzzle's cut. */
export function resolveStyle(styleId: string, shapeId: string): { style: PuzzleStyle; shape: EdgeShape } {
  const style = styles.find((s) => s.id === styleId)
  const shape = style?.shapes.find((s) => s.id === shapeId)
  if (!style || !shape) throw new Error(`Unknown puzzle style "${styleId}/${shapeId}"`)
  return { style, shape }
}
