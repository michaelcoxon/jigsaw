import { expect, test } from '@playwright/test'
import { bestTry, changeFromPrevious, formatTime } from '../../src/core/tries'
import { numberedTitle } from '../../src/core/titles'
import type { TryRecord, TryStatus } from '../../src/services/contracts'

const make = (id: string, status: TryStatus, elapsedMs: number): TryRecord => ({
  id, status, elapsedMs, startedAt: 1, finishedAt: null, progress: 1,
})
const tries = [
  make('a', 'completed', 90_000),
  make('b', 'completed', 80_000),
  make('c', 'unfinished', 10_000),
  make('d', 'completed', 85_000),
]

test('best ignores unfinished tries', () => {
  expect(bestTry(tries)?.id).toBe('b')
  expect(bestTry([tries[2]])).toBeNull()
})

test('compares with the completed try before', () => {
  expect(changeFromPrevious(tries, tries[1])).toBe(-10_000)
  expect(changeFromPrevious(tries, tries[3])).toBe(5_000)
  expect(changeFromPrevious(tries, tries[0])).toBeNull()
})

test('numbers the names of related puzzles', () => {
  expect(numberedTitle('Lake', [])).toBe('Lake')
  expect(numberedTitle('Lake', ['Lake'])).toBe('Lake 2')
  expect(numberedTitle('Lake 2', ['Lake', 'Lake 2'])).toBe('Lake 3')
  expect(numberedTitle('Route 66', ['Route 66'])).toBe('Route 66 2')
})

test('formats times', () => {
  expect(formatTime(65_900)).toBe('1:05')
  expect(formatTime(3_661_000)).toBe('1:01:01')
})
