import { useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { useApp } from '../app/context'
import { notSaved } from '../app/library'
import { isPuzzleFile, PuzzleFileError } from '../app/puzzleFile'
import type { Cut, EdgeShape, PlayOptions, PuzzleStyle, ShapeParam, ShapeValues, ShapeVariance } from '../core/contracts'
import { toSvgPath } from '../core/curve'
import { plainBackground } from '../core/background'
import { MAX_PIECES, MIN_PIECES } from '../core/limits'
import { MAX_SEED, randomSeed } from '../core/rng'
import { SPREAD } from '../core/spread'
import type { ImportedImage, PuzzleRecord, PuzzleSettings } from '../services/contracts'
import { resolveStyle, styles } from '../styles/registry'
import { backgroundStyle } from './background'
import { BackgroundPicker } from './BackgroundPicker'
import { Button, Icon, IconButton } from './kit'
import { SetupTrialsPanel } from './TrialsPanel'

/** The values without a slider on the form, as new puzzles get them. */
const hiddenValues = (shape: EdgeShape, spread: number): ShapeValues =>
  Object.fromEntries(shape.params.filter((p) => p.hidden).map((p) => [p.key, p.key === SPREAD ? spread : shape.defaults[p.key]]))

const freshSettings = (spread: number): PuzzleSettings => {
  const style = styles[0]
  const shape = style.shapes[0]
  return { styleId: style.id, shapeId: shape.id, shapeValues: { ...shape.defaults, ...hiddenValues(shape, spread) }, targetPieces: 100, seed: randomSeed() }
}

function Preview({ style, cut, image, mode, bevel, className }: {
  style: PuzzleStyle
  cut: Cut
  image: ImageBitmap | null
  mode: 'whole' | 'detail'
  bevel: PlayOptions['bevel']
  className: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const aspect = mode === 'whole' ? cut.width / cut.height : 1
  const longest = mode === 'whole' ? 1400 : 440
  useEffect(() => {
    const canvas = ref.current!
    canvas.width = Math.max(1, Math.round(aspect >= 1 ? longest : longest * aspect))
    canvas.height = Math.max(1, Math.round(aspect >= 1 ? longest / aspect : longest))
    style.drawPreview({ canvas, image, cut, mode, bevel })
  }, [style, cut, image, mode, bevel, aspect, longest])
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={mode === 'whole' ? 'Your picture with the cut lines' : 'Close-up of the piece shapes'}
      data-testid={`preview-${mode}`}
      className={className}
    />
  )
}

/** The drop target is a real piece from the generator, so it follows the shape sliders. */
function PieceDropzone({ cut, over }: { cut: Cut; over: boolean }) {
  const piece = cut.pieces[4]
  const { x, y, width, height } = piece.bounds
  return (
    <svg viewBox={`${x - 4} ${y - 4} ${width + 8} ${height + 8}`} className="absolute inset-0 size-full" aria-hidden>
      <path
        d={toSvgPath(piece.outline)}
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
  const [imported, setImported] = useState<ImportedImage | null>(null)
  const [existing, setExisting] = useState<ImageBitmap | null>(null)
  const [settings, setSettings] = useState<PuzzleSettings>(() => (from ? copiedSettings(from, spread) : freshSettings(preferences.spread)))
  const [background, setBackground] = useState(from?.background ?? plainBackground)
  const [title, setTitle] = useState(() => (from ? library.titleAfter(from.title) : ''))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)

  useEffect(() => {
    if (!from) return
    let stale = false
    services.images
      .load(from.imageId)
      .then((blob) => (blob ? createImageBitmap(blob) : Promise.reject(new Error('missing'))))
      .then((bitmap) => !stale && setExisting(bitmap))
      .catch(() => !stale && setError('The picture for this puzzle couldn’t be loaded. Choose another image.'))
    return () => {
      stale = true
    }
  }, [from, services])

  const image = imported?.bitmap ?? existing
  const { style, shape } = resolveStyle(settings.styleId, settings.shapeId)
  const calm = useDeferredValue(settings)
  const cut = useMemo(
    () =>
      style.layout.cut({
        imageWidth: image?.width ?? 1,
        imageHeight: image?.height ?? 1,
        targetPieces: image ? calm.targetPieces : 9,
        seed: calm.seed,
        shape,
        values: calm.shapeValues,
      }),
    [style, shape, image, calm],
  )
  const plan = image
    ? style.layout.plan({ imageWidth: image.width, imageHeight: image.height, targetPieces: settings.targetPieces })
    : null

  // An untouched copy of an old puzzle keeps its pieces. Moving a slider changes them anyway, so it gets today's behaviour.
  const current = hiddenValues(shape, settings.shapeValues[SPREAD] ?? preferences.spread)

  const change = (patch: Partial<PuzzleSettings>) => setSettings((s) => ({ ...s, ...patch }))

  async function choose(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      if (isPuzzleFile(file.name)) return onCreated((await library.import(file)).id)
      const next = await services.importer.import(file)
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
    if (!image) return
    setBusy(true)
    setError(null)
    try {
      const source = imported ? ({ kind: 'imported', image: imported } as const) : ({ kind: 'existing', from: from! } as const)
      const puzzle = await library.create(title, source, settings, background)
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
      accept="image/*"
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
        <section className="relative flex min-h-80 flex-[1_0_auto] items-center justify-center bg-table p-4 md:p-8 lg:min-h-0 lg:flex-1" style={image ? backgroundStyle(background) : undefined}>
          {image ? (
            <Preview style={style} cut={cut} image={image} mode="whole" bevel={bevel} className="max-h-[55dvh] max-w-full lg:max-h-full" />
          ) : (
            <div className="relative flex max-w-full flex-col items-center gap-4 rounded-2xl p-2 has-focus-visible:outline-2 has-focus-visible:outline-accent">
              <div className="relative size-60 max-w-full md:size-[24rem]">
                <PieceDropzone cut={cut} over={over} />
              </div>
              {/* Under the piece, not in it: a deep hole can reach the middle. */}
              <div className="text-center">
                <p className="text-lg font-semibold">{busy ? 'Opening…' : 'Choose an image'}</p>
                <p className="text-sm text-muted">or drop one here, or a .jigsaw file</p>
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

          {image && (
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
              <PieceCountInput value={settings.targetPieces} onChange={(targetPieces) => change({ targetPieces })} />
            </div>
            <input
              id="pieces"
              type="range"
              min={MIN_PIECES}
              max={MAX_PIECES}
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
            {image && (
              <Preview style={style} cut={cut} image={image} mode="detail" bevel={bevel} className="size-52 self-center" />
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
            <Button look="primary" type="submit" disabled={!image || busy} className="w-full">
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
function PieceCountInput({ value, onChange }: { value: number; onChange(value: number): void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="number"
      aria-label="Number of pieces"
      min={MIN_PIECES}
      max={MAX_PIECES}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value)
        const n = Math.round(Number(e.target.value))
        if (n >= MIN_PIECES && n <= MAX_PIECES) onChange(n)
      }}
      onBlur={() => {
        if (draft) onChange(Math.min(MAX_PIECES, Math.max(MIN_PIECES, Math.round(Number(draft)) || MIN_PIECES)))
        setDraft(null)
      }}
      className="min-h-9 w-20 rounded-lg border border-field bg-raised px-2 text-right tabular-nums"
    />
  )
}
