import { createContext, use, useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Preferences, Services } from '../services/contracts'
import { PuzzleLibrary } from './library'

interface AppContextValue {
  services: Services
  library: PuzzleLibrary
  preferences: Preferences
  setPreferences(change: Partial<Preferences>): void
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ services, children }: { services: Services; children: ReactNode }) {
  const library = useMemo(() => new PuzzleLibrary(services), [services])
  const [preferences, setAll] = useState<Preferences | null>(null)

  useEffect(() => {
    void library.load()
    void services.preferences.load().then(setAll)
  }, [library, services])

  const setPreferences = useCallback(
    (change: Partial<Preferences>) => {
      if (!preferences) return
      const next = { ...preferences, ...change }
      setAll(next)
      services.preferences.save(next).catch(console.error)
    },
    [preferences, services],
  )

  if (!preferences) return null
  return <AppContext value={{ services, library, preferences, setPreferences }}>{children}</AppContext>
}

export function useApp() {
  const value = use(AppContext)
  if (!value) throw new Error('useApp needs an AppProvider')
  return value
}

export function useLibraryState() {
  const { library } = useApp()
  return useSyncExternalStore(library.subscribe, library.getState)
}
