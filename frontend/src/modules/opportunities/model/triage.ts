/**
 * Keyboard triage of the inbox: J/K move through the list, P applies, G saves, D dismisses and
 * A analyzes the selected opportunity. The actions are the card's own (model/actions.ts).
 */
export type TriageMove = 'next' | 'prev'
export type TriageAction = 'apply' | 'save' | 'dismiss' | 'analyze'
export type TriageCommand = TriageMove | TriageAction

const KEYS: Record<string, TriageCommand> = {
  j: 'next',
  k: 'prev',
  p: 'apply',
  g: 'save',
  d: 'dismiss',
  a: 'analyze',
}

interface KeyLike {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  /** Auto-repeat of a held key. */
  repeat?: boolean
  target: unknown
}

// Widgets that own their keys (typing, picking, menus) and modal surfaces.
const KEY_OWNERS = '[role="dialog"], [role="alertdialog"], [role="combobox"], [role="listbox"], [role="menu"], [role="menuitem"], [role="textbox"]'

function isTyping(target: unknown): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || target.getAttribute('contenteditable') === 'true') return true
  return target.matches('input, textarea, select')
}

/** The command a key press means, or null when it is not a triage key or the user is busy elsewhere. */
export function triageCommand(event: KeyLike): TriageCommand | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  // Holding P or G must not fire the same mutation again and again.
  if (event.repeat) return null
  if (isTyping(event.target)) return null
  // A dialog, menu or picker owns the keyboard while focus is in it.
  if (event.target instanceof Element && event.target.closest(KEY_OWNERS)) return null
  // An open menu (e.g. a row's "⋯" menu) also takes over, wherever the focus is.
  if (document.querySelector('[role="menu"]')) return null
  return KEYS[event.key.toLowerCase()] ?? null
}

/** The next selected index; the ends do not wrap, so holding J stops at the last one. */
export function moveSelection(index: number, move: TriageMove, count: number): number {
  if (count <= 0) return 0
  const next = move === 'next' ? index + 1 : index - 1
  return Math.min(Math.max(next, 0), count - 1)
}
