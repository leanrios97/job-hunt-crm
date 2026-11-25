import { useEffect, useRef, type KeyboardEvent } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Page scroll lock shared by every open dialog. A counter, not a per-dialog save/restore:
 * dialogs that close together (a confirmation inside a drawer) unmount in no fixed order,
 * and only the last one out may give the page its scroll back.
 */
let openDialogs = 0
let savedOverflow = ''

function lockScroll() {
  if (openDialogs++ === 0) {
    savedOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
}

function unlockScroll() {
  if (openDialogs > 0 && --openDialogs === 0) document.body.style.overflow = savedOverflow
}

export interface DialogFocusOptions {
  /**
   * Where the focus goes on close when the element that opened the dialog is gone (e.g. the
   * row of an entry the dialog deleted). Without it the focus is left where it is.
   */
  returnFocus?: () => HTMLElement | null | undefined
}

/**
 * Focus handling shared by modal surfaces (Modal, Drawer). On mount the focus moves to the
 * first `[data-autofocus]` (or focusable) element and page scroll is locked; on unmount the
 * focus returns to the element that had it, if it is still on the page, else to
 * `returnFocus`. `onKeyDown` closes on Escape and keeps Tab inside the panel.
 */
export function useDialogFocus(onClose: () => void, options: DialogFocusOptions = {}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const returnFocusRef = useRef(options.returnFocus)

  useEffect(() => {
    returnFocusRef.current = options.returnFocus
  })

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    const initial = panel?.querySelector<HTMLElement>('[data-autofocus]') ?? panel?.querySelector<HTMLElement>(FOCUSABLE)
    ;(initial ?? panel)?.focus()
    lockScroll()
    return () => {
      unlockScroll()
      const target = previous?.isConnected ? previous : returnFocusRef.current?.()
      if (target?.isConnected) target.focus()
    }
  }, [])

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !panelRef.current) return
    const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    if (!focusable.length) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return { panelRef, onKeyDown }
}
