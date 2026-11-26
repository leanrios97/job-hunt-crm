import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export interface OverflowMenuItem {
  label: string
  onSelect: () => void
  disabled?: boolean
  /** Red text, and placed after a separator. */
  destructive?: boolean
}

/**
 * A "⋯" button that opens a menu of row actions (APG menu button). Arrow keys move between
 * enabled items, Escape or an outside click closes it; choosing an item closes it and gives
 * the focus back to the button before the action runs (so a dialog it opens can restore it).
 */
export function OverflowMenu({
  label,
  items,
  trigger,
}: {
  label: string
  items: OverflowMenuItem[]
  /** Visible content of the button (e.g. "Move to…"); the "⋯" icon by default. `label` stays its name. */
  trigger?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const enabled = items.map((item, i) => (item.disabled ? -1 : i)).filter((i) => i >= 0)

  useEffect(() => {
    if (!open) return
    itemRefs.current.find((el) => el && !el.disabled)?.focus()
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [open])

  const close = () => {
    setOpen(false)
    triggerRef.current?.focus()
  }

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const current = itemRefs.current.findIndex((el) => el === document.activeElement)
    const pos = enabled.indexOf(current)
    const focusAt = (p: number) => itemRefs.current[enabled[(p + enabled.length) % enabled.length]]?.focus()
    if (e.key === 'ArrowDown') focusAt(pos + 1)
    else if (e.key === 'ArrowUp') focusAt(pos - 1)
    else if (e.key === 'Home') focusAt(0)
    else if (e.key === 'End') focusAt(enabled.length - 1)
    else if (e.key === 'Escape') {
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab') setOpen(false)
    else return
    if (e.key !== 'Tab') e.preventDefault()
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={
          trigger
            ? 'inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-line px-2 text-[12.5px] font-semibold text-ink-2 hover:bg-surface-2 hover:text-ink aria-expanded:bg-surface-2'
            : 'icon-btn size-8 text-ink-2 aria-expanded:bg-surface-2'
        }
      >
        {trigger ?? (
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="currentColor">
            <circle cx="5" cy="12" r="1.75" />
            <circle cx="12" cy="12" r="1.75" />
            <circle cx="19" cy="12" r="1.75" />
          </svg>
        )}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 z-20 mt-1 min-w-52 rounded-xl border border-line-strong bg-surface p-1.5 shadow-pop"
        >
          {items.map((item, i) => (
            <button
              key={item.label}
              ref={(el) => {
                itemRefs.current[i] = el
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              onClick={() => {
                close()
                item.onSelect()
              }}
              className={`flex min-h-8 w-full items-center rounded-[7px] px-2.5 text-left text-sm hover:bg-surface-2 focus:bg-surface-2 focus:outline-none disabled:cursor-not-allowed disabled:text-ink-3 disabled:hover:bg-transparent ${
                item.destructive ? 'mt-1 text-danger' : 'text-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
