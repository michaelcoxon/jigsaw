import { plainBackground } from '../../core/background'
import type { Background, Preferences, PreferencesStore } from '../contracts'

const KEY = 'jigsaw.preferences'

export const defaultPreferences: Preferences = {
  muted: false,
  showReference: false,
  holes: 'top',
  seams: 'faint',
  bevel: 'soft',
}

export const localPreferences: PreferencesStore = {
  async load() {
    try {
      return { ...defaultPreferences, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
    } catch {
      return defaultPreferences
    }
  },
  async save(preferences) {
    localStorage.setItem(KEY, JSON.stringify(preferences))
  },
}

/** The background used to be one preference for every puzzle. Puzzles from then take it over. */
export function earlierBackground(): Background {
  try {
    const { surfaceColor, surfaceTexture } = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return { color: surfaceColor ?? plainBackground.color, texture: surfaceTexture ?? plainBackground.texture }
  } catch {
    return plainBackground
  }
}
