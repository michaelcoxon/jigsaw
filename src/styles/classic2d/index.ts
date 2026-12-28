import type { PuzzleStyle } from '../../core/contracts'
import { MAX_PICTURE_SIDE, MAX_PIECES, MIN_PIECES } from '../../core/limits'
import { createCanvasGame } from './canvasGame'
import { gridLayout } from './gridLayout'
import { knobEdge } from './knobEdge'
import { drawPreview } from './sprites'

/** A picture's size, which the grid follows. */
type PictureFacts = { imageWidth: number; imageHeight: number }

export const classic2d: PuzzleStyle = {
  id: 'classic-2d',
  name: 'Classic',
  source: 'picture',
  noun: 'picture',
  pieces: { min: MIN_PIECES, max: MAX_PIECES, initial: 100 },
  shapes: [knobEdge],
  uses: ['holes', 'seams', 'bevel'],

  plan: (facts, targetPieces) => gridLayout.plan({ ...(facts as PictureFacts), targetPieces }),

  readFacts({ imageWidth, imageHeight }) {
    const side = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_PICTURE_SIDE
    return side(imageWidth) && side(imageHeight) ? { imageWidth, imageHeight } : null
  },

  async open(source, facts) {
    const { imageWidth, imageHeight } = facts as PictureFacts
    const image = await createImageBitmap(source)
    return {
      cut(settings) {
        const cut = gridLayout.cut({ ...settings, imageWidth, imageHeight })
        return {
          aspect: cut.width / cut.height,
          warning: null,
          preview: (options) => drawPreview({ ...options, image, cut }),
          createGame: (options) => createCanvasGame(image, cut, options),
        }
      },
      showReference(host) {
        const url = URL.createObjectURL(source)
        const picture = new Image()
        picture.src = url
        picture.alt = 'The finished picture'
        host.append(picture)
        return () => {
          picture.remove()
          URL.revokeObjectURL(url)
        }
      },
      close: () => image.close(),
    }
  },

  samplePiece: (settings) => gridLayout.cut({ ...settings, targetPieces: 9, imageWidth: 1, imageHeight: 1 }).pieces[4].outline,
}
