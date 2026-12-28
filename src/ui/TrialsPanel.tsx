import type { ReactNode } from 'react'
import { useApp } from '../app/context'
import { IconButton, Segmented } from './kit'

/** One A/B test: the switch, then what is compared, why, and how to decide. */
const Trial = ({ title, children, note }: { title: string; children: ReactNode; note: ReactNode }) => (
  <section className="mb-6">
    <h3 className="mb-2 font-medium">{title}</h3>
    {children}
    <details open className="mt-3 rounded-lg border border-line px-3 py-2 text-sm text-muted">
      <summary className="font-medium text-ink">What is this testing?</summary>
      <div className="mt-2 space-y-2">{note}</div>
    </details>
  </section>
)

const Name = ({ children }: { children: ReactNode }) => <strong className="font-medium text-ink">{children}</strong>

/**
 * Gameplay A/B tests, switchable while playing. When one is decided, remove its
 * Trial here, its preference, and the losing options in the puzzle style.
 */
export function TrialsPanel({ onClose }: { onClose(): void }) {
  const { preferences, setPreferences } = useApp()
  return (
    <aside
      aria-label="Tests"
      className="absolute inset-x-0 bottom-0 z-10 h-1/2 overflow-y-auto border-t border-line bg-panel p-4 md:inset-y-0 md:right-0 md:left-auto md:h-auto md:w-80 md:border-t-0 md:border-l"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold">Tests</h2>
        <IconButton icon="close" label="Close tests" onClick={onClose} className="-mr-2" />
      </div>
      <p className="mb-5 text-sm text-muted">Keep playing while you switch. Changes show on the board straight away.</p>

      <Trial
        title="Seams between joined pieces"
        note={
          <>
            <p>
              This decides how much of the cut you still see once pieces join. The softer bevel is wider, so full seams
              cover more of the picture than they used to.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li><Name>Full</Name> keeps every edge as strong as on a loose piece. It looks most like cardboard.</li>
              <li><Name>Faint</Name> clears the picture but still shows the cuts.</li>
              <li><Name>None</Name> hides the cuts, so joined pieces become one picture.</li>
            </ul>
            <p>
              Join a section of ten or more pieces, then switch. Keep the one where you can read the picture and still
              tell at a glance what has joined.
            </p>
          </>
        }
      >
        <Segmented
          label="Seams between joined pieces"
          value={preferences.seams}
          options={[
            { value: 'full', label: 'Full' },
            { value: 'faint', label: 'Faint' },
            { value: 'none', label: 'None' },
          ]}
          onChange={(seams) => setPreferences({ seams })}
        />
      </Trial>

      <Trial
        title="Bevel strength"
        note={
          <>
            <p>This decides how rounded the edge of a piece looks. The original edge was too sharp.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li><Name>Sharp</Name> is the original thin, hard line, kept for reference.</li>
              <li><Name>Soft</Name> is a wider edge that fades into the picture.</li>
              <li><Name>Softer</Name> is wider again. It looks thicker, but shades more of each piece.</li>
            </ul>
            <p>
              Compare them zoomed in, then with the whole puzzle in view. Keep the one that looks solid up close without
              hiding detail on small pieces.
            </p>
          </>
        }
      >
        <Segmented
          label="Bevel strength"
          value={preferences.bevel}
          options={[
            { value: 'sharp', label: 'Sharp' },
            { value: 'soft', label: 'Soft' },
            { value: 'softer', label: 'Softer' },
          ]}
          onChange={(bevel) => setPreferences({ bevel })}
        />
      </Trial>
    </aside>
  )
}
