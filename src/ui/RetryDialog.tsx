import { Dialog } from './kit'

interface Props {
  unfinished: boolean
  onClose(): void
  onSamePieces(): void
  onNewPieces(): void
  onNewSettings(): void
}

export function RetryDialog({ unfinished, onClose, onSamePieces, onNewPieces, onNewSettings }: Props) {
  const options = [
    { title: 'Same pieces', text: 'Exactly the same pieces and starting layout. Added to this puzzle’s tries.', act: onSamePieces },
    { title: 'New pieces', text: 'Same image and settings, with every piece cut differently. Makes a separate puzzle.', act: onNewPieces },
    { title: 'New settings', text: 'Same image, starting from these settings. Makes a separate puzzle.', act: onNewSettings },
  ]
  return (
    <Dialog title="Retry puzzle" onClose={onClose}>
      {unfinished && (
        <p className="mb-3 text-sm text-muted">
          With the same pieces, your current try stays in the history as unfinished and can’t be resumed. The other
          options leave it as it is, so you can come back to it.
        </p>
      )}
      <div className="flex flex-col gap-2">
        {options.map((o) => (
          <button key={o.title} type="button" onClick={o.act} className="rounded-xl border border-line p-4 text-left hover:border-accent hover:bg-hover">
            <span className="block font-medium">{o.title}</span>
            <span className="block text-sm text-muted">{o.text}</span>
          </button>
        ))}
      </div>
    </Dialog>
  )
}
