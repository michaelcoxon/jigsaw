import { useApp } from '../app/context'
import type { PuzzleRecord, TryRecord } from '../services/contracts'
import { bestTry, changeFromPrevious, formatTime, groupByCut } from '../core/tries'
import { Dialog, Segmented } from './kit'

function change(ms: number | null) {
  if (ms === null) return null
  const seconds = Math.round(ms / 1000)
  if (seconds === 0) return 'Same as before'
  return `${formatTime(Math.abs(seconds) * 1000)} ${seconds < 0 ? 'faster' : 'slower'}`
}

function TryList({ tries, all, cutLabel }: {
  tries: readonly TryRecord[]
  all: readonly TryRecord[]
  cutLabel?: (seed: number) => string | undefined
}) {
  const best = bestTry(tries)
  return (
    <ul className="divide-y divide-line">
      {[...tries].reverse().map((t) => {
        const done = t.status === 'completed'
        return (
          <li key={t.id} className="flex items-baseline justify-between gap-4 py-2.5" data-testid="try">
            <div className="min-w-0">
              <p className="font-medium">
                Try {all.indexOf(t) + 1}
                {cutLabel && <span className="ml-2 text-sm font-normal text-muted">{cutLabel(t.seed)}</span>}
              </p>
              <p className="text-sm text-muted">
                {t.startedAt
                  ? new Date(t.startedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
                  : 'Not started'}
              </p>
            </div>
            <div className="text-right">
              <p className={`tabular-nums ${done ? 'font-medium' : 'text-muted'}`}>
                {t === best && <span className="mr-2 text-sm text-accent">Best</span>}
                {formatTime(t.elapsedMs)}
              </p>
              <p className="text-sm text-muted">
                {done
                  ? change(changeFromPrevious(tries, t))
                  : `${t.status === 'active' ? 'In progress' : 'Unfinished'}, ${Math.floor(t.progress * 100)}% joined`}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Remove this, and the losing view, once the comparison is decided. */
const ComparisonNote = () => (
  <details open className="mt-3 rounded-lg border border-line px-3 py-2 text-sm text-muted">
    <summary className="font-medium text-ink">Why are there two views?</summary>
    <p className="mt-2">
      This is a trial to decide how tries should be compared. Replaying the same cut can get quicker just because you
      remember the pieces, while a new cut tests you afresh.
    </p>
    <ul className="mt-2 list-disc space-y-1 pl-5">
      <li>
        <strong className="font-medium text-ink">All together</strong> has one best time for the puzzle. It’s simpler,
        but mixes remembered cuts with new ones.
      </li>
      <li>
        <strong className="font-medium text-ink">By cut</strong> has a best time for each cut. It’s fairer, but there’s
        more to read and less history in each list.
      </li>
    </ul>
    <p className="mt-2">Play a few tries of each kind, then keep the view that better shows whether you’re improving.</p>
  </details>
)

export function HistoryDialog({ puzzle, onClose }: { puzzle: PuzzleRecord; onClose(): void }) {
  const { preferences, setPreferences } = useApp()
  const cuts = groupByCut(puzzle.tries)
  const label = (seed: number) => cuts.find((c) => c.seed === seed)?.label
  return (
    <Dialog title="Tries" onClose={onClose}>
      <Segmented
        label="Compare"
        value={preferences.historyView}
        options={[
          { value: 'all', label: 'All together' },
          { value: 'by-cut', label: 'By cut' },
        ]}
        onChange={(historyView) => setPreferences({ historyView })}
      />
      <ComparisonNote />
      <div className="mt-3">
        {preferences.historyView === 'all' ? (
          <TryList tries={puzzle.tries} all={puzzle.tries} cutLabel={label} />
        ) : (
          [...cuts].reverse().map((c) => (
            <section key={c.seed} className="mb-4">
              <h3 className="flex justify-between rounded-lg bg-hover px-3 py-2 font-medium">
                {c.label}
                <span className="text-sm font-normal text-muted">Seed {c.seed}</span>
              </h3>
              <div className="px-3">
                <TryList tries={c.tries} all={puzzle.tries} />
              </div>
            </section>
          ))
        )}
      </div>
    </Dialog>
  )
}
