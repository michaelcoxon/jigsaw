import { expect, test } from '@playwright/test'
import { Assembly } from '../../src/core/assembly'
import type { PieceDef, Vec } from '../../src/core/contracts'
import { nearby } from '../../src/styles/classic2d/ringScatter'

/** Pieces in a row, each next to the one before. Assembly only looks at ids and neighbours. */
const row = (count: number) =>
  Array.from({ length: count }, (_, id) => ({
    id,
    neighbours: [id - 1, id + 1].filter((n) => n >= 0 && n < count),
  })) as unknown as PieceDef[]

const assemble = (count: number, groups: { pose: Vec; pieces: number[] }[]) =>
  Assembly.restore<Vec>(row(count), nearby, { version: 1, groups })!

test('a loose piece moves to the section it is dropped on', () => {
  const a = assemble(4, [{ pose: { x: 0, y: 0 }, pieces: [0, 1, 2] }, { pose: { x: 5, y: 4 }, pieces: [3] }])
  expect(a.settle(a.groupContaining(3), 13)).toEqual([0, 1, 2])
  expect(a.groupContaining(0).pose).toEqual({ x: 0, y: 0 })
  expect(a.isComplete).toBe(true)
})

test('a section dropped on a loose piece stays put, and the piece moves', () => {
  const a = assemble(4, [{ pose: { x: 5, y: 4 }, pieces: [3] }, { pose: { x: 0, y: 0 }, pieces: [0, 1, 2] }])
  expect(a.settle(a.groupContaining(0), 13)).toEqual([3])
  expect(a.groupContaining(3).pose).toEqual({ x: 0, y: 0 })
})

test('when one drop joins several groups, all of them move to the heaviest', () => {
  const a = assemble(5, [
    { pose: { x: 6, y: 0 }, pieces: [0] },
    { pose: { x: -4, y: 0 }, pieces: [2, 3, 4] },
    { pose: { x: 1, y: 0 }, pieces: [1] },
  ])
  a.settle(a.groupContaining(1), 13)
  expect(a.isComplete).toBe(true)
  expect(a.groupContaining(1).pose).toEqual({ x: -4, y: 0 })
})

test('between equals, the dropped piece moves', () => {
  const a = assemble(2, [{ pose: { x: 0, y: 0 }, pieces: [0] }, { pose: { x: 5, y: 4 }, pieces: [1] }])
  a.settle(a.groupContaining(1), 13)
  expect(a.groupContaining(1).pose).toEqual({ x: 0, y: 0 })
})
