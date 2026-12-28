import type { GameSnapshot } from '../../core/contracts'
import { BlockedUpgradeError, NewerVersionError } from '../../core/versions'
import type { ImageStore, ProgressStore, PuzzleRecord, PuzzleRepository } from '../contracts'
import { earlierBackground } from './localPreferences'
import { upgradePuzzles, type StoredPuzzle } from '../upgrade'

type StoreName = 'puzzles' | 'images' | 'progress'

/**
 * Each step takes the database, and every record in it, to the next version. A new player's database runs them all.
 * Once released, a step must not be changed or removed, only followed by another.
 * Snapshots already carry a version of their own.
 */
const steps: readonly ((db: IDBDatabase, tx: IDBTransaction) => void)[] = [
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

let connection: Promise<IDBDatabase> | null = null

function connect(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('jigsaw', steps.length)
    request.onupgradeneeded = ({ oldVersion }) => {
      for (const step of steps.slice(oldVersion)) step(request.result, request.transaction!)
    }
    let blocked = false
    request.onblocked = () => {
      blocked = true
      connection = null
      reject(new BlockedUpgradeError('An older version of the app is open in another tab'))
    }
    request.onsuccess = () => {
      const db = request.result
      // Nobody is waiting for this connection any more. The upgrade itself is done.
      if (blocked) return db.close()
      // A newer version of the app, in another tab, can't upgrade the database until this one lets go.
      db.onversionchange = () => {
        db.close()
        connection = null
      }
      resolve(db)
    }
    request.onerror = () => {
      connection = null
      const { error } = request
      reject(error?.name === 'VersionError' ? new NewerVersionError(error.message) : error)
    }
  })
  return connection
}

/** Resolves once the transaction is committed, not merely when the request succeeds. */
async function run<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await connect()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode)
    const request = action(tx.objectStore(store))
    tx.oncomplete = () => resolve(request.result)
    tx.onerror = tx.onabort = () => reject(tx.error ?? request.error)
  })
}

export const indexedDbPuzzles: PuzzleRepository = {
  list: () => run<PuzzleRecord[]>('puzzles', 'readonly', (s) => s.getAll()),
  save: async (puzzle) => void (await run('puzzles', 'readwrite', (s) => s.put(puzzle))),
  delete: (id) => run('puzzles', 'readwrite', (s) => s.delete(id)),
}

export const indexedDbImages: ImageStore = {
  async save(image) {
    const id = crypto.randomUUID()
    await run('images', 'readwrite', (s) => s.put(image, id))
    return id
  },
  load: async (id) => (await run<Blob | undefined>('images', 'readonly', (s) => s.get(id))) ?? null,
  delete: (id) => run('images', 'readwrite', (s) => s.delete(id)),
}

export const indexedDbProgress: ProgressStore = {
  load: async (id) => (await run<GameSnapshot | undefined>('progress', 'readonly', (s) => s.get(id))) ?? null,
  save: async (id, snapshot) => void (await run('progress', 'readwrite', (s) => s.put(snapshot, id))),
  delete: (id) => run('progress', 'readwrite', (s) => s.delete(id)),
}
