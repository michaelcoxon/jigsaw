import { useEffect, useRef, useState } from 'react'
import { canReplay, currentTry, notSaved } from '../app/library'
import { isPuzzleFile, PuzzleFileError } from '../app/puzzleFile'
import { useApp, useLibraryState } from '../app/context'
import type { PuzzleRecord } from '../services/contracts'
import { bestTry, formatTime } from '../core/tries'
import { resolveStyle } from '../styles/registry'
import { ActionMenu, Button, Dialog, Icon, IconButton, SplitButton } from './kit'
import { RetryDialog } from './RetryDialog'

interface Props {
  activeId: string | null
  /** Always shown beside the page on wide screens. Otherwise it slides over the page. */
  docked: boolean
  open: boolean
  onClose(): void
  /** `keepOpen` lets a mouse or keyboard click through the list. It is false for touch, where the list hides the board. */
  onSelect(id: string, keepOpen: boolean): void
  onNew(): void
  /** After an import or a retry with new pieces. */
  onCreated(id: string): void
  onNewSettings(puzzle: PuzzleRecord): void
  onDeleted(id: string): void
}

const SQUIRCLE = 'M24 0C42 0 48 6 48 24S42 48 24 48 0 42 0 24 6 0 24 0z'

/** The thumbnail is cut to a squircle. CSS has `corner-shape` for this, but not in every browser yet. */
const PuzzleThumb = ({ src }: { src: string }) => (
  <svg viewBox="0 0 48 48" className="size-12 shrink-0" aria-hidden>
    <clipPath id="puzzle-thumb">
      <path d={SQUIRCLE} />
    </clipPath>
    {/* Clipped once, together: blending over an edge that is already clipped leaves it jagged. */}
    <g clipPath="url(#puzzle-thumb)">
      <image href={src} width="48" height="48" preserveAspectRatio="xMidYMid slice" />
      {/* A bright rim in the picture's own colours, then a faint line that keeps the edge smooth where the rim
          matches the page. The outer half of each is clipped away. */}
      <path d={SQUIRCLE} className="fill-none stroke-field/20 stroke-4 mix-blend-color-dodge" />
      <path d={SQUIRCLE} className="fill-none stroke-ink/20 stroke-2" />
    </g>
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

export function Sidebar({ activeId, docked, open, onClose, onSelect, onNew, onCreated, onNewSettings, onDeleted }: Props) {
  const { library, services } = useApp()
  const { puzzles, status, loadError } = useLibraryState()
  const [renaming, setRenaming] = useState<PuzzleRecord | null>(null)
  const [deleting, setDeleting] = useState<PuzzleRecord | null>(null)
  const [retrying, setRetrying] = useState<PuzzleRecord | null>(null)

  const nav = useRef<HTMLElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null)
  const inDialog = renaming !== null || deleting !== null || retrying !== null || problem !== null

  async function exportPuzzle(puzzle: PuzzleRecord) {
    try {
      await services.files.send(await library.export(puzzle.id))
    } catch (error) {
      console.error(error)
      setProblem({
        title: 'Puzzle not exported',
        text: `“${puzzle.title}” couldn’t be exported. Its ${resolveStyle(puzzle.definition.styleId, puzzle.definition.shapeId).style.noun} may have been cleared from browser storage.`,
      })
    }
  }

  async function importPuzzle(file: File) {
    const title = 'Puzzle not imported'
    // Phones don't know the file type, so the picker can't filter for it.
    if (!isPuzzleFile(file.name)) {
      setProblem({ title, text: `“${file.name}” isn’t a puzzle file. Choose one that ends in .jigsaw or .jigsaw3d. To use a picture or 3D model, choose New puzzle.` })
      return
    }
    try {
      onCreated((await library.import(file)).id)
    } catch (error) {
      if (!(error instanceof PuzzleFileError)) console.error(error)
      setProblem({ title, text: error instanceof PuzzleFileError ? error.message : notSaved(error) })
    }
  }

  async function playAgain(puzzle: PuzzleRecord) {
    setRetrying(null)
    await library.retry(puzzle.id)
    onSelect(puzzle.id, false)
  }

  async function recut(puzzle: PuzzleRecord) {
    setRetrying(null)
    try {
      onCreated((await library.recut(puzzle)).id)
    } catch (error) {
      console.error(error)
      setProblem({ title: 'Puzzle not created', text: notSaved(error) })
    }
  }

  // While it lies over the page, the list stays until the player clicks away from it.
  useEffect(() => {
    if (!open || inDialog) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onDown = (e: PointerEvent) => !nav.current!.contains(e.target as Node) && onClose()
    addEventListener('keydown', onKey)
    addEventListener('pointerdown', onDown)
    return () => {
      removeEventListener('keydown', onKey)
      removeEventListener('pointerdown', onDown)
    }
  }, [open, inDialog, onClose])

  useEffect(() => {
    // Opened from the keyboard: carry on inside the list.
    if (open && document.activeElement?.matches('main :focus-visible')) nav.current!.querySelector('button')!.focus()
  }, [open])

  return (
    <>
      {open && <div className="fixed inset-0 z-20 bg-black/50 md:hidden" onClick={onClose} />}
      <nav
        ref={nav}
        aria-label="Puzzles"
        className={`fixed inset-y-0 left-0 z-30 flex w-72 flex-col border-r border-line bg-panel transition-[translate,visibility] duration-200 ${docked ? 'md:visible md:static md:translate-x-0' : 'shadow-xl'} ${open ? 'visible translate-x-0' : 'invisible -translate-x-full'}`}
      >
        <div className="flex items-center gap-2 p-3">
          <SplitButton
            onClick={onNew}
            aria-current={activeId === null ? 'page' : undefined}
            className="flex-1"
            menuLabel="More ways to add a puzzle"
            items={[{ icon: 'import', label: 'Import puzzle', onSelect: () => picker.current!.click() }]}
          >
            <span className="text-accent"><Icon name="plus" /></span>
            New puzzle
          </SplitButton>
          {/* Outside the menu, which is gone by the time a file has been chosen. */}
          <input
            ref={picker}
            type="file"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              // Lets the same file be chosen again.
              e.target.value = ''
              if (file) void importPuzzle(file)
            }}
          />
          <IconButton icon="close" label="Close menu" onClick={onClose} className={docked ? 'md:hidden' : ''} />
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {status === 'ready' && puzzles.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted">Puzzles you make are kept here, on this device.</li>
          )}
          {status === 'failed' && (
            <li className="px-3 py-2 text-sm text-danger">
              {loadError}
            </li>
          )}
          {puzzles.map((p) => (
            <li key={p.id} className={`flex items-center rounded-xl pr-1 hover:bg-hover ${p.id === activeId ? 'bg-hover' : ''}`}>
              <button
                type="button"
                onClick={(e) => onSelect(p.id, (e.nativeEvent as PointerEvent).pointerType !== 'touch')}
                aria-current={p.id === activeId ? 'page' : undefined}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-left"
              >
                <PuzzleThumb src={p.thumbnail} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.title}</span>
                  <span className="block truncate text-sm text-muted">{summary(p)}</span>
                </span>
              </button>
              <ActionMenu
                label={`Actions for ${p.title}`}
                items={[
                  ...(canReplay(p) ? [{ icon: 'retry', label: 'Retry', onSelect: () => setRetrying(p) } as const] : []),
                  { icon: 'rename', label: 'Rename', onSelect: () => setRenaming(p) },
                  { icon: 'export', label: 'Export', onSelect: () => void exportPuzzle(p) },
                  { icon: 'delete', label: 'Delete', danger: true, onSelect: () => setDeleting(p) },
                ]}
              />
            </li>
          ))}
        </ul>
      </nav>

      {retrying && (
        <RetryDialog
          unfinished={false}
          onClose={() => setRetrying(null)}
          onSamePieces={() => void playAgain(retrying)}
          onNewPieces={() => void recut(retrying)}
          onNewSettings={() => {
            setRetrying(null)
            onNewSettings(retrying)
          }}
        />
      )}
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
      {problem && (
        <Dialog title={problem.title} onClose={() => setProblem(null)}>
          <p className="text-muted">{problem.text}</p>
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
