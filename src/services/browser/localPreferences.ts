import { plainBackground } from '../../core/background'
import { latestVersion, migrate, NewerVersionError, type Migration } from '../../core/versions'
import type { Background, Preferences, PreferencesStore } from '../contracts'

const KEY = 'jigsaw.preferences'

/** Keep `surfaceColor` and `surfaceTexture`: `earlierBackground` still reads them. */
const migrations: readonly Migration[] = []
const VERSION = latestVersion(migrations)

/** Preferences from before versions were stored are version 1. */
function read() {
  const { version = 1, ...values } = JSON.parse(localStorage.getItem(KEY) ?? '{}')
  return { version, values }
}

export const defaultPreferences: Preferences = {
  muted: false,
  showReference: false,
  holes: 'top',
  seams: 'faint',
  bevel: 'soft',
  spread: 0.14,
}

export const localPreferences: PreferencesStore = {
  async load() {
    try {
      const { version, values } = read()
      const current = migrate(values, version, migrations)
      try {
        if (localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify({ ...current, version: VERSION }))
      } catch (error) {
        // They still apply now, and are upgraded again next time.
        console.error(error)
      }
      return { ...defaultPreferences, ...current }
    } catch {
      return defaultPreferences
    }
  },
  async save(preferences) {
    let stored = 1
    try {
      stored = read().version
    } catch {
      // Unreadable, so there is nothing to protect.
    }
    if (stored > VERSION) throw new NewerVersionError('Preferences were saved by a newer version of the app')
    localStorage.setItem(KEY, JSON.stringify({ ...preferences, version: VERSION }))
  },
}

/** The background used to be one preference for every puzzle. Puzzles from then take it over. */
export function earlierBackground(): Background {
  try {
    const { surfaceColor, surfaceTexture } = read().values
    return { color: surfaceColor ?? plainBackground.color, texture: surfaceTexture ?? plainBackground.texture }
  } catch {
    return plainBackground
  }
}
