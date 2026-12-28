import { useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { useApp } from '../app/context'
import type { Cut, PuzzleStyle } from '../core/contracts'
import { toSvgPath } from '../core/curve'
import { MAX_SEED, randomSeed } from '../core/rng'
import type { ImportedImage, PuzzleRecord, PuzzleSettings } from '../services/contracts'
import { resolveStyle, styles } from '../styles/registry'
import { Button, Icon, IconButton } from './kit'

const MIN_PIECES = 4
const MAX_PIECES = 500

const freshSettings = (): PuzzleSettings => {
  const style = styles[0]
  const shape = style.shapes[0]
  return { styleId: style.id, shapeId: shape.id, shapeValues: shape.defaults, targetPieces: 100, seed: randomSeed() }
}

function Preview({ style, cut, image, mode, className }: {
  style: PuzzleStyle
  cut: Cut
  image: ImageBitmap | null
  mode: 'whole' | 'detail'
  className: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const aspect = mode === 'whole' ? cut.width / cut.height : 1
  const longest = mode === 'whole' ? 1400 : 440
  useEffect(() => {
    const canvas = ref.current!
    canvas.width = Math.max(1, Math.round(aspect >= 1 ? longest : longest * aspect))
    canvas.height = Math.max(1, Math.round(aspect >= 1 ? longest / aspect : longest))
    style.drawPreview({ canvas, image, cut, mode })
  }, [style, cut, image, mode, aspect, longest])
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

export function SetupScreen({ from, onCreated }: { from: PuzzleRecord | null; onCreated(id: string): void }) {
  const { services, library } = useApp()
  const [imported, setImported] = useState<ImportedImage | null>(null)
  const [existing, setExisting] = useState<ImageBitmap | null>(null)
  const [settings, setSettings] = useState<PuzzleSettings>(() => from?.settings ?? freshSettings())
  const [title, setTitle] = useState(from?.title ?? '')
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

  const change = (patch: Partial<PuzzleSettings>) => setSettings((s) => ({ ...s, ...patch }))

  async function choose(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const next = await services.importer.import(file)
      setImported(next)
      if (!title) setTitle(next.suggestedTitle)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'This image couldn’t be opened.')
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
      const puzzle = await library.create(title, source, settings)
      onCreated(puzzle.id)
    } catch (e) {
      console.error(e)
      setError('The puzzle couldn’t be saved. Storage may be full; deleting old puzzles can help.')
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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden" {...dropProps}>
      <section className="flex min-h-80 flex-1 items-center justify-center bg-table p-4 md:p-8 lg:min-h-0">
        {image ? (
          <Preview style={style} cut={cut} image={image} mode="whole" className="max-h-[55dvh] max-w-full lg:max-h-full" />
        ) : (
          <div className="relative grid size-80 max-w-full place-items-center rounded-2xl has-focus-visible:outline-2 has-focus-visible:outline-accent md:size-[26rem]">
            <PieceDropzone cut={cut} over={over} />
            <div className="relative text-center">
              <p className="text-lg font-semibold">{busy ? 'Opening…' : 'Choose an image'}</p>
              <p className="text-sm text-muted">or drop one here</p>
            </div>
            {fileInput}
          </div>
        )}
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
              const active = shape.params.every(({ key }) => p.values[key] === settings.shapeValues[key])
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => change({ shapeValues: p.values })}
                  className="min-h-9 rounded-full border border-field px-3 text-sm hover:bg-hover aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent"
                >
                  {p.name}
                </button>
              )
            })}
          </div>
          {image && (
            <Preview style={style} cut={cut} image={image} mode="detail" className="size-52 self-center" />
          )}
          {shape.params.map((p) => (
            <div key={p.key}>
              <label htmlFor={`shape-${p.key}`} className="text-sm font-medium">{p.label}</label>
              <input
                id={`shape-${p.key}`}
                type="range"
                min={p.min}
                max={p.max}
                step={p.step}
                value={settings.shapeValues[p.key]}
                onChange={(e) => change({ shapeValues: { ...settings.shapeValues, [p.key]: Number(e.target.value) } })}
              />
              <div className="flex justify-between text-xs text-muted" aria-hidden>
                <span>{p.low}</span>
                <span>{p.high}</span>
              </div>
            </div>
          ))}
        </fieldset>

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
