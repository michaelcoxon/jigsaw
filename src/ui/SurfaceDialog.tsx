import { useApp } from '../app/context'
import { Dialog, Segmented } from './kit'
import { surfaceColors, surfaceStyle } from './surface'

export function SurfaceDialog({ onClose }: { onClose(): void }) {
  const { preferences, setPreferences } = useApp()
  const { surfaceColor, surfaceTexture } = preferences
  const swatch = 'size-11 rounded-full border border-field aria-pressed:outline-3 aria-pressed:outline-offset-2 aria-pressed:outline-accent'
  return (
    <Dialog title="Playing surface" onClose={onClose}>
      <div className="mb-5 h-24 rounded-xl" style={surfaceStyle(preferences)} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <button type="button" aria-label="Match theme" title="Match theme" aria-pressed={surfaceColor === null} className={`${swatch} bg-table`} onClick={() => setPreferences({ surfaceColor: null })} />
        {surfaceColors.map((c) => (
          <button key={c.value} type="button" aria-label={c.name} title={c.name} aria-pressed={surfaceColor === c.value} className={swatch} style={{ backgroundColor: c.value }} onClick={() => setPreferences({ surfaceColor: c.value })} />
        ))}
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="color" value={surfaceColor ?? '#dde3e3'} onChange={(e) => setPreferences({ surfaceColor: e.target.value })} className="h-9 w-12 rounded bg-transparent" />
          Custom colour
        </label>
      </div>
      <Segmented
        label="Texture"
        value={surfaceTexture}
        options={[
          { value: 'plain', label: 'Plain' },
          { value: 'felt', label: 'Felt' },
          { value: 'wood', label: 'Wood' },
        ]}
        onChange={(value) => setPreferences({ surfaceTexture: value })}
      />
    </Dialog>
  )
}
