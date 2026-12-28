import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import type { ShapeValues } from '../../src/core/contracts'
import { gridLayout } from '../../src/styles/classic2d/gridLayout'
import { knobEdge } from '../../src/styles/classic2d/knobEdge'

/**
 * Cuts recorded before newer settings were added. Puzzles saved back then lack those
 * values, and must still get exactly these pieces.
 * If this fails, the change re-cuts people's saved puzzles: fix the code, not the hashes.
 */
const saved: readonly { values: ShapeValues; hash: string }[] = [
  { values: { size: 0.62, neck: 0.5, oval: 0.25, curve: 0.35, variation: 0.35 }, hash: '50e79209abd0197d' },
  { values: { size: 0, neck: 0, oval: 0, curve: 0, variation: 0 }, hash: '19411dd2c20bb4a5' },
  { values: { size: 0.38, neck: 0.1, oval: 0.1, curve: 0.2, variation: 0.2 }, hash: '7818de24fda3d828' },
  { values: { size: 1, neck: 0.85, oval: 0.7, curve: 0.4, variation: 0.3 }, hash: '01af6b1666720986' },
  { values: { size: 0.78, neck: 0.65, oval: 0.45, curve: 0.9, variation: 1 }, hash: '2a987bbf90821d61' },
  // Made with position and corner settings, before connectors were fitted piece by piece.
  { values: { size: 0.62, neck: 0.5, oval: 0.25, position: 0.075, corner: 0.06, curve: 0.35, variation: 0.35 }, hash: '84fea968886382c8' },
  { values: { size: 0.9, neck: 0.85, oval: 0.7, position: 0.03, corner: 0.03, curve: 0.4, variation: 0.3 }, hash: '961c97ba49a559c1' },
  { values: { size: 0.5, neck: 0.65, oval: 0.45, position: 0.11, corner: 0.075, curve: 0.9, variation: 1 }, hash: '3aac2bb68cb9acc8' },
  { values: { size: 0.8, neck: 1, oval: 0.5, position: 0.15, corner: 0.12, curve: 1, variation: 0.6 }, hash: '9da84f052c6d1d6b' },
  // Fitted piece by piece.
  { values: { size: 0.62, neck: 0.5, oval: 0.25, position: 0.14, corner: 0.09, curve: 0.35, variation: 0.35, fitted: 1 }, hash: '80115ab63ad37fca' },
  { values: { size: 1, neck: 0.5, oval: 1, position: 0.3, corner: 0.2, curve: 1, variation: 1, fitted: 1 }, hash: 'bd8c1a011bf040ad' },
  // With swept edges, and leaning and mixed connectors.
  { values: { size: 0.65, neck: 0.5, oval: 0.4, position: 0.07, corner: 0.075, sweep: 0.075, lean: 9, mix: 0.4, curve: 0.15, variation: 0.5, fitted: 1 }, hash: '9d9d7fef34250108' },
  { values: { size: 0.82, neck: 0.35, oval: 0.65, position: 0.14, corner: 0.15, sweep: 0.15, lean: 18, mix: 0.8, curve: 0.3, variation: 1, fitted: 1 }, hash: '9bf5f484cc0006dd' },
  // With every setting varying from edge to edge.
  { values: { size: 0.65, neck: 0.5, oval: 0.4, position: 0.07, corner: 0.075, sweep: 0.075, lean: 9, mix: 0.4, curve: 0.15, variation: 0.5, fitted: 1, spread: 0.2 }, hash: 'c81b332903ece2c5' },
  { values: { size: 0.82, neck: 0.35, oval: 0.65, position: 0.14, corner: 0.15, sweep: 0.15, lean: 18, mix: 0.8, curve: 0.3, variation: 1, fitted: 1, spread: 1 }, hash: 'ce05cd3c0f31e8de' },
]

for (const [i, { values, hash }] of saved.entries()) {
  test(`puzzles saved before the newer settings keep their cut (${i + 1}, size ${values.size})`, () => {
    const outlines = [1, 42, 987_654].map((seed) =>
      gridLayout
        .cut({ imageWidth: 1200, imageHeight: 900, targetPieces: 60, seed, shape: knobEdge, values })
        .pieces.map((p) => p.outline),
    )
    expect(createHash('sha256').update(JSON.stringify(outlines)).digest('hex').slice(0, 16)).toBe(hash)
  })
}
