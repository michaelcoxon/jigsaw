import type { Background } from '../services/contracts'
import { Segmented } from './kit'
import { backgroundColors } from './background'

const swatch = 'size-10 rounded-full border border-field aria-pressed:outline-3 aria-pressed:outline-offset-2 aria-pressed:outline-accent'

export function BackgroundPicker({ value, onChange }: { value: Background; onChange(value: Background): void }) {
  const pick = (color: string | null) => onChange({ ...value, color })
  return (
    <div role="group" aria-label="Background" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" aria-label="Match theme" title="Match theme" aria-pressed={value.color === null} className={`${swatch} bg-table`} onClick={() => pick(null)} />
        {backgroundColors.map((c) => (
          <button key={c.value} type="button" aria-label={c.name} title={c.name} aria-pressed={value.color === c.value} className={swatch} style={{ backgroundColor: c.value }} onClick={() => pick(c.value)} />
        ))}
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="color" value={value.color ?? '#dde3e3'} onChange={(e) => pick(e.target.value)} className="h-9 w-12 rounded bg-transparent" />
          Custom colour
        </label>
      </div>
      <Segmented
        label="Texture"
        value={value.texture}
        options={[
          { value: 'plain', label: 'Plain' },
          { value: 'felt', label: 'Felt' },
          { value: 'wood', label: 'Wood' },
        ]}
        onChange={(texture) => onChange({ ...value, texture })}
      />
    </div>
  )
}
