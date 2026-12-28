import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { ballGlb } from '../helpers/ball'

type Vec = { x: number; y: number }
interface Hook {
  pieces: number
  neighbours(id: number): number[]
  inAir(): number[]
  together(id: number): number[]
  still(): boolean
  handle(id: number): Vec | null
  landing(id: number): Vec | null
  meeting(id: number, anchor: number): Vec | null
  spot(id: number): Vec & { facing: [number, number, number]; radius: number }
}
const hook = <T>(page: Page, read: (h: Hook, a: number, b: number) => T, a = 0, b = 0) =>
  page.evaluate(
    ([source, i, j]) => new Function('h', 'a', 'b', `return (${source})(h, a, b)`)((window as never as { __jigsaw: Hook }).__jigsaw, i, j),
    [read.toString(), a, b] as const,
  ) as Promise<T>

/** Without a graphics card, as on most test machines, drawing a model takes seconds. */
const slowly = { timeout: 25_000 }

test.beforeEach(() => test.slow())
// Pieces then move at once, instead of over many slowly drawn frames.
// The browser uses the computer's graphics card if there is one.
test.use({ contextOptions: { reducedMotion: 'reduce' }, launchOptions: { args: ['--enable-gpu'] } })

const ball = { name: 'garden_ball.glb', mimeType: 'model/gltf-binary', buffer: ballGlb() }
const progress = (page: Page) => page.getByTestId('progress')
const still = (page: Page) => expect.poll(() => hook(page, (h) => h.still()), slowly).toBe(true)

async function start(page: Page) {
  await page.goto('/')
  await page.getByLabel('Choose an image').setInputFiles(ball)
  await expect(page.getByLabel('Name')).toHaveValue('garden ball', slowly)
  await page.getByLabel('Number of pieces').fill('12')
  await page.getByLabel('Seed', { exact: true }).fill('5')
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await expect(page.getByTestId('board')).toBeVisible(slowly)
  await still(page)
}

async function drag(page: Page, from: Vec, to: Vec) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2)
  await page.mouse.move(to.x, to.y, { steps: 3 })
  await page.mouse.up()
  await still(page)
}

async function doubleTap(page: Page, id: number) {
  const { x, y } = (await hook(page, (h, i) => h.handle(i), id))!
  if (test.info().project.name === 'mobile') {
    await page.touchscreen.tap(x, y)
    await page.touchscreen.tap(x, y)
  } else await page.mouse.dblclick(x, y)
  await still(page)
}

/** Turns what is in the air until a piece's place faces the player. */
async function turnTo(page: Page, id: number) {
  const box = (await page.getByTestId('board').boundingBox())!
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  for (let i = 0; i < 6; i++) {
    const { facing: [x, y, z], radius } = await hook(page, (h, n) => h.spot(n), id)
    if (z > 0.85) return
    const far = (angle: number) => Math.max(-0.9, Math.min(0.9, angle)) * radius
    const [dx, dy] = [far(-Math.atan2(x, z)), far(Math.asin(Math.max(-1, Math.min(1, y))))]
    await drag(page, { x: middle.x - dx / 2, y: middle.y - dy / 2 }, { x: middle.x + dx / 2, y: middle.y + dy / 2 })
  }
}

async function build(page: Page, id: number) {
  await turnTo(page, id)
  const from = await hook(page, (h, i) => h.handle(i), id)
  const to = await hook(page, (h, i) => h.landing(i), id)
  expect(from, `piece ${id} can be picked up`).not.toBeNull()
  expect(to, `the place for piece ${id} can be seen`).not.toBeNull()
  await drag(page, from!, to!)
}

const nextTo = (page: Page) =>
  hook(page, (h) => {
    const built = h.inAir()
    return [...Array(h.pieces).keys()].find((i) => !built.includes(i) && h.neighbours(i).some((n) => built.includes(n)))
  })

test('a model is cut, built in the air and finished', async ({ page }) => {
  await start(page)
  await expect(page.getByRole('timer')).toHaveText('0:00')
  await doubleTap(page, 0)
  expect(await hook(page, (h) => h.inAir())).toEqual([0])
  for (let id = await nextTo(page); id !== undefined; id = await nextTo(page)) {
    await build(page, id)
    expect(await hook(page, (h) => h.inAir())).toContain(id)
  }
  await expect(page.getByRole('dialog', { name: 'Puzzle complete' })).toBeVisible()
  await page.getByRole('button', { name: 'See the model' }).click()
  await expect(progress(page)).toContainText('100%')
})

test('double-tapping lifts, swaps and puts back', async ({ page }) => {
  await start(page)
  await doubleTap(page, 3)
  expect(await hook(page, (h) => h.inAir())).toEqual([3])
  await doubleTap(page, 7)
  expect(await hook(page, (h) => h.inAir())).toEqual([7])
  await doubleTap(page, 7)
  expect(await hook(page, (h) => h.inAir())).toEqual([])
})

test('a piece dropped in the wrong place goes back to the table', async ({ page }) => {
  await start(page)
  await doubleTap(page, 0)
  const id = (await nextTo(page))!
  const before = (await hook(page, (h, i) => h.handle(i), id))!
  // The middle of the lifted piece is certainly not where another belongs.
  await drag(page, before, await hook(page, (h) => h.spot(0)))
  expect(await hook(page, (h) => h.inAir())).toEqual([0])
  const after = (await hook(page, (h, i) => h.handle(i), id))!
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(2)
  await expect(progress(page)).toHaveText(/^0%/)
})

test('pieces join on the table, and are lifted and saved together', async ({ page }) => {
  await start(page)
  const pair = await hook(page, (h) => {
    for (let a = 0; a < h.pieces; a++) for (const b of h.neighbours(a)) if (h.meeting(a, b)) return [a, b]
    return null
  })
  expect(pair).not.toBeNull()
  const [a, b] = pair!
  const from = (await hook(page, (h, i) => h.handle(i), a))!
  const move = (await hook(page, (h, i, j) => h.meeting(i, j), a, b))!
  await drag(page, from, { x: from.x + move.x, y: from.y + move.y })
  expect((await hook(page, (h, i) => h.together(i), a)).toSorted()).toEqual([a, b].toSorted())
  await expect(progress(page)).not.toHaveText(/^0%/)
  await doubleTap(page, a)
  expect((await hook(page, (h) => h.inAir())).toSorted()).toEqual([a, b].toSorted())

  await page.waitForTimeout(800) // Saving waits for a quiet moment.
  await page.reload()
  const saved = page.getByRole('navigation').getByRole('button', { name: /garden ball/ }).and(page.locator(':not([aria-haspopup])'))
  if (test.info().project.name === 'mobile') {
    await page.getByRole('button', { name: 'Open menu' }).click()
    await saved.tap() // Only a tap closes the list.
  } else await saved.click()
  await page.getByRole('button', { name: 'Resume puzzle' }).click()
  await still(page)
  expect((await hook(page, (h) => h.inAir())).toSorted()).toEqual([a, b].toSorted())
})

test('an exported 3D puzzle opens again with the same pieces', async ({ page, browser }) => {
  await start(page)
  const cut = (p: Page) => hook(p, (h) => [...Array(h.pieces).keys()].map((i) => h.neighbours(i)))
  const expected = await cut(page)
  await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('navigation').getByRole('button', { name: /^Actions for/ }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Export' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('garden ball.jigsaw3d')
  const buffer = await readFile(await file.path())

  const elsewhere = await (await browser.newContext()).newPage()
  await elsewhere.goto(new URL('/', page.url()).href)
  await elsewhere.getByLabel('Choose an image').setInputFiles({ name: 'garden ball.jigsaw3d', mimeType: '', buffer })
  await expect(elsewhere.getByTestId('board')).toBeVisible(slowly)
  expect(await cut(elsewhere)).toEqual(expected)
  await elsewhere.context().close()
})

test('models that can’t be used say why, and never contact another address', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (r) => asked.push(r.url()))
  await page.goto('/')
  const refused = async (name: string, buffer: Buffer, reason: string) => {
    await page.getByLabel('Choose an image').setInputFiles({ name, mimeType: 'model/gltf-binary', buffer })
    await expect(page.getByRole('alert')).toContainText(reason, slowly)
  }
  await refused('a.glb', Buffer.from('not a model'), 'damaged')
  await refused('b.glb', ballGlb({ extensionsUsed: ['KHR_draco_mesh_compression'] }), 'compressed')
  await refused('c.glb', ballGlb({ images: [{ uri: 'https://elsewhere.test/a.png' }] }), 'other files')
  // Three.js would use the second description, and would read a list written as an object.
  const outside = { images: [{ uri: 'https://elsewhere.test/b.png' }], textures: [{ source: 0 }], materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }] }
  const [first, second] = [ballGlb(), ballGlb(outside)]
  const twice = Buffer.concat([first, second.subarray(12)])
  twice.writeUInt32LE(twice.length, 8)
  await refused('two.glb', twice, 'damaged')
  await refused('object.glb', ballGlb({ ...outside, images: { 0: outside.images[0] } }), 'damaged')
  await refused('d.glb', ballGlb({ scenes: [{ nodes: [] }] }), 'nothing to cut')
  await refused('e.gltf', Buffer.from('{}'), 'single .glb')
  expect(asked.filter((url) => url.includes('elsewhere'))).toEqual([])
})
