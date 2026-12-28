import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react'

const icons = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  pause: 'M9 6v12M15 6v12',
  play: 'M8 5.5v13l10-6.5z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  sound: 'M5 10v4h3l4 4V6L8 10zM16 9.5a4 4 0 010 5M18.5 7a8 8 0 010 10',
  muted: 'M5 10v4h3l4 4V6L8 10zM16 10l5 5M21 10l-5 5',
  surface: 'M12 4a8 8 0 1 0 0 16c1.5 0 2-1 1.5-2-.6-1.4.3-2.5 1.7-2.5H17a3 3 0 0 0 3-3C20 7.5 16.5 4 12 4zM8 11h.01M11 8h.01M15.5 9h.01',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  flask: 'M9 4h6M10 4v6l-5 8.5c-.5 1 0 1.5 1 1.5h12c1 0 1.500-.5 1-1.500L14 10V4M7.500 15h9',
  retry: 'M5 12a7 7 0 107-7H7M10 2L7 5l3 3',
  history: 'M5 20V11M12 20V5M19 20v-6',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  down: 'M7 10l5 5 5-5',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  rename: 'M5 19l1-4L16 5l3 3L9 18zM14 7l3 3',
  export: 'M12 14V4M8 7.5l4-4 4 4M5 13v6h14v-6',
  delete: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5',
  import: 'M12 4v10M8 10.500l4 4 4-4M5 19h14',
  dice: 'M5 5h14v14H5zM9 9h.01M15 15h.01M12 12h.01',
} as const

export type IconName = keyof typeof icons

export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={icons[name]} />
  </svg>
)

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }

export const IconButton = ({ icon, label, className = '', ...rest }: ButtonProps & { icon: IconName; label: string }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    className={`grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink aria-pressed:bg-hover aria-pressed:text-accent ${className}`}
    {...rest}
  >
    <Icon name={icon} />
  </button>
)

const looks = {
  primary: 'bg-accent text-on-accent hover:brightness-110',
  plain: 'bg-hover text-ink hover:brightness-95',
  /** Stands out from the page without the accent colour. Give it an edge and a shadow. */
  raised: 'bg-raised text-ink hover:bg-hover',
  danger: 'text-danger hover:bg-hover',
}

export const Button = ({ look = 'plain', className = '', ...rest }: ButtonProps & { look?: keyof typeof looks }) => (
  <button
    type="button"
    className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 font-medium disabled:opacity-50 ${looks[look]} ${className}`}
    {...rest}
  />
)

export interface MenuItem {
  icon: IconName
  label: string
  danger?: boolean
  onSelect(): void
}

interface MenuProps {
  label: string
  items: readonly MenuItem[]
  className?: string
  /** Shown before the button that opens the menu. The menu then becomes as wide as both together. */
  before?: ReactNode
  opener(props: ButtonProps): ReactNode
}

/** A button with a menu. The menu lies above everything, so a scrolling list can't cut it off. */
function Menu({ label, items, className = '', before, opener }: MenuProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const wide = before !== undefined

  useLayoutEffect(() => {
    if (!open) return
    const at = root.current!.getBoundingClientRect()
    const list = menu.current!
    list.showPopover()
    if (wide) list.style.width = `${at.width}px`
    list.style.left = `${Math.max(8, at.right - list.offsetWidth)}px`
    const below = at.bottom + 4
    list.style.top = `${below + list.offsetHeight > innerHeight ? Math.max(8, at.top - 4 - list.offsetHeight) : below}px`
    list.querySelector('button')!.focus({ preventScroll: true })
    const close = () => setOpen(false)
    const onDown = (e: PointerEvent) => !root.current!.contains(e.target as Node) && close()
    addEventListener('pointerdown', onDown)
    // It doesn't move along with its button.
    addEventListener('scroll', close, true)
    addEventListener('resize', close)
    return () => {
      removeEventListener('pointerdown', onDown)
      removeEventListener('scroll', close, true)
      removeEventListener('resize', close)
    }
  }, [open, wide])

  return (
    <div
      ref={root}
      className={`flex ${className}`}
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
      onKeyDown={(e) => {
        if (!open) return
        if (e.key === 'Escape') {
          // Closes only the menu, not whatever it sits in.
          e.stopPropagation()
          setOpen(false)
          button.current!.focus()
        }
        const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
        if (step) {
          e.preventDefault()
          const all = [...menu.current!.querySelectorAll('button')]
          const at = all.indexOf(document.activeElement as HTMLButtonElement)
          all[(at + step + all.length) % all.length].focus()
        }
      }}
    >
      {before}
      {opener({ ref: button, 'aria-haspopup': 'menu', 'aria-expanded': open, onClick: () => setOpen(!open) })}
      {open && (
        <div ref={menu} popover="manual" role="menu" aria-label={label} className="fixed inset-auto m-0 min-w-44 rounded-lg border border-line bg-raised p-1 text-ink shadow-lg">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}
              className={`flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-left font-medium hover:bg-hover ${item.danger ? 'text-danger' : ''}`}
            >
              <Icon name={item.icon} />
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** A main action, with related ones in a menu behind the arrow. */
export const SplitButton = ({ menuLabel, items, className = '', ...main }: ButtonProps & { menuLabel: string; items: readonly MenuItem[] }) => (
  <Menu
    label={menuLabel}
    items={items}
    className={`rounded-lg shadow-md ring-1 ring-line dark:shadow-black/50 ${className}`}
    before={<Button {...main} look="raised" className="flex-1 !justify-start rounded-r-none" />}
    opener={(props) => (
      <Button {...props} look="raised" aria-label={menuLabel} title={menuLabel} className="rounded-l-none border-l border-line !px-2.5">
        <Icon name="down" />
      </Button>
    )}
  />
)

/** The actions for one thing in a list. */
export const ActionMenu = ({ label, items }: { label: string; items: readonly MenuItem[] }) => (
  <Menu label={label} items={items} opener={(props) => <IconButton {...props} icon="more" label={label} />} />
)

/** A set of options where one is chosen. */
export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange(value: T): void
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg bg-hover p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className="min-h-9 flex-1 rounded-md px-3 text-sm text-muted aria-pressed:bg-raised aria-pressed:font-medium aria-pressed:text-ink"
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Native modal: the browser handles focus trapping and Escape. */
export function Dialog({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto max-h-[85dvh] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl bg-raised text-ink"
    >
      <div className="p-5">
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="text-xl font-semibold">{title}</h2>
          <IconButton icon="close" label="Close" onClick={onClose} className="-mr-2" />
        </div>
        {children}
      </div>
    </dialog>
  )
}
