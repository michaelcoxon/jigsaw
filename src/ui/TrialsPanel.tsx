import type { ReactNode } from 'react'
import { useApp } from '../app/context'
import type { PlayOptions } from '../core/contracts'
import { Button, IconButton, Segmented } from './kit'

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

function SpreadTrial({ value, onChange, children }: { value: number; onChange(value: number): void; children?: ReactNode }) {
  const percent = Math.round(value * 100)
  return (
    <Trial
      title="Variance within a puzzle"
      note={
        <>
          <p>
            This decides how much pieces in one puzzle differ from each other. Every shape setting is a middle value,
            and the seed moves each edge above or below it by up to this much.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li><Name>0%</Name> gives every edge exactly the settings you chose, as before.</li>
            <li><Name>20%</Name> turns a neck of 0.50 into anything from 0.40 to 0.60.</li>
            <li><Name>100%</Name> goes from nothing to double, within each slider’s limits.</li>
          </ul>
          <p>A setting at zero stays at zero. Connectors that would collide are still toned down.</p>
          <p>
            Pick a preset, then drag slowly from 0%. Stop where no two pieces look alike but they still seem to come
            from the same puzzle. Check it with both Classic and Random before you decide.
          </p>
        </>
      }
    >
      <div className="flex items-center gap-3">
        <input
          type="range"
          aria-label="Variance within a puzzle"
          aria-valuetext={`Plus or minus ${percent}%`}
          min={0}
          max={100}
          value={percent}
          onChange={(e) => onChange(Number(e.target.value) / 100)}
        />
        <output className="w-14 shrink-0 text-right tabular-nums">±{percent}%</output>
      </div>
      {children}
    </Trial>
  )
}

function Panel({ intro, className = '', onClose, children }: { intro: string; className?: string; onClose(): void; children: ReactNode }) {
  return (
    <aside
      aria-label="Tests"
      className={`absolute inset-x-0 bottom-0 z-10 h-1/2 overflow-y-auto border-t border-line bg-panel p-4 md:inset-y-0 md:right-0 md:left-auto md:h-auto md:w-80 md:border-t-0 md:border-l ${className}`}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold">Tests</h2>
        <IconButton icon="close" label="Close tests" onClick={onClose} className="-mr-2" />
      </div>
      <p className="mb-5 text-sm text-muted">{intro}</p>
      {children}
    </aside>
  )
}

/** Tests that change how pieces are cut, so they belong where a puzzle is made. */
export function SetupTrialsPanel({ spread, onSpread, onClose }: { spread: number; onSpread(value: number): void; onClose(): void }) {
  return (
    <Panel intro="The preview changes as you drag. New puzzles start with the last value you set." className="lg:w-88" onClose={onClose}>
      <SpreadTrial value={spread} onChange={onSpread} />
    </Panel>
  )
}

/**
 * Gameplay A/B tests, switchable while playing. When one is decided, remove its
 * Trial here, its preference, and the losing options in the puzzle style.
 */
export function TrialsPanel({ uses, noun, spread, onTrySpread, onClose }: {
  /** The options that this puzzle's style responds to. Tests of the others are left out. */
  uses: readonly (keyof PlayOptions)[]
  /** What the puzzle is of, such as "picture". */
  noun: string
  /** What this puzzle was cut with. */
  spread: number
  onTrySpread(): void
  onClose(): void
}) {
  const { preferences, setPreferences } = useApp()
  return (
    <Panel intro={uses.includes('seams') ? 'Keep playing while you switch. Seams and bevels change on the board straight away.' : 'These tests are for the next puzzle you make.'} onClose={onClose}>
      {uses.includes('seams') && <Trial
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
      </Trial>}

      {uses.includes('bevel') && <Trial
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
      </Trial>}

      <SpreadTrial value={preferences.spread} onChange={(value) => setPreferences({ spread: value })}>
        <p className="mt-2 text-sm text-muted">
          This puzzle was cut at ±{Math.round(spread * 100)}%, and its pieces never change. The slider is for new puzzles.
        </p>
        <Button className="mt-3 w-full" onClick={onTrySpread}>Try it on this {noun}</Button>
      </SpreadTrial>
    </Panel>
  )
}
