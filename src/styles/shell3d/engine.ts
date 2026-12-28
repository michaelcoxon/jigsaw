import { Quaternion } from 'three'
import type { OpenSource } from '../../core/contracts'
import { createModelGame } from './modelGame'
import { layOut, skinIndex, spreadCentres } from './layout'
import { loadModel, type LoadedModel } from './loadModel'
import { firstTurn, previewDetail, previewWhole, turnBy } from './preview'
import { wrap } from './skin'
import type { Model } from './slice'
import { ballCamera, createScene, dragToTurn, modelMesh, studio } from './studio'

/** A model with its skin, ready to cut. */
export type CuttableModel = LoadedModel & Model

/** More pieces than this share being in separate scraps means the model is too thin or branching. */
const TOO_SCATTERED = 0.12

export async function openModel(source: Blob): Promise<OpenSource> {
  const loaded = await loadModel(source)
  const corners = new Float32Array(loaded.surfaces.reduce((sum, s) => sum + s.positions.length, 0))
  let filled = 0
  for (const { positions } of loaded.surfaces) {
    corners.set(positions, filled)
    filled += positions.length
  }
  const skin = wrap(corners)
  const model: CuttableModel = { ...loaded, skin, find: skinIndex(skin) }
  const turn = firstTurn()
  // Changing the pieces' shape keeps their centres, which take the longest to work out.
  let centres: { key: string; chosen: number[] } | null = null
  return {
    cut(settings) {
      const key = `${settings.targetPieces} ${settings.seed}`
      if (centres?.key !== key) centres = { key, chosen: spreadCentres(model.skin, settings.targetPieces, settings.seed) }
      const layout = layOut(model.skin, model.find, centres.chosen, settings)
      return {
        aspect: 1,
        warning:
          layout.scattered > TOO_SCATTERED
            ? 'This model has thin or separate parts, so some pieces are made of several scraps. Turn it to check the cuts, or try fewer pieces or a more solid model.'
            : null,
        preview: (options) => (options.mode === 'whole' ? previewWhole(model, layout, options, turn) : previewDetail(model, layout, options)),
        createGame: (options) => createModelGame(model, layout, options),
      }
    },

    showReference(host) {
      const { draw, surroundings } = studio()
      const { scene } = createScene(surroundings)
      const mesh = modelMesh(model)
      scene.add(mesh)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 640
      // The browser scales it down. Its own size is only the most it can be.
      canvas.style.width = '60vh'
      canvas.style.aspectRatio = '1'
      canvas.setAttribute('role', 'img')
      canvas.setAttribute('aria-label', 'The finished model. Drag to turn it.')
      const own = new Quaternion().copy(firstTurn())
      const camera = ballCamera(model.radius)
      const render = () => {
        mesh.quaternion.copy(own)
        draw(canvas, [{ scene, camera }])
      }
      render()
      host.append(canvas)
      const stop = dragToTurn(canvas, (dx, dy) => {
        const size = canvas.clientWidth || 1
        turnBy(own, (dx / size) * 4, (dy / size) * 4)
        render()
      })
      return () => {
        stop()
        canvas.remove()
        mesh.geometry.dispose()
      }
    },

    close: () => model.dispose(),
  }
}

/** A small picture of a model for the list. */
export async function modelThumbnail(source: Blob) {
  const model = await loadModel(source)
  const { draw, surroundings } = studio()
  const { scene } = createScene(surroundings)
  const mesh = modelMesh(model)
  mesh.quaternion.copy(firstTurn())
  scene.add(mesh)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  draw(canvas, [{ scene, camera: ballCamera(model.radius * 0.85) }], '#dde2e0')
  mesh.geometry.dispose()
  model.dispose()
  return canvas.toDataURL('image/jpeg', 0.8)
}
