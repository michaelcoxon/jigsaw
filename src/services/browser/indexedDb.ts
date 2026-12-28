import type { GameSnapshot } from '../../core/contracts'
import type { ImageStore, ProgressStore, PuzzleRecord, PuzzleRepository } from '../contracts'

type StoreName = 'puzzles' | 'images' | 'progress'

let connection: Promise<IDBDatabase> | null = null

function connect(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('jigsaw', 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('puzzles', { keyPath: 'id' })
      db.createObjectStore('images')
      db.createObjectStore('progress')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      connection = null
      reject(request.error)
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
