import { useCallback, useState } from 'react'
import { useApp, useLibraryState } from './app/context'
import { currentTry } from './app/library'
import type { PuzzleRecord } from './services/contracts'
import { IconButton } from './ui/kit'
import { PlayScreen } from './ui/PlayScreen'
import { SetupScreen } from './ui/SetupScreen'
import { Sidebar } from './ui/Sidebar'

type View = { kind: 'setup'; from: PuzzleRecord | null; spread?: number; key: number } | { kind: 'play'; id: string }

const setup = (from: PuzzleRecord | null = null, spread?: number): View => ({ kind: 'setup', from, spread, key: Date.now() })

export function App() {
  const { library } = useApp()
  const { saveError } = useLibraryState()
  const [view, setView] = useState<View>(setup)
  const [menuOpen, setMenuOpen] = useState(false)
  const [trialsOpen, setTrialsOpen] = useState(false)
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const puzzle = view.kind === 'play' ? library.find(view.id) : undefined

  const go = (next: View, keepMenu = false) => {
    setView(next)
    setMenuOpen(keepMenu)
  }

  return (
    <div className="flex h-dvh">
      <Sidebar
        activeId={view.kind === 'play' ? view.id : null}
        docked={view.kind === 'setup'}
        open={menuOpen}
        onClose={closeMenu}
        onSelect={(id, keepOpen) => go({ kind: 'play', id }, keepOpen)}
        onNew={() => go(setup())}
        onCreated={(id) => go({ kind: 'play', id })}
        onNewSettings={(p) => go(setup(p))}
        onDeleted={(id) => view.kind === 'play' && view.id === id && go(setup())}
      />
      <main className="flex min-w-0 flex-1 flex-col">
        {saveError && <p role="alert" className="bg-raised px-4 py-2 text-sm text-danger">{saveError}</p>}
        {puzzle ? (
          <PlayScreen key={currentTry(puzzle).id} puzzle={puzzle} trialsOpen={trialsOpen} onTrials={setTrialsOpen} onMenu={() => setMenuOpen(true)} onOpen={(id) => go({ kind: 'play', id })} onNewSettings={(p, spread) => go(setup(p, spread))} />
        ) : (
          <>
            <header className="border-b border-line px-2 py-1.5 md:hidden">
              <IconButton icon="menu" label="Open menu" onClick={() => setMenuOpen(true)} />
            </header>
            {view.kind === 'setup' && (
              <SetupScreen key={view.key} from={view.from} spread={view.spread} trialsOpen={trialsOpen} onTrials={setTrialsOpen} onCreated={(id) => go({ kind: 'play', id })} />
            )}
          </>
        )}
      </main>
    </div>
  )
}
