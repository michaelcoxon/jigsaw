import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

type Vec = { x: number; y: number }
interface Hook {
  pieces: number
  zoom(): number
  point(id: number): Vec
  solved(id: number): Vec
  hole(id: number): (Vec & { depth: number }) | null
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
  // In a few shuffles a loose piece already lies where a group will grow, and rightly joins it.
  await page.getByLabel('Seed', { exact: true }).fill('5')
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
const list = (page: Page) => page.getByRole('navigation')
/** Retries, because a list that is still sliding shut looks open for a moment. */
const openMenu = (page: Page) =>
  expect(async () => {
    const settled = () =>
      page.locator('nav').evaluate(async (nav) => {
        // Two frames, so that a slide which is about to begin has begun.
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
        await Promise.allSettled(nav.getAnimations().map((a) => a.finished))
      })
    await settled()
    if (!(await list(page).isVisible())) await page.getByRole('button', { name: 'Open menu' }).click({ timeout: 1000 })
    await settled()
    await expect(list(page)).toBeVisible({ timeout: 1 })
  }).toPass()
/** Picks a puzzle the way each device does: touch closes the list, a mouse leaves it open. */
const pick = async (page: Page, name: RegExp) => {
  const puzzle = list(page).getByRole('button', { name }).and(page.locator(':not([aria-haspopup])'))
  if (test.info().project.name === 'mobile') await puzzle.tap()
  else await puzzle.click()
}
/** Chooses from the menu beside a puzzle, or beside the open one. */
const act = async (page: Page, title: string | null, action: string) => {
  const row = list(page).getByRole('listitem').filter({ has: page.locator('[aria-current]') })
  await (title === null ? row.getByRole('button', { name: /^Actions for/ }) : list(page).getByRole('button', { name: `Actions for ${title}`, exact: true })).click()
  await list(page).getByRole('menuitem', { name: action }).click()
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
  await pick(page, /evening lake/)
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

test('the same pieces add a try, and new pieces make a separate puzzle', async ({ page }) => {
  await start(page, 4)
  const before = await hook(page, (h) => h.point(0))
  await joinTo(page, 1, 0)
  await page.getByRole('button', { name: 'Retry puzzle' }).click()
  await page.getByRole('button', { name: /^Same pieces/ }).click()
  await expect(progress(page)).toContainText('0%')
  await expect.poll(() => hook(page, (h) => h.point(0))).toEqual(before)

  await joinTo(page, 1, 0)
  await expect(progress(page)).toContainText('33%')
  await page.getByRole('button', { name: 'Retry puzzle' }).click()
  await page.getByRole('button', { name: /^New pieces/ }).click()
  await expect(page.getByRole('heading', { name: 'evening lake 2' })).toBeVisible()
  await expect(progress(page)).toContainText('0%')
  await expect.poll(() => hook(page, (h) => h.point(0))).not.toEqual(before)
  await page.getByRole('button', { name: 'Tries', exact: true }).click()
  await expect(page.getByTestId('try')).toHaveCount(1)
  await page.getByRole('button', { name: 'Close', exact: true }).click()

  // The original keeps its tries and the game that was under way.
  await openMenu(page)
  await expect(list(page).getByRole('listitem')).toHaveCount(2)
  await pick(page, /33% joined/)
  await expect(page.getByRole('heading', { name: 'evening lake', exact: true })).toBeVisible()
  await expect(progress(page)).toContainText('33%')
  await page.getByRole('button', { name: 'Resume puzzle' }).click()
  await page.getByRole('button', { name: 'Tries', exact: true }).click()
  await expect(page.getByTestId('try')).toHaveCount(2)
  await expect(page.getByText('Unfinished, 33% joined')).toHaveCount(1)
  await expect(page.getByText('In progress, 33% joined')).toHaveCount(1)
})

test('new settings start from the old ones and make a separate puzzle that survives deleting the first', async ({ page }) => {
  await setUp(page, 12)
  await page.getByRole('button', { name: 'Bulbous' }).click()
  const seed = await page.getByLabel('Seed', { exact: true }).inputValue()
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await page.getByRole('button', { name: 'Retry puzzle' }).click()
  await page.getByRole('button', { name: /^New settings/ }).click()

  await expect(page.getByLabel('Seed', { exact: true })).toHaveValue(seed)
  await expect(page.getByLabel('Name')).toHaveValue('evening lake 2')
  await expect(page.getByLabel('Number of pieces')).toHaveValue('12')
  await expect(page.getByRole('button', { name: 'Bulbous' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Name').fill('Copy')
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await expect(page.getByRole('heading', { name: 'Copy' })).toBeVisible()

  await openMenu(page)
  const nav = page.getByRole('navigation')
  await expect(nav.getByRole('listitem')).toHaveCount(2)
  await pick(page, /evening lake/)
  await openMenu(page)
  await act(page, 'evening lake', 'Delete')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete puzzle' }).click()
  await openMenu(page)
  await expect(nav.getByRole('listitem')).toHaveCount(1)
  await pick(page, /Copy/)
  await expect(page.getByTestId('board')).toBeVisible()
})

test('rejects files that are not images', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Choose an image').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') })
  await expect(page.getByRole('alert')).toContainText('notes.txt')
  await expect(page.getByRole('button', { name: 'Start puzzle' })).toBeDisabled()
})

test('each puzzle keeps the background it was made with', async ({ page }) => {
  const colour = () => page.getByTestId('board').evaluate((b) => getComputedStyle(b.parentElement!.parentElement!).backgroundColor)
  const navy = 'rgb(38, 56, 79)'
  await setUp(page, 4)
  await page.getByRole('button', { name: 'Navy' }).click()
  await page.getByRole('button', { name: 'Wood' }).click()
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await expect(page.getByTestId('board')).toBeVisible()
  expect(await colour()).toBe(navy)
  await page.getByRole('button', { name: 'Play settings' }).click()
  const dialog = page.getByRole('dialog', { name: 'Play settings' })
  await expect(dialog.getByRole('group', { name: 'Dragging from a hole' })).toBeVisible()
  await expect(dialog.getByText('Background')).toHaveCount(0) // Puzzles are immutable.

  await setUp(page, 4)
  await page.getByLabel('Name').fill('second')
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await expect(page.getByTestId('board')).toBeVisible()
  expect(await colour()).not.toBe(navy)
  await page.reload()
  await openMenu(page)
  await pick(page, /evening lake/)
  await expect(page.getByTestId('board')).toBeVisible()
  expect(await colour()).toBe(navy)

  await page.getByRole('button', { name: 'Retry puzzle' }).click()
  await page.getByRole('button', { name: /^New settings/ }).click()
  await expect(page.getByRole('button', { name: 'Navy' })).toHaveAttribute('aria-pressed', 'true')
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

test('the puzzle list stays open until you click away from it, and keeps its order', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse only')
  for (const name of ['First', 'Second']) {
    await setUp(page, 4)
    await page.getByLabel('Name').fill(name)
    await page.getByRole('button', { name: 'Start puzzle' }).click()
    await expect(page.getByTestId('board')).toBeVisible()
    await joinTo(page, 1, 0)
    await expect(progress(page)).toContainText('33%')
    await page.waitForTimeout(600)
  }
  await expect(list(page)).toBeHidden()
  const board = await page.getByTestId('board').boundingBox()
  await openMenu(page)
  for (const name of ['First', 'Second', 'First']) {
    await pick(page, new RegExp(name))
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await page.waitForTimeout(600)
    await expect(list(page)).toBeVisible()
    await expect(list(page).getByRole('listitem').first()).toContainText('Second')
  }
  expect(await page.getByTestId('board').boundingBox()).toEqual(board)
  await page.mouse.move(900, 400)
  await page.waitForTimeout(800)
  await expect(list(page)).toBeVisible()
  await act(page, null, 'Rename')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await expect(list(page)).toBeVisible()
  await page.mouse.click(900, 400)
  await expect(list(page)).toBeHidden()
})

test('on touch, picking a puzzle closes the list', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only')
  await start(page, 4)
  await page.getByRole('button', { name: 'Open menu' }).tap()
  await expect(list(page)).toBeVisible()
  await pick(page, /evening lake/)
  await expect(list(page)).toBeHidden()
})

test('a hole drags its own piece, or the one showing through', async ({ page }) => {
  await start(page, 12)
  const zoom = await hook(page, (h) => h.zoom())
  const total = await hook(page, (h) => h.pieces)
  const holes = await Promise.all(Array.from({ length: total }, (_, id) => hook(page, (h, i) => h.hole(i), id)))
  const top = holes.findIndex((h) => h && h.depth > 6)
  const under = top === 0 ? total - 1 : 0
  const at = (id: number) => hook(page, (h, i) => h.point(i), id)
  const drag = async (from: Vec, to: Vec) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 5 })
    await page.mouse.up()
  }
  // Lay the first piece's hole over the middle of the other piece.
  const target = await at(under)
  const offset = { x: holes[top]!.x * zoom, y: holes[top]!.y * zoom }
  await drag(await at(top), { x: target.x - offset.x, y: target.y - offset.y })

  await drag(target, { x: target.x + 15, y: target.y + 15 })
  expect((await at(top)).x).toBeCloseTo(target.x - offset.x + 15, 0)
  expect((await at(under)).x).toBeCloseTo(target.x, 0)
  await drag({ x: target.x + 15, y: target.y + 15 }, target)

  await page.getByRole('button', { name: 'Play settings' }).click()
  await page.getByRole('button', { name: 'Piece you can see' }).click()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await drag(target, { x: target.x + 15, y: target.y + 15 })
  expect((await at(top)).x).toBeCloseTo(target.x - offset.x, 0)
  expect((await at(under)).x).toBeCloseTo(target.x + 15, 0)
})

test('tests can be switched while playing, and explain themselves', async ({ page }) => {
  await start(page, 4)
  await joinTo(page, 1, 0)
  await page.getByRole('button', { name: 'Tests', exact: true }).click()
  const panel = page.getByRole('complementary', { name: 'Tests' })
  await expect(panel.getByText('What is this testing?')).toHaveCount(3)
  const pixels = () => page.evaluate(() => document.querySelector<HTMLCanvasElement>('[data-testid=board]')!.toDataURL())
  const seen = new Set<string>()
  for (const [group, names] of [['Seams between joined pieces', ['Full', 'Faint', 'None']], ['Bevel strength', ['Sharp', 'Softer', 'Soft']]] as const) {
    for (const name of names) {
      const option = panel.getByRole('group', { name: group }).getByRole('button', { name, exact: true })
      await option.click()
      await expect(option).toHaveAttribute('aria-pressed', 'true')
      await page.waitForTimeout(100)
      seen.add(await pixels())
    }
  }
  expect(seen.size).toBe(5) // The last bevel is the one it started with, so it repeats a picture.
  await page.reload()
  await openMenu(page)
  await pick(page, /evening lake/)
  await page.getByRole('button', { name: 'Tests', exact: true }).click()
  await expect(panel.getByRole('button', { name: 'None' })).toHaveAttribute('aria-pressed', 'true')
})

test('seams and bevels never cover the middle of a joined piece', async ({ page }) => {
  await start(page, 12)
  for (const id of [1, 2, 5, 4]) await joinTo(page, id, id === 5 ? 1 : id === 4 ? 0 : id - 1)
  await expect(progress(page)).toContainText('36%')
  await page.waitForTimeout(500) // Lets the flash fade.
  await page.getByRole('button', { name: 'Tests', exact: true }).click()
  const middles = async () => {
    const points = await Promise.all([0, 1, 2, 4, 5].map((id) => hook(page, (h, i) => h.point(i), id)))
    return page.evaluate((at) => {
      const board = document.querySelector<HTMLCanvasElement>('[data-testid=board]')!
      const box = board.getBoundingClientRect()
      const scale = board.width / box.width
      const ctx = board.getContext('2d')!
      return at.flatMap((p) => [...ctx.getImageData((p.x - box.x) * scale, (p.y - box.y) * scale, 1, 1).data])
    }, points)
  }
  await page.getByRole('button', { name: 'Full', exact: true }).click()
  await page.getByRole('button', { name: 'Sharp', exact: true }).click()
  await page.waitForTimeout(100)
  const expected = await middles()
  for (const bevel of ['Sharp', 'Soft', 'Softer']) {
    for (const seams of ['Full', 'Faint', 'None']) {
      await page.getByRole('button', { name: bevel, exact: true }).click()
      await page.getByRole('button', { name: seams, exact: true }).click()
      await page.waitForTimeout(100)
      const seen = await middles()
      seen.forEach((v, i) => expect(Math.abs(v - expected[i]), `${bevel}, ${seams}`).toBeLessThan(12))
    }
  }
})

/** Everything in the saved puzzles, at whatever version the database is. */
const readStored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ version: number; puzzles: unknown[] }>((done, fail) => {
        const open = indexedDB.open('jigsaw')
        open.onerror = () => fail(open.error)
        open.onsuccess = () => {
          const db = open.result
          db.transaction('puzzles').objectStore('puzzles').getAll().onsuccess = (e) => {
            done({ version: db.version, puzzles: (e.target as IDBRequest).result })
            db.close()
          }
        }
      }),
  )

/**
 * Replaces the database with one laid out as the first released version made it, holding these puzzles.
 * Pictures and positions already there are kept. Call it on a page outside the app.
 */
const storeVersion1 = (page: Page, puzzles: unknown[], progress: Record<string, unknown> = {}, images: Record<string, string> = {}) =>
  page.evaluate(
    async ([puzzles, progress, images]) => {
      const finished = <T>(request: IDBRequest<T>) =>
        new Promise<T>((done, fail) => {
          request.onsuccess = () => done(request.result)
          request.onerror = () => fail(request.error)
        })
      const kept: [string, IDBValidKey, unknown][] = Object.entries(progress).map(([k, v]) => ['progress', k, v])
      for (const [k, url] of Object.entries(images)) kept.push(['images', k, await (await fetch(url)).blob()])
      if ((await indexedDB.databases()).some((d) => d.name === 'jigsaw')) {
        const before = await finished(indexedDB.open('jigsaw'))
        for (const name of ['images', 'progress']) {
          const store = before.transaction(name).objectStore(name)
          const [keys, values] = await Promise.all([finished(store.getAllKeys()), finished(store.getAll())])
          keys.forEach((k, i) => kept.push([name, k, values[i]]))
        }
        before.close()
        await finished(indexedDB.deleteDatabase('jigsaw'))
      }
      const open = indexedDB.open('jigsaw', 1)
      open.onupgradeneeded = () => {
        open.result.createObjectStore('puzzles', { keyPath: 'id' })
        open.result.createObjectStore('images')
        open.result.createObjectStore('progress')
      }
      const db = await finished(open)
      const tx = db.transaction(['puzzles', 'images', 'progress'], 'readwrite')
      for (const p of puzzles) tx.objectStore('puzzles').put(p)
      for (const [name, k, v] of kept) tx.objectStore(name).put(v, k)
      await new Promise<void>((done, fail) => {
        tx.oncomplete = () => done()
        tx.onerror = () => fail(tx.error)
      })
      db.close()
    },
    [puzzles, progress, images] as const,
  )

/** What the first released version stored. Never change these: players have data like it. */
const firstRelease = {
  puzzle: {
    id: 'lake', title: 'Lake', createdAt: 1, updatedAt: 2, imageId: 'picture', thumbnail: '',
    definition: {
      version: 1, styleId: 'classic-2d', shapeId: 'knob',
      shapeValues: { size: 0.65, neck: 0.5, oval: 0.4, position: 0.07, corner: 0.075, sweep: 0.075, lean: 9, mix: 0.4, curve: 0.15, variation: 0.5, fitted: 1, spread: 0.14 },
      targetPieces: 4, seed: 5, imageWidth: 1200, imageHeight: 900,
    },
    background: { color: '#26384f', texture: 'wood' },
    pieceCount: 4, layoutLabel: '2 × 2',
    tries: [{ id: 'try', status: 'active', startedAt: 1, finishedAt: null, elapsedMs: 5000, progress: 1 / 3 }],
  },
  progress: {
    version: 1,
    groups: [
      { pose: { x: 0, y: 0 }, pieces: [0, 1] },
      { pose: { x: 1500, y: 0 }, pieces: [2] },
      { pose: { x: 0, y: 1200 }, pieces: [3] },
    ],
  },
  preferences: { muted: true, showReference: false, holes: 'top', seams: 'none', bevel: 'sharp', spread: 0.3 },
}

test('data from the first release gains versions, and is otherwise untouched', async ({ page }) => {
  await page.goto('/') // The picture has to be drawn on an HTML page.
  const image = `data:image/png;base64,${(await picture(page)).buffer.toString('base64')}`
  await page.goto('/favicon.svg')
  const { puzzle, progress: snapshot, preferences } = firstRelease
  await storeVersion1(page, [puzzle], { try: snapshot }, { picture: image })
  await page.evaluate((p) => localStorage.setItem('jigsaw.preferences', JSON.stringify(p)), preferences)

  await page.goto('/')
  await openMenu(page)
  await pick(page, /33% joined/)
  await expect(progress(page)).toContainText('33%')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('jigsaw.preferences')!))).toEqual({ ...preferences, version: 1 })
  await expect(page.getByRole('button', { name: 'Turn sound on' })).toBeVisible()
  await page.getByRole('button', { name: 'Resume puzzle' }).click()
  // The pieces lie where they were left, rather than shuffled again.
  const offsets = await page.evaluate(() => {
    const h = (window as never as { __jigsaw: Hook }).__jigsaw
    return [1, 2, 3].map((id) => {
      const [p, q, s, t] = [h.point(id), h.point(0), h.solved(id), h.solved(0)]
      return [(p.x - q.x) / h.zoom() - (s.x - t.x), (p.y - q.y) / h.zoom() - (s.y - t.y)].map((n) => Math.round(n) + 0)
    })
  })
  expect(offsets).toEqual([[0, 0], [1500, 0], [0, 1200]])

  const stored = await readStored(page)
  expect(stored.version).toBeGreaterThan(1)
  const [{ tries: _, ...kept }] = stored.puzzles as [typeof puzzle]
  const { tries: __, ...before } = puzzle
  expect(kept).toEqual({ ...before, version: 1 })
})

test('a tab left open on an older version gives way to a newer one, and asks to be reloaded', async ({ page, context }) => {
  await start(page, 4)
  const newer = await context.newPage()
  await newer.goto('/favicon.svg')
  await newer.evaluate(
    () =>
      new Promise<void>((done, fail) => {
        const open = indexedDB.open('jigsaw', 1000)
        open.onblocked = () => fail(new Error('The older tab is in the way'))
        open.onsuccess = () => {
          open.result.close()
          done()
        }
      }),
  )
  await newer.close()
  await joinTo(page, 1, 0)
  await expect(page.getByRole('alert')).toContainText('Reload it to carry on')
  await page.reload()
  await openMenu(page)
  await expect(list(page)).toContainText('Reload it to carry on')
})

test('a tab from before upgrades could be waited for is named as the problem, and nothing is lost', async ({ page, context }) => {
  const old = await context.newPage()
  await old.goto('/favicon.svg')
  await storeVersion1(old, [firstRelease.puzzle])
  await old.evaluate(
    () =>
      new Promise<void>((done) => {
        const open = indexedDB.open('jigsaw', 1)
        open.onsuccess = () => {
          Object.assign(window, { held: open.result })
          done()
        }
      }),
  )
  await page.goto('/')
  await openMenu(page)
  await expect(list(page)).toContainText('Close that tab, then reload')
  await old.close()
  await page.reload()
  await openMenu(page)
  await expect(list(page).getByRole('listitem')).toHaveCount(1)
  await expect(list(page)).toContainText('Lake')
})

test('puzzles stored in older formats still open where they were left, one per cut', async ({ page }) => {
  await start(page, 4)
  await joinTo(page, 1, 0)
  await expect(progress(page)).toContainText('33%')
  await page.waitForTimeout(800)
  await page.goto('/favicon.svg') // Leaves the app, so it can't save over the change.
  const stored = await readStored(page)
  const { version: _, definition, tries, ...rest } = stored.puzzles[0] as Record<string, any>
  const { version: __, imageWidth, imageHeight, ...settings } = definition
  const current = { ...tries[0], seed: settings.seed }
  const earlier = { ...current, id: 'earlier', seed: 77, status: 'completed' }
  await storeVersion1(page, [{ ...rest, settings, imageWidth, imageHeight, tries: [earlier, current] }])
  await page.goto('/')
  await openMenu(page)
  await expect(list(page).getByRole('listitem')).toHaveCount(2)
  await page.reload() // The split is stored, so it doesn't happen twice.
  await openMenu(page)
  await expect(list(page).getByRole('listitem')).toHaveCount(2)
  await pick(page, /33% joined/)
  await expect(progress(page)).toContainText('33%')
  await page.getByRole('button', { name: 'Resume puzzle' }).click()
  await solve(page)
  await expect(page.getByRole('dialog', { name: 'Puzzle complete' })).toBeVisible()
})

type Upload = { name: string; mimeType: string; buffer: Buffer }
async function importFile(page: Page, file: Upload) {
  const chooser = page.waitForEvent('filechooser')
  await list(page).getByRole('button', { name: 'More ways to add a puzzle' }).click()
  await list(page).getByRole('menuitem', { name: 'Import puzzle' }).click()
  await (await chooser).setFiles(file)
}

test('the menu beside New puzzle closes on Escape or a click elsewhere, and leaves the list open', async ({ page }) => {
  await start(page, 4)
  await openMenu(page)
  const arrow = list(page).getByRole('button', { name: 'More ways to add a puzzle' })
  const item = list(page).getByRole('menuitem', { name: 'Import puzzle' })
  await arrow.click()
  await expect(item).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(item).toBeHidden()
  await expect(arrow).toBeFocused()
  await arrow.click()
  await page.mouse.move(100, 500)
  await page.mouse.down()
  await page.mouse.up()
  await expect(item).toBeHidden()
  await expect(list(page)).toBeVisible()
})

/** Exports the open puzzle and returns the file that was downloaded. */
async function exported(page: Page) {
  await openMenu(page)
  const download = page.waitForEvent('download')
  await act(page, null, 'Export')
  const file = await download
  return { name: file.suggestedFilename(), mimeType: '', buffer: await readFile(await file.path()) }
}

test('an exported puzzle opens elsewhere with the same pieces and no history', async ({ page, browser }) => {
  await start(page, 12)
  const layout = () => page.evaluate(() => [0, 5, 11].map((id) => (window as never as { __jigsaw: Hook }).__jigsaw.point(id)))
  const before = await layout()
  await joinTo(page, 1, 0)
  await expect(progress(page)).toContainText('9%')
  const file = await exported(page)
  expect(file.name).toBe('evening lake.jigsaw')

  const { viewport, isMobile, hasTouch, deviceScaleFactor, baseURL } = test.info().project.use
  const elsewhere = await browser.newContext({ viewport, isMobile, hasTouch, deviceScaleFactor, baseURL })
  const other = await elsewhere.newPage()
  await other.goto('/')
  await openMenu(other)
  await importFile(other, file)
  await expect(other.getByRole('heading', { name: 'evening lake', exact: true })).toBeVisible()
  await expect(progress(other)).toContainText('0% of 12')
  await expect(other.getByRole('timer')).toHaveText('0:00')
  await expect(other.getByTestId('board')).toBeVisible()
  expect(await other.evaluate(() => [0, 5, 11].map((id) => (window as never as { __jigsaw: Hook }).__jigsaw.point(id)))).toEqual(before)

  // A second import is another puzzle, not a replacement.
  await openMenu(other)
  await importFile(other, file)
  await expect(other.getByRole('heading', { name: 'evening lake 2' })).toBeVisible()
  await elsewhere.close()
})

test('a puzzle file dropped on the new game screen is imported, and by its extension only', async ({ page }) => {
  await start(page, 4)
  const file = await exported(page)
  await list(page).getByRole('button', { name: 'New puzzle' }).click()
  const drop = async (name: string) => {
    const data = await page.evaluateHandle(
      ([base64, fileName]) => {
        const transfer = new DataTransfer()
        transfer.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], fileName, { type: fileName.endsWith('jpg') ? 'image/jpeg' : '' }))
        return transfer
      },
      [file.buffer.toString('base64'), name] as const,
    )
    await page.getByText('Choose an image', { exact: true }).dispatchEvent('drop', { dataTransfer: data })
  }
  await drop('lake.jpg')
  await expect(page.getByLabel('Name')).toHaveValue('lake')
  await expect(page.getByRole('button', { name: 'Start puzzle' })).toBeEnabled()
  await page.goto('/')
  await drop('lake.jigsaw')
  await expect(page.getByRole('heading', { name: 'evening lake 2' })).toBeVisible()
  await expect(page.getByTestId('board')).toBeVisible()
})

test('files that can’t be imported say why', async ({ page }) => {
  await page.goto('/')
  await openMenu(page)
  await importFile(page, { name: 'lake.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('x') })
  await expect(page.getByRole('dialog', { name: 'Puzzle not imported' })).toContainText('ends in .jigsaw')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await importFile(page, { name: 'lake.jigsaw', mimeType: '', buffer: Buffer.from('x') })
  await expect(page.getByRole('dialog', { name: 'Puzzle not imported' })).toContainText('damaged')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(list(page).getByRole('listitem')).toHaveText('Puzzles you make are kept here, on this device.')
})

test('phones that can share files get the share menu', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only')
  await page.addInitScript(() => {
    Object.assign(navigator, {
      canShare: () => true,
      share: async ({ files }: { files: File[] }) => void Object.assign(window, { shared: files[0].name }),
    })
  })
  await start(page, 4)
  await openMenu(page)
  await list(page).getByRole('button', { name: 'Actions for evening lake' }).tap()
  await list(page).getByRole('menuitem', { name: 'Export' }).tap()
  await expect.poll(() => page.evaluate(() => (window as never as { shared?: string }).shared)).toBe('evening lake.jigsaw')
})

test('shape variance moves the settings behind it, which can still be tuned', async ({ page }) => {
  await setUp(page, 12)
  const variance = page.getByLabel('Shape variance')
  const sweep = page.getByLabel('Edge sweep')
  await expect(sweep).toBeHidden()
  await variance.fill('0')
  await page.getByText('Fine-tune the variance').click()
  await expect(sweep).toHaveValue('0')
  await variance.fill('1')
  await expect(sweep).toHaveValue('0.15')
  await expect(page.getByLabel('Connector lean')).toHaveValue('18')
  await sweep.fill('0')
  await expect.poll(async () => Number(await variance.inputValue())).toBeLessThan(0.9)
  await expect(page.getByLabel('Connector lean')).toHaveValue('18')
  await page.getByRole('button', { name: 'Random', exact: true }).click()
  await expect(variance).toHaveValue('1')
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await expect(page.getByTestId('board')).toBeVisible()
})

test('the image prompt stays clear of the piece and the form', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Random', exact: true }).click()
  const box = async (text: string) => (await page.getByText(text, { exact: true }).boundingBox())!
  const piece = (await page.locator('section svg').first().boundingBox())!
  const title = await box('Choose an image')
  const hint = await box('or drop one here, or a .jigsaw file')
  const area = (await page.locator('section').boundingBox())!
  expect(title.y).toBeGreaterThanOrEqual(piece.y + piece.height)
  expect(piece.y).toBeGreaterThanOrEqual(area.y)
  expect(hint.y + hint.height).toBeLessThanOrEqual(area.y + area.height)
})

test('variance within a puzzle is tuned on the preview and stays with the puzzle', async ({ page }) => {
  await setUp(page, 12)
  const preview = page.getByTestId('preview-whole')
  const pixels = () => preview.evaluate((c: HTMLCanvasElement) => c.toDataURL())
  await page.getByRole('button', { name: 'Tests', exact: true }).click()
  const panel = page.getByRole('complementary', { name: 'Tests' })
  const slider = panel.getByLabel('Variance within a puzzle')
  await expect(slider).toHaveValue('14')
  await expect(panel).toContainText('What is this testing?')
  const before = await pixels()
  await slider.fill('60')
  await expect(panel).toContainText('±60%')
  await expect.poll(pixels).not.toBe(before)
  await panel.getByRole('button', { name: 'Close tests' }).click()
  await page.getByRole('button', { name: 'Random', exact: true }).click() // Presets keep it.
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await expect(page.getByTestId('board')).toBeVisible()

  await page.getByRole('button', { name: 'Tests', exact: true }).click()
  await expect(panel).toContainText('This puzzle was cut at ±60%')
  await slider.fill('10')
  await expect(panel).toContainText('This puzzle was cut at ±60%')
  await panel.getByRole('button', { name: 'Try it on this picture' }).click()
  await expect(page.getByRole('heading', { name: 'Same image, new settings' })).toBeVisible()
  await expect(slider).toHaveValue('10')
  await expect(page.getByLabel('Seed', { exact: true })).toHaveValue('5')
})

test('finishing throws confetti once, without getting in the way', async ({ page }) => {
  await start(page, 4)
  const confetti = page.getByTestId('confetti')
  await expect(confetti).toHaveCount(0)
  await solve(page)
  await expect(confetti).toBeVisible()
  const colours = () =>
    confetti.evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v) => v > 0))
  await expect.poll(colours).toBe(true)
  await page.getByRole('button', { name: 'See the picture' }).click() // Clicks pass through it.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(confetti).toHaveCount(0, { timeout: 10_000 })
  await page.waitForTimeout(500)
  await page.reload()
  await openMenu(page)
  await pick(page, /evening lake/)
  await expect(progress(page)).toContainText('100%')
  await expect(confetti).toHaveCount(0) // Only for finishing, not for looking again.
})

test('there is no confetti for players who prefer less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await start(page, 4)
  await solve(page)
  await expect(page.getByRole('dialog', { name: 'Puzzle complete' })).toBeVisible()
  await expect(page.getByTestId('confetti')).toHaveCount(0)
})

test('a solved puzzle can be retried from the list, but not one that is being played', async ({ page }) => {
  await start(page, 4)
  const heading = page.getByRole('heading', { level: 1 })
  const dialog = page.getByRole('dialog', { name: 'Retry puzzle' })
  const actions = async (title: string) => {
    await openMenu(page)
    await list(page).getByRole('button', { name: `Actions for ${title}`, exact: true }).click()
    const labels = await list(page).getByRole('menuitem').allInnerTexts()
    await page.keyboard.press('Escape')
    return labels.map((l) => l.trim())
  }
  const usual = ['Rename', 'Export', 'Delete']
  expect(await actions('evening lake')).toEqual(usual)
  await page.keyboard.press('Escape')
  await expect(list(page)).toBeHidden() // It would catch the drags.
  await solve(page)
  await page.getByRole('button', { name: 'See the picture' }).click()

  // The open puzzle, once solved.
  expect(await actions('evening lake')).toEqual(['Retry', ...usual])
  await act(page, 'evening lake', 'Retry')
  await dialog.getByRole('button', { name: /^Same pieces/ }).click()
  await expect(progress(page)).toHaveText(/^0%/)
  await expect(page.getByTestId('board')).toBeVisible()
  await expect(list(page)).toBeHidden()
  await joinTo(page, 1, 0)
  await expect(progress(page)).toContainText('33%')
  await page.waitForTimeout(800)
  expect(await actions('evening lake')).toEqual(usual) // Being played again.
  await page.keyboard.press('Escape')
  await expect(list(page)).toBeHidden() // It would catch the drags.
  await solve(page)
  await page.getByRole('button', { name: 'See the picture' }).click()

  // From another puzzle.
  await setUp(page, 4)
  await page.getByLabel('Name').fill('Other')
  await page.getByRole('button', { name: 'Start puzzle' }).click()
  await expect(heading).toHaveText('Other')
  await openMenu(page)
  await act(page, 'evening lake', 'Retry')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(heading).toHaveText('Other')
  await act(page, 'evening lake', 'Retry')
  await dialog.getByRole('button', { name: /^New pieces/ }).click()
  await expect(heading).toHaveText('evening lake 2')
  await openMenu(page)
  await act(page, 'evening lake', 'Retry')
  await dialog.getByRole('button', { name: /^New settings/ }).click()
  await expect(page.getByRole('heading', { name: 'Same image, new settings' })).toBeVisible()
})
