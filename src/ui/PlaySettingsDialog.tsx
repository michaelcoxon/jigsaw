import { useApp } from '../app/context'
import { Dialog, Segmented } from './kit'

export function PlaySettingsDialog({ onClose }: { onClose(): void }) {
  const { preferences: { holes }, setPreferences } = useApp()
  return (
    <Dialog title="Play settings" onClose={onClose}>
      <h3 className="mb-2 font-medium">Dragging from a hole</h3>
      <Segmented
        label="Dragging from a hole"
        value={holes}
        options={[
          { value: 'top', label: 'Top piece' },
          { value: 'visible', label: 'Piece you can see' },
        ]}
        onChange={(value) => setPreferences({ holes: value })}
      />
      <p className="mt-2 text-sm text-muted">
        {holes === 'top'
          ? 'A hole is part of its piece, even when another piece shows through it.'
          : 'If another piece shows through a hole, you pick that one up instead.'}
      </p>
    </Dialog>
  )
}
