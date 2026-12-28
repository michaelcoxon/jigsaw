import { useEffect, useState } from 'react'
import { currentTry } from '../app/library'
import { useApp, useLibraryState } from '../app/context'
import type { PuzzleRecord } from '../services/contracts'
import { bestTry, formatTime } from '../core/tries'
import { Button, Dialog, Icon, IconButton } from './kit'

interface Props {
  activeId: string | null
  open: boolean
  onClose(): void
  onSelect(id: string): void
  onNew(): void
  onDeleted(id: string): void
}

/** The thumbnail is cut to the shape of a jigsaw piece. */
const PieceThumb = ({ src }: { src: string }) => (
  <svg viewBox="0 0 48 48" className="size-12 shrink-0" aria-hidden>
    <clipPath id="piece-thumb">
      <path d="M3 13h12c3 0 2-2 1-4a5.5 5.5 0 1 1 10 0c-1 2-2 4 1 4h9v9c0 3 2 2 4 1a5.5 5.5 0 1 1 0 10c-2-1-4-2-4 1v12H3z" />
    </clipPath>
    <image href={src} width="48" height="48" clipPath="url(#piece-thumb)" preserveAspectRatio="xMidYMid slice" />
  </svg>
)

function summary(puzzle: PuzzleRecord) {
  const now = currentTry(puzzle)
  if (now.status === 'active' && now.startedAt !== null) {
    return `${puzzle.pieceCount} pieces, ${Math.floor(now.progress * 100)}% joined`
  }
  const best = bestTry(puzzle.tries)
  return best ? `${puzzle.pieceCount} pieces, best ${formatTime(best.elapsedMs)}` : `${puzzle.pieceCount} pieces, not started`
}

export function Sidebar({ activeId, open, onClose, onSelect, onNew, onDeleted }: Props) {
  const { library } = useApp()
  const { puzzles, status } = useLibraryState()
  const [renaming, setRenaming] = useState<PuzzleRecord | null>(null)
  const [deleting, setDeleting] = useState<PuzzleRecord | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [open, onClose])

  return (
    <>
      {open && <div className="fixed inset-0 z-20 bg-black/50 md:hidden" onClick={onClose} />}
      <nav
        aria-label="Puzzles"
        className={`fixed inset-y-0 left-0 z-30 flex w-72 flex-col border-r border-line bg-panel transition-[translate,visibility] duration-200 md:visible md:static md:translate-x-0 ${open ? 'visible translate-x-0' : 'invisible -translate-x-full'}`}
      >
        <div className="flex items-center gap-2 p-3">
          <Button onClick={onNew} aria-current={activeId === null ? 'page' : undefined} className="flex-1 !justify-start">
            <Icon name="plus" />
            New puzzle
          </Button>
          <IconButton icon="close" label="Close menu" onClick={onClose} className="md:hidden" />
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {status === 'ready' && puzzles.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted">Puzzles you make are kept here, on this device.</li>
          )}
          {status === 'failed' && (
            <li className="px-3 py-2 text-sm text-danger">
              Your saved puzzles couldn’t be opened. Check that this browser allows site storage, then reload.
            </li>
          )}
          {puzzles.map((p) => (
            <li key={p.id} className={`group relative rounded-xl hover:bg-hover ${p.id === activeId ? 'bg-hover' : ''}`}>
              <button
                type="button"
                onClick={() => onSelect(p.id)}
                aria-current={p.id === activeId ? 'page' : undefined}
                className="flex w-full items-center gap-3 rounded-xl p-2 text-left"
              >
                <PieceThumb src={p.thumbnail} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.title}</span>
                  <span className="block truncate text-sm text-muted">{summary(p)}</span>
                </span>
              </button>
              {p.id === activeId && (
                <div className="flex gap-1 px-2 pb-2">
                  <Button className="flex-1 !px-2 text-sm" onClick={() => setRenaming(p)}>
                    <Icon name="edit" /> Rename
                  </Button>
                  <Button look="danger" className="flex-1 !px-2 text-sm" onClick={() => setDeleting(p)}>
                    <Icon name="trash" /> Delete
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </nav>

      {renaming && (
        <Dialog title="Rename puzzle" onClose={() => setRenaming(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void library.rename(renaming.id, String(new FormData(e.currentTarget).get('title')))
              setRenaming(null)
            }}
            className="flex gap-2"
          >
            <input name="title" aria-label="Name" defaultValue={renaming.title} autoFocus required className="min-h-10 min-w-0 flex-1 rounded-lg border border-field bg-panel px-3" />
            <Button look="primary" type="submit">Rename</Button>
          </form>
        </Dialog>
      )}
      {deleting && (
        <Dialog title="Delete puzzle" onClose={() => setDeleting(null)}>
          <p className="mb-5 text-muted">
            “{deleting.title}” and its history of tries will be removed from this device. This can’t be undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setDeleting(null)}>Keep it</Button>
            <Button
              look="danger"
              onClick={() => {
                void library.delete(deleting.id)
                onDeleted(deleting.id)
                setDeleting(null)
              }}
            >
              Delete puzzle
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
