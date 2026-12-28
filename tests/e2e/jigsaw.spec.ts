import { expect, test, type Page } from '@playwright/test'

type Vec = { x: number; y: number }
interface Hook {
  pieces: number
  zoom(): number
  point(id: number): Vec
  solved(id: number): Vec
}
const hook = <T>(page: Page, read: (h: Hook, id: number) => T, id = 0) =>
  page.evaluate(
    ([source, i]) => new Function('h', 'id', `return (${source})(h, id)`)((window as never as { __jigsaw: Hook }).__jigsaw, i),
    [read.toString(), id] as const,
  ) as Promise<T>

/** A photo-like test picture, drawn in the page so no fixture file is needed. */
async function picture(page: Page, width = 1200, height = 900) {
  const url = await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d')!
    const sky = g.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#2b5fa8')
    sky.addColorStop(0.55, '#f3b98a')
    sky.addColorStop(0.56, '#2e6b62')
    sky.addColorStop(1, '#143a3a')
    g.fillStyle = sky
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#fff1c9'
    g.beginPath()
    g.arc(w * 0.7, h * 0.35, h * 0.1, 0, 7)
    g.fill()
    return c.toDataURL('image/png')
  }, [width, height])
  return { name: 'evening_lake.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') }
}

async function setUp(page: Page, pieces: number) {
  await page.goto('/')
  await page.getByLabel('Choose an image').setInputFiles(await picture(page))
  await expect(page.getByLabel('Name')).toHaveValue('evening lake')
  await page.getByLabel('Number of pieces').fill(String(pieces))
}

async function start(page: Page, pieces: number) {
  await setUp(page, pieces)
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await expect(page.getByTestId('board')).toBeVisible()
}

/** Drags one piece so it sits correctly against another. */
async function joinTo(page: Page, id: number, anchor: number) {
  const [from, at, zoom, a, b] = [
    await hook(page, (h, i) => h.point(i), id),
    await hook(page, (h, i) => h.point(i), anchor),
    await hook(page, (h) => h.zoom()),
    await hook(page, (h, i) => h.solved(i), id),
    await hook(page, (h, i) => h.solved(i), anchor),
  ]
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(at.x + (a.x - b.x) * zoom + 2, at.y + (a.y - b.y) * zoom - 2, { steps: 6 })
  await page.mouse.up()
}

async function solve(page: Page) {
  const total = await hook(page, (h) => h.pieces)
  for (let id = 1; id < total; id++) await joinTo(page, id, id - 1 === 1 ? 0 : id - 1)
}

const progress = (page: Page) => page.getByTestId('progress')
const openMenu = async (page: Page) => {
  const menu = page.getByRole('button', { name: 'Open menu' })
  if (await menu.isVisible()) await menu.click()
}

test('uploads, plays to completion and records the time', async ({ page }) => {
  await start(page, 4)
  await expect(page.getByRole('timer')).toHaveText('0:00')
  await page.waitForTimeout(1200)
  await expect(page.getByRole('timer')).toHaveText('0:00') // The clock waits for the first move.
  await joinTo(page, 1, 0)
  await expect(progress(page)).toContainText('33%')
  await solve(page)
  await expect(page.getByRole('dialog', { name: 'Puzzle complete' })).toBeVisible()
  await page.getByRole('button', { name: 'See tries' }).click()
  await expect(page.getByTestId('try')).toHaveCount(1)
  await expect(page.getByTestId('try')).toContainText('Best')
})

test('progress survives a reload and opens paused', async ({ page }) => {
  await start(page, 4)
  await joinTo(page, 1, 0)
  await expect(progress(page)).toContainText('33%')
  await page.waitForTimeout(800)
  await page.reload()
  await openMenu(page)
  await page.getByRole('button', { name: /evening lake/ }).click()
  await expect(page.getByTestId('paused')).toBeVisible()
  await expect(progress(page)).toContainText('33%')
  await page.getByRole('button', { name: 'Resume puzzle' }).click()
  await expect(page.getByTestId('paused')).toBeHidden()
  await solve(page)
  await expect(page.getByRole('dialog', { name: 'Puzzle complete' })).toBeVisible()
})

test('pausing stops the clock', async ({ page }) => {
  await start(page, 4)
  await joinTo(page, 1, 0)
  await expect(page.getByRole('timer')).toHaveText('0:01')
  await page.getByRole('button', { name: 'Pause' }).click()
  const stopped = await page.getByRole('timer').textContent()
  await page.waitForTimeout(1500)
  await expect(page.getByRole('timer')).toHaveText(stopped!)
})

test('retrying the same or a new cut keeps one puzzle and its history', async ({ page }) => {
  await start(page, 4)
  const before = await hook(page, (h) => h.point(0))
  await joinTo(page, 1, 0)
  await page.getByRole('button', { name: 'Retry puzzle' }).click()
  await page.getByRole('button', { name: /^Same cut/ }).click()
  await expect(progress(page)).toContainText('0%')
  await expect.poll(() => hook(page, (h) => h.point(0))).toEqual(before)

  await joinTo(page, 1, 0)
  await expect(progress(page)).toContainText('33%')
  await page.getByRole('button', { name: 'Retry puzzle' }).click()
  await page.getByRole('button', { name: /^New cut/ }).click()
  await expect(progress(page)).toContainText('0%')
  await expect.poll(() => hook(page, (h) => h.point(0))).not.toEqual(before)

  await page.getByRole('button', { name: 'Tries', exact: true }).click()
  await expect(page.getByTestId('try')).toHaveCount(3)
  await expect(page.getByText('Unfinished, 33% joined')).toHaveCount(2)
  await expect(page.getByText('This is a trial to decide how tries should be compared.')).toBeVisible()
  await page.getByRole('button', { name: 'By cut' }).click()
  await expect(page.getByRole('heading', { name: /^Cut \d/ })).toHaveCount(2)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await openMenu(page)
  await expect(page.getByRole('navigation').getByRole('listitem')).toHaveCount(1)
})

test('new settings start from the old ones and make a separate puzzle that survives deleting the first', async ({ page }) => {
  await setUp(page, 12)
  await page.getByRole('button', { name: 'Bulbous' }).click()
  const seed = await page.getByLabel('Seed', { exact: true }).inputValue()
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await page.getByRole('button', { name: 'Retry puzzle' }).click()
  await page.getByRole('button', { name: /^New settings/ }).click()

  await expect(page.getByLabel('Seed', { exact: true })).toHaveValue(seed)
  await expect(page.getByLabel('Number of pieces')).toHaveValue('12')
  await expect(page.getByRole('button', { name: 'Bulbous' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Name').fill('Copy')
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await expect(page.getByRole('heading', { name: 'Copy' })).toBeVisible()

  await openMenu(page)
  const nav = page.getByRole('navigation')
  await expect(nav.getByRole('listitem')).toHaveCount(2)
  await nav.getByRole('button', { name: /evening lake/ }).click()
  await openMenu(page)
  await nav.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete puzzle' }).click()
  await openMenu(page)
  await expect(nav.getByRole('listitem')).toHaveCount(1)
  await nav.getByRole('button', { name: /Copy/ }).click()
  await expect(page.getByTestId('board')).toBeVisible()
})

test('rejects files that are not images', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Choose an image').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') })
  await expect(page.getByRole('alert')).toContainText('notes.txt')
  await expect(page.getByRole('button', { name: 'Start puzzle' })).toBeDisabled()
})

test('the playing surface is remembered', async ({ page }) => {
  await start(page, 4)
  await page.getByRole('button', { name: 'Playing surface' }).click()
  await page.getByRole('button', { name: 'Navy' }).click()
  await page.getByRole('button', { name: 'Wood' }).click()
  await page.reload()
  await openMenu(page)
  await page.getByRole('button', { name: /evening lake/ }).click()
  await page.getByRole('button', { name: 'Playing surface' }).click()
  await expect(page.getByRole('button', { name: 'Navy' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Wood' })).toHaveAttribute('aria-pressed', 'true')
})

test('two fingers zoom the board', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only')
  await start(page, 12)
  const before = await hook(page, (h) => h.zoom())
  const box = (await page.getByTestId('board').boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', gap: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: cx - gap, y: cy, id: 1 }, { x: cx + gap, y: cy, id: 2 }],
    })
  await touch('touchStart', 30)
  for (const gap of [40, 60, 80, 90]) await touch('touchMove', gap)
  await touch('touchEnd', 0)
  expect(await hook(page, (h) => h.zoom())).toBeGreaterThan(before * 2)
})

test('500 pieces stay smooth while dragging', async ({ page }) => {
  await start(page, 500)
  const total = await hook(page, (h) => h.pieces)
  expect(total).toBeGreaterThan(450)
  const p = await hook(page, (h) => h.point(0))
  await page.mouse.move(p.x, p.y)
  await page.mouse.down()
  const frames = page.evaluate(
    () =>
      new Promise<number>((done) => {
        const times: number[] = []
        const step = (t: number) => (times.push(t) < 40 ? requestAnimationFrame(step) : done(median(times)))
        const median = (ts: number[]) => ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b)[19]
        requestAnimationFrame(step)
      }),
  )
  await page.mouse.move(p.x + 120, p.y + 120, { steps: 40 })
  await page.mouse.up()
  const median = await frames
  test.info().annotations.push({ type: 'median frame', description: `${median.toFixed(1)}ms` })
  console.log(`median frame ${median.toFixed(1)}ms`)
  expect(median).toBeLessThan(50)
})
