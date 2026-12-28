import { titleOf } from '../../core/titles'
import { loadEngine } from '../../styles/shell3d/loadEngine'
import type { PuzzleSource, SourceImporter } from '../contracts'

const MAX_BYTES = 50_000_000

/** A model is stored exactly as it came. */
async function open(blob: Blob): Promise<PuzzleSource> {
  const { modelThumbnail } = await loadEngine()
  return { blob, facts: {}, thumbnail: await modelThumbnail(blob) }
}

export const modelImporter: SourceImporter = {
  accepts: ({ name, type }) => /\.gl(b|tf)$/i.test(name) || type.startsWith('model/'),
  open,

  async import(file) {
    if (/\.gltf$/i.test(file.name)) throw new Error('This model is spread over several files. Export it as a single .glb file, then try again.')
    if (file.size > MAX_BYTES) throw new Error(`“${file.name}” is larger than 50 MB. Try a smaller model.`)
    const blob = new Blob([file], { type: 'model/gltf-binary' })
    return { ...(await open(blob)), suggestedTitle: titleOf(file.name) }
  },
}
