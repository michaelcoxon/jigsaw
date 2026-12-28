import { expect, test } from '@playwright/test'
import { bestTry, changeFromPrevious, formatTime, groupByCut } from '../../src/core/tries'
import type { TryRecord, TryStatus } from '../../src/services/contracts'

const make = (id: string, seed: number, status: TryStatus, elapsedMs: number): TryRecord => ({
  id, seed, status, elapsedMs, startedAt: 1, finishedAt: null, progress: 1,
})
const tries = [
  make('a', 5, 'completed', 90_000),
  make('b', 9, 'completed', 80_000),
  make('c', 5, 'unfinished', 10_000),
  make('d', 5, 'completed', 85_000),
]

test('best ignores unfinished tries', () => {
  expect(bestTry(tries)?.id).toBe('b')
  expect(bestTry([tries[2]])).toBeNull()
})

test('comparison depends on whether cuts are mixed or separate', () => {
  const [first, second] = groupByCut(tries)
  expect([first.label, first.best?.id, second.label, second.best?.id]).toEqual(['Cut 1', 'd', 'Cut 2', 'b'])
  expect(changeFromPrevious(tries, tries[3])).toBe(5_000)
  expect(changeFromPrevious(first.tries, tries[3])).toBe(-5_000)
})

test('formats times', () => {
  expect(formatTime(65_900)).toBe('1:05')
  expect(formatTime(3_661_000)).toBe('1:01:01')
})
