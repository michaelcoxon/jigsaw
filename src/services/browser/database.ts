import type { GameSnapshot } from '../../core/contracts'
import { BlockedUpgradeError, NewerVersionError } from '../../core/versions'
import type { ProgressStore, PuzzleRecord, PuzzleRepository, SourceStore } from '../contracts'

type StoreName = 'puzzles' | 'images' | 'progress'

/** Takes a database, and every record in it, to the next version. */
export type Step = (db: IDBDatabase, tx: IDBTransaction) => void

export interface Stores {
  puzzles: PuzzleRepository
  images: SourceStore
  progress: ProgressStore
}

/**
 * The stores in one IndexedDB database. A new player's database runs every step.
 * Once released, a step must not be changed or removed, only followed by another.
 */
export function openStores(name: string, steps: readonly Step[]): Stores {
  let connection: Promise<IDBDatabase> | null = null

  function connect(): Promise<IDBDatabase> {
    connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, steps.length)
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

  return {
    puzzles: {
      list: () => run<PuzzleRecord[]>('puzzles', 'readonly', (s) => s.getAll()),
      save: async (puzzle) => void (await run('puzzles', 'readwrite', (s) => s.put(puzzle))),
      delete: (id) => run('puzzles', 'readwrite', (s) => s.delete(id)),
    },
    images: {
      async save(image) {
        const id = crypto.randomUUID()
        await run('images', 'readwrite', (s) => s.put(image, id))
        return id
    },
      load: async (id) => (await run<Blob | undefined>('images', 'readonly', (s) => s.get(id))) ?? null,
      delete: (id) => run('images', 'readwrite', (s) => s.delete(id)),
    },
    progress: {
      load: async (id) => (await run<GameSnapshot | undefined>('progress', 'readonly', (s) => s.get(id))) ?? null,
      save: async (id, snapshot) => void (await run('progress', 'readwrite', (s) => s.put(snapshot, id))),
      delete: (id) => run('progress', 'readwrite', (s) => s.delete(id)),
    },
  }
}
