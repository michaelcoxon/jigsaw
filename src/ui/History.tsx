import type { PuzzleRecord, TryRecord } from '../services/contracts'
import { bestTry, changeFromPrevious, formatTime } from '../core/tries'
import { Dialog } from './kit'

function change(ms: number | null) {
  if (ms === null) return null
  const seconds = Math.round(ms / 1000)
  if (seconds === 0) return 'Same as before'
  return `${formatTime(Math.abs(seconds) * 1000)} ${seconds < 0 ? 'faster' : 'slower'}`
}

function TryList({ tries }: { tries: readonly TryRecord[] }) {
  const best = bestTry(tries)
  return (
    <ul className="divide-y divide-line">
      {[...tries].reverse().map((t) => {
        const done = t.status === 'completed'
        return (
          <li key={t.id} className="flex items-baseline justify-between gap-4 py-2.5" data-testid="try">
            <div className="min-w-0">
              <p className="font-medium">Try {tries.indexOf(t) + 1}</p>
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

export const HistoryDialog = ({ puzzle, onClose }: { puzzle: PuzzleRecord; onClose(): void }) => (
  <Dialog title="Tries" onClose={onClose}>
    <p className="text-sm text-muted">Every try uses exactly the same pieces, so you can compare the times.</p>
    <TryList tries={puzzle.tries} />
  </Dialog>
)
