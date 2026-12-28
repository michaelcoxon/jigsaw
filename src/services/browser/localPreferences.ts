import type { Preferences, PreferencesStore } from '../contracts'

const KEY = 'jigsaw.preferences'

export const defaultPreferences: Preferences = {
  surfaceColor: null,
  surfaceTexture: 'plain',
  muted: false,
  showReference: false,
  historyView: 'all',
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
