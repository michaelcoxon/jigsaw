import { useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { useApp } from '../app/context'
import { notSaved } from '../app/library'
import { isPuzzleFile, PuzzleFileError } from '../app/puzzleFile'
import { ShownError } from '../core/errors'
import type { Curve, Cut, EdgeShape, OpenSource, PlayOptions, PuzzleStyle, ShapeParam, ShapeValues, ShapeVariance } from '../core/contracts'
import { boundsOf, sample, toSvgPath } from '../core/curve'
import { plainBackground } from '../core/background'
import { MAX_SEED, randomSeed } from '../core/rng'
import { SPREAD } from '../core/spread'
import type { ImportedSource, PuzzleRecord, PuzzleSettings } from '../services/contracts'
import { resolveStyle, styles } from '../styles/registry'
import { backgroundStyle } from './background'
import { BackgroundPicker } from './BackgroundPicker'
import { Button, Icon, IconButton } from './kit'
import { SetupTrialsPanel } from './TrialsPanel'

/** The values without a slider on the form, as new puzzles get them. */
const hiddenValues = (shape: EdgeShape, spread: number): ShapeValues =>
  Object.fromEntries(shape.params.filter((p) => p.hidden).map((p) => [p.key, p.key === SPREAD ? spread : shape.defaults[p.key]]))

const freshSettings = (spread: number, style: PuzzleStyle = styles[0]): PuzzleSettings => {
  const shape = style.shapes[0]
  return { styleId: style.id, shapeId: shape.id, shapeValues: { ...shape.defaults, ...hiddenValues(shape, spread) }, targetPieces: style.pieces.initial, seed: randomSeed() }
}

function Preview({ noun, cut, mode, bevel, className }: {
  noun: string
  cut: Cut
  mode: 'whole' | 'detail'
  bevel: PlayOptions['bevel']
  className: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const aspect = mode === 'whole' ? cut.aspect : 1
  const longest = mode === 'whole' ? 1400 : 440
  useEffect(() => {
    const canvas = ref.current!
    canvas.width = Math.max(1, Math.round(aspect >= 1 ? longest : longest * aspect))
    canvas.height = Math.max(1, Math.round(aspect >= 1 ? longest / aspect : longest))
    return cut.preview({ canvas, mode, bevel })
  }, [cut, mode, bevel, aspect, longest])
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={mode === 'whole' ? `Your ${noun} with the cut lines` : 'Close-up of the piece shapes'}
      data-testid={`preview-${mode}`}
      className={className}
    />
  )
}

/** The drop target is a real piece from the generator, so it follows the shape sliders. */
function PieceDropzone({ outline, over }: { outline: Curve; over: boolean }) {
  const { x, y, width, height } = boundsOf(sample(outline), 1)
  return (
    <svg viewBox={`${x - 4} ${y - 4} ${width + 8} ${height + 8}`} className="absolute inset-0 size-full" aria-hidden>
      <path
        d={toSvgPath(outline)}
        className={over ? 'fill-hover stroke-accent' : 'fill-raised stroke-field'}
        strokeWidth="1.2"
        strokeDasharray="4 3"
        strokeLinejoin="round"
      />
    </svg>
  )
}

interface Props {
  from: PuzzleRecord | null
  /** Replaces the one `from` was cut with. */
  spread?: number
  trialsOpen: boolean
  onTrials(open: boolean): void
  onCreated(id: string): void
}

/** A copy of a puzzle's settings, which cuts the same pieces unless it is given another spread. */
function copiedSettings({ definition }: PuzzleRecord, spread?: number): PuzzleSettings {
  if (spread === undefined) return definition
  const { shape } = resolveStyle(definition.styleId, definition.shapeId)
  return { ...definition, shapeValues: { ...definition.shapeValues, ...hiddenValues(shape, spread) } }
}

export function SetupScreen({ from, spread, trialsOpen, onTrials, onCreated }: Props) {
  const { services, library, preferences, setPreferences } = useApp()
  const { bevel } = preferences
  const [imported, setImported] = useState<ImportedSource | null>(null)
  const [source, setSource] = useState<OpenSource | null>(null)
  const [settings, setSettings] = useState<PuzzleSettings>(() => (from ? copiedSettings(from, spread) : freshSettings(preferences.spread)))
  const [background, setBackground] = useState(from?.background ?? plainBackground)
  const [title, setTitle] = useState(() => (from ? library.titleAfter(from.title) : ''))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)

  useEffect(() => {
    if (!from) return
    let stale = false
    const { style } = resolveStyle(from.definition.styleId, from.definition.shapeId)
    library
      .storesOf(from.id)
      .images.load(from.imageId)
      .then((blob) => (blob ? style.open(blob, from.definition) : Promise.reject(new Error('missing'))))
      .then((opened) => (stale ? opened.close() : setSource(opened)))
      .catch((e) => !stale && setError(e instanceof ShownError ? e.message : `The ${style.noun} for this puzzle couldn’t be loaded. Choose another file.`))
    return () => {
      stale = true
    }
  }, [from, library])
  // Each source is replaced at most a few times, and its previews are gone by then.
  useEffect(() => () => source?.close(), [source])

  const { style, shape } = resolveStyle(settings.styleId, settings.shapeId)
  const calm = useDeferredValue(settings)
  const wanted = useMemo(() => {
    const { targetPieces, seed, shapeValues: values } = calm
    return { targetPieces, seed, shape: resolveStyle(calm.styleId, calm.shapeId).shape, values }
  }, [calm])
  const cut = useMemo(() => source?.cut(wanted) ?? null, [source, wanted])
  const outline = useMemo(() => (source ? null : style.samplePiece(wanted)), [source, style, wanted])
  const facts = imported?.facts ?? from?.definition
  const plan = source && facts ? style.plan(facts, settings.targetPieces) : null

  // An untouched copy of an old puzzle keeps its pieces. Moving a slider changes them anyway, so it gets today's behaviour.
  const current = hiddenValues(shape, settings.shapeValues[SPREAD] ?? preferences.spread)

  const change = (patch: Partial<PuzzleSettings>) => setSettings((s) => ({ ...s, ...patch }))

  async function choose(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      if (isPuzzleFile(file.name)) return onCreated((await library.import(file)).id)
      const { source: kind, importer } = services.sources.find((s) => s.importer.accepts(file))!
      const next = await importer.import(file)
      // Another kind of file needs another style, which starts with settings of its own.
      const nextStyle = style.source === kind ? style : styles.find((s) => s.source === kind)!
      const opened = await nextStyle.open(next.blob, next.facts)
      if (nextStyle !== style) setSettings(freshSettings(preferences.spread, nextStyle))
      setSource(opened)
      setImported(next)
      if (!title) setTitle(next.suggestedTitle)
    } catch (e) {
      const saving = isPuzzleFile(file.name) && !(e instanceof PuzzleFileError)
      if (saving) console.error(e)
      setError(saving ? notSaved(e) : e instanceof Error ? e.message : 'This image couldn’t be opened.')
    } finally {
      setBusy(false)
    }
  }

  async function create() {
    if (!source) return
    setBusy(true)
    setError(null)
    try {
      const made = imported ? ({ kind: 'imported', image: imported } as const) : ({ kind: 'existing', from: from! } as const)
      const puzzle = await library.create(title, made, settings, background)
      onCreated(puzzle.id)
    } catch (e) {
      console.error(e)
      setError(notSaved(e))
      setBusy(false)
    }
  }

  const dropProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault()
      setOver(true)
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      setOver(false)
      void choose(e.dataTransfer.files[0])
    },
  }
  const fileInput = (
    <input
      type="file"
      // The type for browsers that know it, the extension for the rest.
      accept="image/*,model/gltf-binary,.glb"
      aria-label="Choose an image"
      className="absolute inset-0 cursor-pointer opacity-0"
      disabled={busy}
      onChange={(e) => void choose(e.target.files?.[0])}
    />
  )

  const varied = shape.variance?.full ?? {}
  const slider = (p: ShapeParam) => (
    <div key={p.key}>
      <label htmlFor={`shape-${p.key}`} className="text-sm font-medium">{p.label}</label>
      <input
        id={`shape-${p.key}`}
        type="range"
        min={p.min}
        max={p.max}
        step={p.step}
        value={settings.shapeValues[p.key] ?? p.whenMissing?.(settings.shapeValues) ?? p.min}
        onChange={(e) => change({ shapeValues: { ...settings.shapeValues, ...current, [p.key]: Number(e.target.value) } })}
      />
      <div className="flex justify-between text-xs text-muted" aria-hidden>
        <span>{p.low}</span>
        <span>{p.high}</span>
      </div>
    </div>
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden" {...dropProps}>
        <section className="relative flex min-h-80 flex-[1_0_auto] items-center justify-center bg-table p-4 md:p-8 lg:min-h-0 lg:flex-1" style={cut ? backgroundStyle(background) : undefined}>
          {cut ? (
            <Preview key={style.id} noun={style.noun} cut={cut} mode="whole" bevel={bevel} className="max-h-[55dvh] max-w-full lg:max-h-full" />
          ) : (
            <div className="relative flex max-w-full flex-col items-center gap-4 rounded-2xl p-2 has-focus-visible:outline-2 has-focus-visible:outline-accent">
              <div className="relative size-60 max-w-full md:size-[24rem]">
                {outline && <PieceDropzone outline={outline} over={over} />}
              </div>
              {/* Under the piece, not in it: a deep hole can reach the middle. */}
              <div className="text-center">
                <p className="text-lg font-semibold">{busy ? 'Opening…' : 'Choose an image'}</p>
                <p className="text-sm text-muted">or drop one here, or a .jigsaw file</p>
                <p className="text-sm text-muted">3D models (.glb) work too</p>
              </div>
              {fileInput}
            </div>
          )}
          <IconButton icon="flask" label="Tests" aria-pressed={trialsOpen} onClick={() => onTrials(!trialsOpen)} className="!absolute top-3 right-3 bg-raised shadow-md" />
        </section>

        <form
          className="flex shrink-0 flex-col gap-6 border-line bg-panel px-5 pt-5 lg:w-88 lg:overflow-y-auto lg:border-l"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <div>
            <h1 className="text-2xl font-semibold">{from ? 'Same image, new settings' : 'New puzzle'}</h1>
            <p className="mt-1 text-sm text-muted">
              {from
                ? 'This makes a separate puzzle. Change nothing to make an exact copy.'
                : 'Your image stays on this device.'}
            </p>
          </div>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}

          {cut?.warning && <p role="status" className="rounded-lg border border-line bg-raised px-3 py-2 text-sm">{cut.warning}</p>}

          {source && (
            <div className="flex items-end gap-2">
              <label className="min-w-0 flex-1 text-sm font-medium">
                Name
                <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-field bg-raised px-3 text-base font-normal" />
              </label>
              <div className="relative inline-flex min-h-10 items-center rounded-lg bg-hover px-3 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-accent">
                Change image
                {fileInput}
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="pieces" className="font-medium">Pieces</label>
              <PieceCountInput min={style.pieces.min} max={style.pieces.max} value={settings.targetPieces} onChange={(targetPieces) => change({ targetPieces })} />
            </div>
            <input
              id="pieces"
              type="range"
              min={style.pieces.min}
              max={style.pieces.max}
              value={settings.targetPieces}
              onChange={(e) => change({ targetPieces: Number(e.target.value) })}
            />
            <p className="text-sm text-muted" data-testid="plan">
              {plan ? `Makes ${plan.pieceCount} pieces, ${plan.label}` : 'The exact number depends on the image’s proportions.'}
            </p>
          </div>

          <fieldset className="flex flex-col gap-4">
            <legend className="mb-2 font-medium">Piece shape</legend>
            <div className="flex flex-wrap gap-2">
              {shape.presets.map((p) => {
                const active = Object.keys(p.values).every((key) => p.values[key] === settings.shapeValues[key])
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => change({ shapeValues: { ...p.values, [SPREAD]: current[SPREAD] } })}
                    className="min-h-9 rounded-full border border-field px-3 text-sm hover:bg-hover aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent"
                  >
                    {p.name}
                  </button>
                )
              })}
            </div>
            {cut && (
              <Preview key={style.id} noun={style.noun} cut={cut} mode="detail" bevel={bevel} className="size-52 self-center" />
            )}
            {shape.variance && (
              <VarianceSlider
                variance={shape.variance}
                values={settings.shapeValues}
                onChange={(values) => change({ shapeValues: { ...settings.shapeValues, ...current, ...values } })}
              />
            )}
            {shape.params.filter((p) => !p.hidden && !(p.key in varied)).map(slider)}
            {shape.variance && (
              <details>
                <summary className="text-sm font-medium">Fine-tune the variance</summary>
                <div className="mt-3 flex flex-col gap-4">{shape.params.filter((p) => p.key in varied).map(slider)}</div>
              </details>
            )}
          </fieldset>

          <div>
            <h2 className="font-medium">Background</h2>
            <p className="mb-3 text-sm text-muted">Part of the puzzle, so it can’t be changed later.</p>
            <BackgroundPicker value={background} onChange={setBackground} />
          </div>

          <div>
            <label htmlFor="seed" className="font-medium">Seed</label>
            <div className="mt-1 flex gap-2">
              <input
                id="seed"
                type="number"
                min={1}
                max={MAX_SEED}
                required
                value={settings.seed || ''}
                onChange={(e) => change({ seed: Math.min(MAX_SEED, Math.max(0, Math.floor(Number(e.target.value)))) })}
                className="min-h-10 min-w-0 flex-1 rounded-lg border border-field bg-raised px-3 tabular-nums"
              />
              <IconButton icon="dice" label="New random seed" onClick={() => change({ seed: randomSeed() })} />
            </div>
            <p className="mt-1 text-sm text-muted">The same seed and settings always cut the same pieces.</p>
          </div>

          <div className="sticky bottom-0 -mx-5 border-t border-line bg-panel p-5">
            <Button look="primary" type="submit" disabled={!source || busy} className="w-full">
              <Icon name="play" />
              Start puzzle
            </Button>
          </div>
        </form>
      </div>
      {trialsOpen && (
        <SetupTrialsPanel
          spread={settings.shapeValues[SPREAD] ?? 0}
          onSpread={(value) => {
            setPreferences({ spread: value })
            change({ shapeValues: { ...settings.shapeValues, ...hiddenValues(shape, value) } })
          }}
          onClose={() => onTrials(false)}
        />
      )}
    </div>
  )
}

/** Shows where the values are on average, since each can also be tuned alone. */
function VarianceSlider({ variance, values, onChange }: {
  variance: ShapeVariance
  values: ShapeValues
  onChange(values: ShapeValues): void
}) {
  const { label, low, high, none, full } = variance
  const keys = Object.keys(full)
  const shares = keys.map((k) => Math.min(1, Math.max(0, ((values[k] ?? none[k]) - none[k]) / (full[k] - none[k]))))
  return (
    <div>
      <label htmlFor="shape-variance" className="text-sm font-medium">{label}</label>
      <input
        id="shape-variance"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={shares.reduce((sum, s) => sum + s, 0) / keys.length}
        onChange={(e) => {
          const share = Number(e.target.value)
          onChange(Object.fromEntries(keys.map((k) => [k, Number((none[k] + (full[k] - none[k]) * share).toFixed(4))])))
        }}
      />
      <div className="flex justify-between text-xs text-muted" aria-hidden>
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  )
}

/** Keeps half-typed numbers local, then clamps when the field is left. */
function PieceCountInput({ min, max, value, onChange }: { min: number; max: number; value: number; onChange(value: number): void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="number"
      aria-label="Number of pieces"
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value)
        const n = Math.round(Number(e.target.value))
        if (n >= min && n <= max) onChange(n)
      }}
      onBlur={() => {
        if (draft) onChange(Math.min(max, Math.max(min, Math.round(Number(draft)) || min)))
        setDraft(null)
      }}
      className="min-h-9 w-20 rounded-lg border border-field bg-raised px-2 text-right tabular-nums"
    />
  )
}
