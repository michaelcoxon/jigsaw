import { expect, test } from '@playwright/test'
import { canReplay, currentTry, PuzzleLibrary } from '../../src/app/library'
import type { PuzzleRecord, Services } from '../../src/services/contracts'
import { upgradePuzzles } from '../../src/services/upgrade'
import { classic2d } from '../../src/styles/classic2d'

const settings = {
  styleId: classic2d.id,
  shapeId: classic2d.shapes[0].id,
  shapeValues: { size: 0.62, neck: 0.5, oval: 0.25, curve: 0.35, variation: 0.35 },
  targetPieces: 12,
  seed: 5,
}

const plain = { color: null, texture: 'plain' } as const
const oak = { color: '#a47a4d', texture: 'wood' } as const

const puzzle = (id: string, updatedAt: number): PuzzleRecord => ({
  version: 1,
  id,
  title: id,
  createdAt: 0,
  updatedAt,
  imageId: 'image',
  thumbnail: '',
  definition: { version: 1, ...settings, imageWidth: 400, imageHeight: 300 },
  background: plain,
  pieceCount: 12,
  layoutLabel: '4 × 3',
  tries: [{ id: `${id}-try`, status: 'active', startedAt: 1, finishedAt: null, elapsedMs: 1000, progress: 0.2 }],
})

/** As stored before records had a version. */
const unversioned = ({ version: _, ...rest }: PuzzleRecord) => rest

async function libraryOf(...puzzles: PuzzleRecord[]) {
  const nothing = async () => {}
  const services = {
    sources: [
      {
        source: 'picture',
        puzzles: { list: async () => puzzles, save: nothing, delete: nothing },
        progress: { load: async () => null, save: nothing, delete: nothing },
      },
    ],
  } as unknown as Services
  const library = new PuzzleLibrary(services)
  await library.load()
  return library
}

test('only playing moves a puzzle up the list', async () => {
  const library = await libraryOf(puzzle('new', 2), puzzle('old', 1))
  const order = () => library.getState().puzzles.map((p) => p.id)
  const { elapsedMs, progress } = currentTry(library.find('old')!)

  await library.recordProgress('old', 'old-try', { startedAt: 1, elapsedMs, progress }, { version: 1 })
  expect(order()).toEqual(['new', 'old'])
  await library.recordProgress('old', 'old-try', { startedAt: 1, elapsedMs: elapsedMs + 50, progress }, { version: 1 })
  expect(order()).toEqual(['old', 'new'])
})

test('new pieces make a separate puzzle and leave the original alone', async () => {
  const original = puzzle('Lake', 1)
  const library = await libraryOf(original)
  const made = await library.recut(original)
  expect(library.find('Lake')).toEqual(original)
  expect(made.title).toBe('Lake 2')
  expect(made.imageId).toBe(original.imageId)
  expect({ ...made.definition, seed: 5 }).toEqual(original.definition)
  expect(made.definition.seed).not.toBe(5)
  expect(made.tries).toHaveLength(1)
})

test('older stored puzzles gain a definition without changing their settings', () => {
  const { definition: _, ...rest } = unversioned(puzzle('a', 1))
  const [upgraded] = upgradePuzzles([{ ...rest, settings, imageWidth: 400, imageHeight: 300 }], plain)
  expect(upgraded).toEqual(puzzle('a', 1))
  expect(upgraded.definition.shapeValues).not.toHaveProperty('position')
  expect(upgradePuzzles([upgraded], plain)[0]).toBe(upgraded)
})

test('puzzles stored before records had a version gain one, and nothing else changes', () => {
  expect(upgradePuzzles([unversioned(puzzle('a', 1))], oak)).toEqual([puzzle('a', 1)])
})

test('stored puzzles with several cuts are split, keeping every try', () => {
  const old = unversioned(puzzle('Lake', 100))
  const tried = (id: string, seed: number, status: 'active' | 'unfinished' | 'completed', at: number) => ({
    id, seed, status, startedAt: at, finishedAt: null, elapsedMs: 10, progress: 0.5,
  })
  const [first, second, third, other] = upgradePuzzles([
    { ...old, tries: [tried('a', 5, 'completed', 10), tried('b', 9, 'unfinished', 20), tried('c', 5, 'unfinished', 30), tried('d', 7, 'active', 40)] },
    puzzle('Lake 2', 50),
  ], plain)
  expect([first, second, third, other].map((p) => [p.title, p.definition.seed, p.updatedAt])).toEqual([
    ['Lake', 5, 30],
    ['Lake 3', 9, 20],
    ['Lake 4', 7, 100],
    ['Lake 2', 5, 50],
  ])
  expect(first.id).toBe(old.id)
  expect(new Set([first.id, second.id, third.id]).size).toBe(3)
  // The game in progress carries on. The others get a fresh try, because their positions are gone.
  expect(third.tries.map((t) => t.id)).toEqual(['d'])
  expect(first.tries.slice(0, 2).map((t) => t.id)).toEqual(['a', 'c'])
  for (const p of [first, second, third]) expect(currentTry(p).status).toBe('active')
  expect(currentTry(first).startedAt).toBeNull()
  for (const t of [...first.tries, ...second.tries, ...third.tries]) expect(t).not.toHaveProperty('seed')
})

test('a first cut that was never begun leaves no empty puzzle', () => {
  const [only, ...rest] = upgradePuzzles([{ ...unversioned(puzzle('a', 1)), tries: [{ ...puzzle('a', 1).tries[0], seed: 8 }] }], plain)
  expect(rest).toEqual([])
  expect([only.id, only.definition.seed]).toEqual(['a', 8])
})

test('puzzles from before backgrounds take over the old shared one, and new pieces keep it', async () => {
  const { background: _, ...before } = unversioned(puzzle('Lake', 1))
  const [upgraded] = upgradePuzzles([before], oak)
  expect(upgraded).toEqual({ ...puzzle('Lake', 1), background: oak })
  const library = await libraryOf(upgraded)
  expect((await library.recut(upgraded)).background).toEqual(oak)
})

test('the list offers a retry only for solved puzzles that are not being played', () => {
  const at = (status: 'active' | 'unfinished' | 'completed', startedAt: number | null = 1) =>
    ({ id: status, status, startedAt, finishedAt: null, elapsedMs: 0, progress: 0 })
  const offers = (...tries: PuzzleRecord['tries']) => canReplay({ ...puzzle('a', 1), tries })
  expect(offers(at('completed'))).toBe(true)
  expect(offers(at('completed'), at('active', null))).toBe(true) // A new try that was never begun.
  expect(offers(at('completed'), at('active'))).toBe(false)
  expect(offers(at('active', null))).toBe(false)
  expect(offers(at('active'))).toBe(false)
  expect(offers(at('unfinished'), at('active', null))).toBe(false)
})
