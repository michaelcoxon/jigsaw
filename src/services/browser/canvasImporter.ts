import { MAX_PICTURE_SIDE as MAX_SIDE } from '../../core/limits'
import { titleOf } from '../../core/titles'
import type { SourceImporter } from '../contracts'

const THUMB_SIDE = 128

function render(source: ImageBitmap, width: number, height: number, crop = false) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  // JPEG has no transparency, so see-through areas become white.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  const scale = crop ? Math.max(width / source.width, height / source.height) : width / source.width
  const w = source.width * scale
  const h = crop ? source.height * scale : height
  ctx.drawImage(source, (width - w) / 2, (height - h) / 2, w, h)
  return canvas
}

const thumbnailOf = (source: ImageBitmap) =>
  render(source, THUMB_SIDE, THUMB_SIDE, true).toDataURL('image/jpeg', 0.8)

export const canvasImporter: SourceImporter = {
  // The browser decides what it can open.
  accepts: () => true,

  async open(blob) {
    const source = await createImageBitmap(blob)
    const { width, height } = source
    const thumbnail = thumbnailOf(source)
    source.close()
    return { blob, facts: { imageWidth: width, imageHeight: height }, thumbnail }
  },

  async import(file) {
    let source: ImageBitmap
    try {
      source = await createImageBitmap(file)
    } catch {
      throw new Error(`This browser can’t open “${file.name}”. Try a JPEG, PNG or WebP image.`)
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height))
    const width = Math.max(1, Math.round(source.width * scale))
    const height = Math.max(1, Math.round(source.height * scale))
    const canvas = render(source, width, height)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92))
    if (!blob) throw new Error('This image could not be processed. Try a smaller one.')
    const thumbnail = thumbnailOf(source)
    source.close()
    return {
      blob,
      facts: { imageWidth: width, imageHeight: height },
      thumbnail,
      suggestedTitle: titleOf(file.name),
    }
  },
}
