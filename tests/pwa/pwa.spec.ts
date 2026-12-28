import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { build } from 'vite'
import { ballGlb } from '../helpers/ball'

/**
 * The service worker exists only in builds, so these tests build the app twice, as an old and a new
 * version, and serve them from a subfolder as GitHub Pages does.
 */
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

let folder: string
let server: Server
let site: string
/** What the server has right now, or null when it can't be reached. */
let deployed: 'old' | 'new' | null

// For the 3D test: the browser uses the computer's graphics card if there is one.
test.use({ launchOptions: { args: ['--enable-gpu'] } })
// The tests share the server, so they take turns.
test.describe.configure({ mode: 'default' })

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'jigsaw-pwa-'))
  for (const version of ['old', 'new']) {
    await build({
      logLevel: 'error',
      build: { outDir: join(folder, version), emptyOutDir: true },
      plugins: [{ name: 'version', transformIndexHtml: (html) => html.replace('<title>Jigsaw', `<title>Jigsaw ${version}`) }],
    })
  }
  server = createServer(async (request, response) => {
    if (!deployed) return request.socket.destroy()
    const { pathname } = new URL(request.url!, 'http://localhost')
    const file = join(folder, deployed, pathname.replace(/^\/jigsaw\//, '').replace(/^$/, 'index.html'))
    if (!pathname.startsWith('/jigsaw/') || !existsSync(file)) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(await readFile(file))
  })
  await new Promise<void>((done) => server.listen(0, done))
  site = `http://localhost:${(server.address() as AddressInfo).port}/jigsaw/`
})

test.afterAll(async () => {
  server?.close()
  if (folder) await rm(folder, { recursive: true, force: true })
})

/** The first visit, up to the point where the app no longer needs the server. */
async function visit(page: Page) {
  deployed = 'old'
  await page.goto(site)
  await page.waitForFunction(() => navigator.serviceWorker.controller)
}

async function makePuzzle(page: Page) {
  const url = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 800
    c.height = 600
    c.getContext('2d')!.fillRect(0, 0, 400, 300)
    return c.toDataURL('image/png')
  })
  await page.getByLabel('Choose an image').setInputFiles({ name: 'lake.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') })
  await page.getByLabel('Number of pieces').fill('4')
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await expect(page.getByTestId('board')).toBeVisible()
}

const saved = (page: Page) => page.getByRole('navigation').getByRole('listitem').filter({ hasText: 'lake' })

test('after one visit, puzzles can be made and reopened without a connection', async ({ page }) => {
  await visit(page)
  deployed = null
  await page.reload()
  await makePuzzle(page)
  await page.reload()
  await saved(page).getByRole('button').first().click()
  await expect(page.getByTestId('board')).toBeVisible()
  // The app's own font comes from the cache too.
  expect(await page.evaluate(async () => (await document.fonts.ready, [...document.fonts].some((f) => f.status === 'loaded')))).toBe(true)
})

test('the 3D code is fetched only when it is first used, and then works without a connection', async ({ page }) => {
  test.slow()
  // Without a graphics card, drawing a model takes seconds.
  const slowly = { timeout: 25_000 }
  await visit(page)
  const kept = () =>
    page.evaluate(async () => {
      const all = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => r.url)))
      return all.flat().filter((url) => url.includes('/lazy-')).length
    })
  const model = { name: 'ball.glb', mimeType: 'model/gltf-binary', buffer: ballGlb() }
  expect(await kept()).toBe(0)

  deployed = null
  await page.getByLabel('Choose an image').setInputFiles(model)
  await expect(page.getByRole('alert')).toContainText('couldn’t be downloaded')

  deployed = 'old'
  await page.reload()
  await page.getByLabel('Choose an image').setInputFiles(model)
  await expect(page.getByTestId('preview-whole')).toBeVisible(slowly)
  await expect.poll(kept).toBeGreaterThan(0)

  deployed = null
  await page.reload()
  await page.getByLabel('Choose an image').setInputFiles(model)
  await page.getByRole('button', { name: 'Start puzzle' }).click(slowly)
  await expect(page.getByTestId('board')).toBeVisible(slowly)
})

test('every icon the page and manifest name exists, at the size they say', async ({ page }) => {
  await visit(page)
  const icons = await page.evaluate(async () => {
    const link = (rel: string) => document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)!.href
    const manifest = await (await fetch(link('manifest'))).json()
    const listed = manifest.icons.map((i: { src: string; sizes: string }) => ({ url: new URL(i.src, link('manifest')).href, sizes: i.sizes }))
    return Promise.all(
      [{ url: link('icon'), sizes: null }, { url: link('apple-touch-icon'), sizes: '180x180' }, ...listed].map(async ({ url, sizes }) => {
        const image = new Image()
        image.src = url
        await image.decode()
        return { sizes, actual: sizes && `${image.naturalWidth}x${image.naturalHeight}` }
      }),
    )
  })
  expect(icons).toHaveLength(5)
  for (const { sizes, actual } of icons) expect(actual).toBe(sizes)
})

test('a new version never interrupts a game, and one reload brings it in', async ({ page }) => {
  await visit(page)
  await makePuzzle(page)
  deployed = 'new'
  await page.evaluate(async () => {
    Object.assign(window, { sameLoad: true })
    const takenOver = new Promise((done, fail) => {
      navigator.serviceWorker.addEventListener('controllerchange', done, { once: true })
      setTimeout(() => fail(new Error('The new version never took over')), 10_000)
    })
    await (await navigator.serviceWorker.getRegistration())!.update()
    await takenOver
  })
  // Nothing should happen, so there is nothing to wait for but time.
  await page.waitForTimeout(1000)
  expect(await page.evaluate(() => 'sameLoad' in window)).toBe(true)
  await expect(page.getByTestId('board')).toBeVisible()
  await expect(page).toHaveTitle('Jigsaw old')

  await page.reload()
  await expect(page).toHaveTitle('Jigsaw new')
  await expect(saved(page)).toBeVisible()
})
