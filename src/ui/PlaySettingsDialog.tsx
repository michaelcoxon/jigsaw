import { useApp } from '../app/context'
import type { PuzzleRecord } from '../services/contracts'
import { backgroundStyle } from './background'
import { BackgroundPicker } from './BackgroundPicker'
import { Dialog, Segmented } from './kit'

export function PlaySettingsDialog({ puzzle, onClose }: { puzzle: PuzzleRecord; onClose(): void }) {
  const { library, preferences: { holes }, setPreferences } = useApp()
  return (
    <Dialog title="Play settings" onClose={onClose}>
      <h3 className="font-medium">Background</h3>
      <p className="mb-3 text-sm text-muted">Saved with this puzzle, and included when you export it.</p>
      <div className="mb-5 h-24 rounded-xl" style={backgroundStyle(puzzle.background)} />
      <BackgroundPicker value={puzzle.background} onChange={(b) => void library.setBackground(puzzle.id, b)} />
      <h3 className="mt-6 mb-2 font-medium">Dragging from a hole</h3>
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
