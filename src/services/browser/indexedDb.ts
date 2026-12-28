import { upgradePuzzles, type StoredPuzzle } from '../upgrade'
import { openStores, type Step } from './database'
import { earlierBackground } from './localPreferences'

/**
 * Each step takes the database, and every record in it, to the next version. A new player's database runs them all.
 * Once released, a step must not be changed or removed, only followed by another.
 * Snapshots already carry a version of their own.
 */
const steps: readonly Step[] = [
  (db) => {
    db.createObjectStore('puzzles', { keyPath: 'id' })
    db.createObjectStore('images')
    db.createObjectStore('progress')
  },
  // Gives every puzzle a version.
  (_, tx) => {
    const store = tx.objectStore('puzzles')
    const request: IDBRequest<StoredPuzzle[]> = store.getAll()
    request.onsuccess = () => {
      for (const p of upgradePuzzles(request.result, earlierBackground())) store.put(p)
    }
  },
]

export const pictureStores = openStores('jigsaw', steps)

/** 3D puzzles have a database of their own, so their format can change without touching anyone's pictures. */
const modelSteps: readonly Step[] = [
  (db) => {
    db.createObjectStore('puzzles', { keyPath: 'id' })
    db.createObjectStore('images')
    db.createObjectStore('progress')
  },
]

export const modelStores = openStores('jigsaw3d', modelSteps)
