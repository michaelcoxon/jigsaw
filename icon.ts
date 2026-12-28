import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import type { Plugin } from 'vite'

/**
 * Every icon the app has is made here from `icon.svg`, while building and on the dev server.
 * To change the icon, replace that file. On tiles the drawing is measured and centred, but the
 * browser tab shows the file as it is, so keep its margins small.
 * Parts drawn in `currentColor` take the colours below. Any other colours are kept as they are.
 */
const SOURCE = new URL('./icon.svg', import.meta.url)

/** The drawing on its own, in the browser tab. */
const TAB_COLOR = '#2f6f5e'
/** The drawing on a tile, once installed. */
const TILE = { background: '#2f6f5e', drawing: '#f7f8f8' }

interface Tile {
  name: string
  size: number
  /** How much of the tile's width or height the drawing fills. */
  fill: number
  /** Corner radius, as a share of the size. None where the device rounds the corners itself. */
  radius: number
  purpose?: 'maskable'
}

/** Listed in the manifest, for Android, Windows, macOS and ChromeOS. */
const manifestTiles: readonly Tile[] = [
  { name: 'icon-192', size: 192, fill: 0.62, radius: 0.2 },
  { name: 'icon-512', size: 512, fill: 0.62, radius: 0.2 },
  // Android cuts these to its own shape, keeping only the middle 80%.
  { name: 'icon-maskable-512', size: 512, fill: 0.5, radius: 0, purpose: 'maskable' },
]
/** For the iPhone and iPad home screen, which ignores the manifest's icons. */
const appleTile: Tile = { name: 'apple-touch-icon', size: 180, fill: 0.56, radius: 0 }

const drawing = (color: string) => readFileSync(SOURCE, 'utf8').replaceAll('currentColor', color)

/** Part of the names in the manifest, because installed apps look for a new icon only when its address changes. */
const version = () =>
  createHash('sha256').update(drawing(TILE.drawing)).update(JSON.stringify([TILE, manifestTiles])).digest('hex').slice(0, 8)

const manifestFile = (tile: Tile) => `${tile.name}-${version()}.png`

async function draw({ size, fill, radius }: Tile): Promise<Buffer> {
  const inner = Math.round(size * fill)
  // Drawn large first, then cut to its edges, so that any margins in the file make no difference.
  const large = await sharp(Buffer.from(drawing(TILE.drawing)), { density: 2400 }).resize(2048, 2048, { fit: 'inside' }).png().toBuffer()
  const trimmed = await sharp(large).trim({ background: 'transparent', threshold: 0 }).png().toBuffer()
  const art = await sharp(trimmed).resize(inner, inner, { fit: 'inside' }).png().toBuffer()
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" rx="${size * radius}" fill="${TILE.background}"/></svg>`
  return sharp(Buffer.from(tile)).composite([{ input: art, gravity: 'centre' }]).png().toBuffer()
}

/** Every generated file, by name. */
const files = (): Record<string, () => Promise<Buffer | string>> => ({
  'favicon.svg': async () => drawing(TAB_COLOR),
  [`${appleTile.name}.png`]: () => draw(appleTile),
  ...Object.fromEntries(manifestTiles.map((tile) => [manifestFile(tile), () => draw(tile)])),
})

/** The `icons` of the web app manifest. */
export const manifestIcons = () =>
  manifestTiles.map((tile) => ({
    src: manifestFile(tile),
    sizes: `${tile.size}x${tile.size}`,
    type: 'image/png',
    ...(tile.purpose && { purpose: tile.purpose }),
  }))

/** Makes the icon files and links them from the page. */
export const icons = (): Plugin => ({
  name: 'icons',
  configureServer(server) {
    server.middlewares.use(async (request, response, next) => {
      const name = request.url?.split('?')[0].slice(1) ?? ''
      const make = files()[name]
      if (!make) return next()
      try {
        const content = await make()
        response.setHeader('Content-Type', name.endsWith('.svg') ? 'image/svg+xml' : 'image/png')
        response.setHeader('Cache-Control', 'no-cache')
        response.end(content)
      } catch (error) {
        next(error)
      }
    })
  },
  async generateBundle() {
    for (const [fileName, make] of Object.entries(files())) {
      this.emitFile({ type: 'asset', fileName, source: await make() })
    }
  },
  transformIndexHtml: () => [
    { tag: 'link', attrs: { rel: 'icon', href: './favicon.svg' }, injectTo: 'head' },
    { tag: 'link', attrs: { rel: 'apple-touch-icon', href: `./${appleTile.name}.png` }, injectTo: 'head' },
  ],
})
