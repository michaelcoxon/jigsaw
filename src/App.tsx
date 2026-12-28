import { useState } from 'react'
import { useApp, useLibraryState } from './app/context'
import { currentTry } from './app/library'
import type { PuzzleRecord } from './services/contracts'
import { IconButton } from './ui/kit'
import { PlayScreen } from './ui/PlayScreen'
import { SetupScreen } from './ui/SetupScreen'
import { Sidebar } from './ui/Sidebar'

type View = { kind: 'setup'; from: PuzzleRecord | null; key: number } | { kind: 'play'; id: string }

const setup = (from: PuzzleRecord | null = null): View => ({ kind: 'setup', from, key: Date.now() })

export function App() {
  const { library } = useApp()
  const { saveError } = useLibraryState()
  const [view, setView] = useState<View>(setup)
  const [menuOpen, setMenuOpen] = useState(false)
  const puzzle = view.kind === 'play' ? library.find(view.id) : undefined

  const go = (next: View) => {
    setView(next)
    setMenuOpen(false)
  }

  return (
    <div className="flex h-dvh">
      <Sidebar
        activeId={view.kind === 'play' ? view.id : null}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onSelect={(id) => go({ kind: 'play', id })}
        onNew={() => go(setup())}
        onDeleted={(id) => view.kind === 'play' && view.id === id && go(setup())}
      />
      <main className="flex min-w-0 flex-1 flex-col">
        {saveError && <p role="alert" className="bg-raised px-4 py-2 text-sm text-danger">{saveError}</p>}
        {puzzle ? (
          <PlayScreen key={currentTry(puzzle).id} puzzle={puzzle} onMenu={() => setMenuOpen(true)} onNewSettings={(p) => go(setup(p))} />
        ) : (
          <>
            <header className="border-b border-line px-2 py-1.5 md:hidden">
              <IconButton icon="menu" label="Open menu" onClick={() => setMenuOpen(true)} />
            </header>
            {view.kind === 'setup' && (
              <SetupScreen key={view.key} from={view.from} onCreated={(id) => go({ kind: 'play', id })} />
            )}
          </>
        )}
      </main>
    </div>
  )
}
