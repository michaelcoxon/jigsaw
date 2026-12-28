import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../app/context'
import { currentTry, notSaved } from '../app/library'
import { Stopwatch } from '../app/stopwatch'
import { ShownError } from '../core/errors'
import type { Game, OpenSource, PlayOptions } from '../core/contracts'
import { SPREAD } from '../core/spread'
import { bestTry, formatTime } from '../core/tries'
import type { PuzzleRecord, TryRecord } from '../services/contracts'
import { resolveStyle } from '../styles/registry'
import { backgroundStyle } from './background'
import { Confetti } from './Confetti'
import { HistoryDialog } from './History'
import { Button, Dialog, Icon, IconButton } from './kit'
import { PlaySettingsDialog } from './PlaySettingsDialog'
import { RetryDialog } from './RetryDialog'
import { TrialsPanel } from './TrialsPanel'

const SAVE_DELAY = 400
const TIME_SAVE_INTERVAL = 10_000

interface Props {
  puzzle: PuzzleRecord
  trialsOpen: boolean
  onTrials(open: boolean): void
  onMenu(): void
  onOpen(id: string): void
  /** With a `spread`, the form starts with that instead of the puzzle's own. */
  onNewSettings(puzzle: PuzzleRecord, spread?: number): void
}

/** The finished puzzle, drawn by its style. */
function Reference({ source, className }: { source: OpenSource; className: string }) {
  const host = useRef<HTMLSpanElement>(null)
  useEffect(() => source.showReference(host.current!), [source])
  return <span ref={host} className={`block ${className}`} />
}

/** Mount with the try's id as key: each try gets a fresh game and stopwatch. */
export function PlayScreen({ puzzle, trialsOpen, onTrials, onMenu, onOpen, onNewSettings }: Props) {
  const { services, library, preferences, setPreferences } = useApp()
  const { style } = resolveStyle(puzzle.definition.styleId, puzzle.definition.shapeId)
  const current = currentTry(puzzle)
  const [initial] = useState({ puzzle, attempt: current })
  const [watch] = useState(() => new Stopwatch(initial.attempt.elapsedMs))
  const host = useRef<HTMLDivElement>(null)
  const game = useRef<Game | null>(null)
  const startedAt = useRef(initial.attempt.startedAt)
  const muted = useRef(preferences.muted)
  const { holes, seams, bevel } = preferences
  const options = useRef<PlayOptions>({ holes, seams, bevel })

  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState<string | null>(null)
  const [source, setSource] = useState<OpenSource | null>(null)
  const [started, setStarted] = useState(initial.attempt.startedAt !== null)
  // A try that was already under way opens paused, so a reload never costs time.
  const [paused, setPaused] = useState(initial.attempt.status === 'active' && initial.attempt.startedAt !== null)
  const [progress, setProgress] = useState(initial.attempt.progress)
  const [elapsed, setElapsed] = useState(initial.attempt.elapsedMs)
  const [bigReference, setBigReference] = useState(false)
  const [dialog, setDialog] = useState<'retry' | 'tries' | 'settings' | 'won' | 'failed' | null>(null)
  const [notCreated, setNotCreated] = useState('')
  const [celebrating, setCelebrating] = useState(false)
  const complete = current.status === 'completed'

  useEffect(() => {
    muted.current = preferences.muted
  }, [preferences.muted])

  useEffect(() => {
    options.current = { holes, seams, bevel }
    game.current?.setOptions(options.current)
  }, [holes, seams, bevel])

  const persist = useCallback(
    async (extra: Partial<TryRecord> = {}) => {
      if (!game.current || startedAt.current === null) return
      await library.recordProgress(
        initial.puzzle.id,
        initial.attempt.id,
        { startedAt: startedAt.current, elapsedMs: watch.elapsed, progress: game.current.progress, ...extra },
        game.current.snapshot(),
      )
    },
    [library, initial, watch],
  )

  useEffect(() => {
    let stale = false
    let source: OpenSource | null = null
    let saveTimer = 0
    const { definition, imageId } = initial.puzzle
    const { attempt } = initial

    async function start() {
      const { style, shape } = resolveStyle(definition.styleId, definition.shapeId)
      const stores = library.storesOf(initial.puzzle.id)
      const [blob, snapshot] = await Promise.all([stores.images.load(imageId), stores.progress.load(attempt.id)])
      if (!blob) throw new Error('Image is missing')
      source = await style.open(blob, definition)
      if (stale) return source.close()
      setSource(source)
      const cut = source.cut({
        targetPieces: definition.targetPieces,
        seed: definition.seed,
        shape,
        values: definition.shapeValues,
      })
      game.current = cut.createGame({
        host: host.current!,
        seed: definition.seed,
        snapshot,
        options: options.current,
        events: {
          onMove() {
            if (startedAt.current !== null) return
            startedAt.current = Date.now()
            setStarted(true)
          },
          onJoin() {
            if (!muted.current) services.sound.join()
          },
          onChange() {
            setProgress(game.current!.progress)
            clearTimeout(saveTimer)
            saveTimer = window.setTimeout(() => void persist(), SAVE_DELAY)
          },
          onComplete() {
            clearTimeout(saveTimer)
            watch.setRunning(false)
            setElapsed(watch.elapsed)
            void persist({ status: 'completed', finishedAt: Date.now(), progress: 1 })
            if (!muted.current) services.sound.complete()
            setDialog('won')
            setCelebrating(true)
          },
        },
      })
      setLoading(false)
    }

    start().catch((error) => {
      console.error(error)
      if (!stale) setFailure(error instanceof ShownError ? error.message : `This puzzle couldn’t be opened. Its ${style.noun} may have been cleared from browser storage.`)
    })

    return () => {
      stale = true
      clearTimeout(saveTimer)
      void persist()
      game.current?.dispose()
      game.current = null
      setSource(null)
      source?.close()
    }
  }, [initial, services, library, style, persist, watch])

  useEffect(() => {
    if (complete || !started) return
    const sync = () => watch.setRunning(!paused && document.visibilityState === 'visible')
    const onVisibility = () => {
      sync()
      if (document.visibilityState === 'hidden') void persist()
    }
    const onLeave = () => void persist()
    sync()
    const tick = setInterval(() => setElapsed(watch.elapsed), 250)
    const save = setInterval(() => !paused && void persist(), TIME_SAVE_INTERVAL)
    document.addEventListener('visibilitychange', onVisibility)
    addEventListener('pagehide', onLeave)
    return () => {
      watch.setRunning(false)
      clearInterval(tick)
      clearInterval(save)
      document.removeEventListener('visibilitychange', onVisibility)
      removeEventListener('pagehide', onLeave)
    }
  }, [started, paused, complete, watch, persist])

  function togglePause() {
    setPaused((p) => !p)
    void persist()
  }

  function openRetry() {
    if (started && !complete) setPaused(true)
    setDialog('retry')
  }

  async function retry() {
    await persist()
    await library.retry(puzzle.id)
  }

  async function recut() {
    try {
      onOpen((await library.recut(puzzle)).id)
    } catch (error) {
      console.error(error)
      setNotCreated(notSaved(error))
      setDialog('failed')
    }
  }

  const finishedTries = puzzle.tries.filter((t) => t.status === 'completed')
  const previousBest = bestTry(finishedTries.filter((t) => t.id !== current.id))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-1 border-b border-line bg-panel px-2 py-1.5">
        <IconButton icon="menu" label="Open menu" onClick={onMenu} />
        <div className="min-w-0 flex-1 px-2">
          <h1 className="truncate font-semibold">{puzzle.title}</h1>
          <p className="text-sm text-muted" data-testid="progress">
            {Math.floor(progress * 100)}% of {puzzle.pieceCount} pieces joined
          </p>
        </div>
        <span role="timer" aria-label="Time played" className="min-w-16 text-right text-lg font-medium tabular-nums">
          {formatTime(elapsed)}
        </span>
        <IconButton
          icon={paused ? 'play' : 'pause'}
          label={paused ? 'Resume' : 'Pause'}
          disabled={!started || complete}
          onClick={togglePause}
          className="disabled:invisible"
        />
        <div className="flex w-full justify-between sm:w-auto sm:border-l sm:border-line sm:pl-1">
          <IconButton icon="image" label={`Show ${style.noun}`} aria-pressed={preferences.showReference} onClick={() => setPreferences({ showReference: !preferences.showReference })} />
          {style.uses.includes('holes') && <IconButton icon="sliders" label="Play settings" onClick={() => setDialog('settings')} />}
          <IconButton icon={preferences.muted ? 'muted' : 'sound'} label={preferences.muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setPreferences({ muted: !preferences.muted })} />
          <IconButton icon="history" label="Tries" onClick={() => setDialog('tries')} />
          <IconButton icon="flask" label="Tests" aria-pressed={trialsOpen} onClick={() => onTrials(!trialsOpen)} />
          <IconButton icon="retry" label="Retry puzzle" onClick={openRetry} />
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden" style={backgroundStyle(puzzle.background)}>
        <div ref={host} className="absolute inset-0" inert={paused} />
        {loading && !failure && <p className="absolute inset-0 grid place-items-center">Cutting the pieces…</p>}
        {failure && <p role="alert" className="absolute inset-0 grid place-items-center p-8 text-center">{failure}</p>}

        {!paused && !loading && (
          <div className={`absolute right-3 flex flex-col rounded-xl bg-raised p-1 shadow-md ${trialsOpen ? 'bottom-[calc(50%+0.75rem)] md:right-[20.75rem] md:bottom-3' : 'bottom-3'}`}>
            <IconButton icon="plus" label="Zoom in" onClick={() => game.current?.zoomBy(1.35)} />
            <IconButton icon="minus" label="Zoom out" onClick={() => game.current?.zoomBy(1 / 1.35)} />
            <IconButton icon="fit" label="Show all pieces" onClick={() => game.current?.fit()} />
          </div>
        )}
        {!paused && preferences.showReference && source && (
          <button
            type="button"
            aria-label={`${bigReference ? 'Shrink' : 'Enlarge'} ${style.noun}`}
            onClick={() => setBigReference(!bigReference)}
            className={`absolute left-3 rounded-lg bg-raised p-1.5 shadow-md ${trialsOpen ? 'bottom-[calc(50%+0.75rem)] md:bottom-3' : 'bottom-3'}`}
          >
            <Reference source={source} className={bigReference ? '*:max-h-[60vh] *:max-w-[70vw] md:*:max-w-[45vw]' : '*:max-h-32 *:max-w-40'} />
          </button>
        )}
        {paused && !loading && (
          <div className="absolute inset-0 grid place-items-center bg-table" data-testid="paused">
            <div className="text-center">
              <p className="mb-1 text-2xl font-semibold">Paused</p>
              <p className="mb-5 text-muted">The pieces are hidden while the clock is stopped.</p>
              <Button look="primary" onClick={togglePause}>
                <Icon name="play" />
                Resume puzzle
              </Button>
            </div>
          </div>
        )}
        {trialsOpen && (
          <TrialsPanel
            uses={style.uses}
            noun={style.noun}
            spread={puzzle.definition.shapeValues[SPREAD] ?? 0}
            onTrySpread={() => onNewSettings(puzzle, preferences.spread)}
            onClose={() => onTrials(false)}
          />
        )}
      </div>

      {dialog === 'tries' && <HistoryDialog puzzle={puzzle} onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <PlaySettingsDialog onClose={() => setDialog(null)} />}
      {dialog === 'retry' && (
        <RetryDialog
          unfinished={started && !complete}
          onClose={() => setDialog(null)}
          onSamePieces={() => void retry()}
          onNewPieces={() => void recut()}
          onNewSettings={() => onNewSettings(puzzle)}
        />
      )}
      {dialog === 'failed' && (
        <Dialog title="Puzzle not created" onClose={() => setDialog(null)}>
          <p className="text-muted">{notCreated}</p>
        </Dialog>
      )}
      {dialog === 'won' && (
        <Dialog title="Puzzle complete" onClose={() => setDialog(null)}>
          <p className="text-5xl font-semibold tabular-nums">{formatTime(elapsed)}</p>
          <p className="mt-2 mb-5 text-muted">
            {!previousBest
              ? `Your first finish at ${puzzle.pieceCount} pieces.`
              : elapsed < previousBest.elapsedMs
                ? `A new best. The previous one was ${formatTime(previousBest.elapsedMs)}.`
                : `Your best is still ${formatTime(previousBest.elapsedMs)}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button look="primary" onClick={() => setDialog(null)}>See the {style.noun}</Button>
            <Button onClick={() => setDialog('tries')}>See tries</Button>
            <Button onClick={() => setDialog('retry')}>Retry puzzle</Button>
          </div>
        </Dialog>
      )}
      {/* After the dialogs, so that it opens on top of them. */}
      {celebrating && <Confetti onDone={() => setCelebrating(false)} />}
    </div>
  )
}
