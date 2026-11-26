import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react'

/** Gap between the trigger and the popup, and the popup and the viewport edge. */
const GAP = 4
const EDGE = 8
const MAX_HEIGHT = 320
/** Below this much room under the trigger the list is cramped and opens upwards if there is more room there. */
const CRAMPED_HEIGHT = 200
/** The least height a list opening downwards gets, even when the viewport leaves less room. */
const MIN_HEIGHT = 120

export interface Placement {
  top?: number
  bottom?: number
  left: number
  minWidth: number
  maxHeight: number
}

/** Where a list popup goes under (or, without room, above) its trigger, inside the viewport. */
export function place(trigger: HTMLElement): Placement {
  const rect = trigger.getBoundingClientRect()
  const viewportH = window.innerHeight
  const viewportW = window.innerWidth
  const below = viewportH - rect.bottom - GAP - EDGE
  const above = rect.top - GAP - EDGE
  // Open downwards unless the list would be cramped there and there is more room above.
  const up = below < CRAMPED_HEIGHT && above > below
  const minWidth = Math.min(rect.width, viewportW - EDGE * 2)
  const left = Math.max(EDGE, Math.min(rect.left, viewportW - EDGE - minWidth))
  return up
    ? { bottom: viewportH - rect.top + GAP, left, minWidth, maxHeight: Math.min(MAX_HEIGHT, above) }
    : { top: rect.bottom + GAP, left, minWidth, maxHeight: Math.min(MAX_HEIGHT, Math.max(below, MIN_HEIGHT)) }
}

const samePlacement = (a: Placement, b: Placement) =>
  a.top === b.top && a.bottom === b.bottom && a.left === b.left && a.minWidth === b.minWidth && a.maxHeight === b.maxHeight

/**
 * Keeps a portaled list popup placed against its trigger while it is open: now, and whenever the
 * page scrolls or resizes under it. Scrolling inside the list itself is the user browsing the
 * options: it neither moves the popup nor re-renders.
 */
export function usePopupPlacement(open: boolean, triggerRef: RefObject<HTMLElement | null>, listRef: RefObject<HTMLElement | null>) {
  const [placement, setPlacement] = useState<Placement | null>(null)
  if (!open && placement) setPlacement(null)

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const update = (event?: Event) => {
      if (event?.target instanceof Node && listRef.current?.contains(event.target)) return
      if (!triggerRef.current) return
      const next = place(triggerRef.current)
      setPlacement((prev) => (prev && samePlacement(prev, next) ? prev : next))
    }
    update()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [open, triggerRef, listRef])

  return placement
}

/** The inline style and data attribute a `.select-popup` takes from its placement. */
export function popupProps(placement: Placement | null): { style: CSSProperties | undefined; 'data-placement': 'top' | 'bottom' } {
  return {
    style: placement
      ? { top: placement.top, bottom: placement.bottom, left: placement.left, minWidth: placement.minWidth, maxHeight: placement.maxHeight }
      : undefined,
    'data-placement': placement?.bottom !== undefined ? 'top' : 'bottom',
  }
}

/** Case- and accent-insensitive form of a label, for matching what the user types. */
export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
