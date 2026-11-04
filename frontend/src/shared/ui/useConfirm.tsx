import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog'

export interface ConfirmOptions extends Pick<ConfirmDialogProps, 'title' | 'message' | 'confirmLabel' | 'cancelLabel' | 'destructive'> {
  /**
   * The confirmed action. While its promise runs the dialog shows a pending state; it closes
   * when it resolves and stays open when it rejects, so the user can retry or cancel.
   * The dialog shows no error itself: a rejection must be surfaced by the mutation's error
   * toast (its meta) or by `onConfirm` (e.g. catching and showing it next to the item).
   */
  onConfirm?: () => unknown
}

/**
 * Promise-based replacement for `window.confirm`. Render `confirmDialog` once in the
 * component; `await confirm(options)` resolves true when confirmed (after `onConfirm`
 * succeeded), false when cancelled, replaced by another `confirm`, or when the component
 * unmounts with the dialog open. It never rejects.
 */
export function useConfirm(): { confirm: (options: ConfirmOptions) => Promise<boolean>; confirmDialog: ReactNode } {
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const [pending, setPending] = useState(false)
  const resolveRef = useRef<((ok: boolean) => void) | null>(null)

  // Unmounting with the dialog open (e.g. navigating away) counts as cancelled, so awaiting
  // callers never hang.
  useEffect(
    () => () => {
      resolveRef.current?.(false)
      resolveRef.current = null
    },
    [],
  )

  const settle = useCallback((ok: boolean) => {
    resolveRef.current?.(ok)
    resolveRef.current = null
    setOptions(null)
    setPending(false)
  }, [])

  const confirm = useCallback((next: ConfirmOptions) => {
    // A second request replaces the first, which counts as cancelled.
    resolveRef.current?.(false)
    setOptions(next)
    setPending(false)
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve
    })
  }, [])

  async function accept() {
    if (!options?.onConfirm) return settle(true)
    setPending(true)
    try {
      await options.onConfirm()
      settle(true)
    } catch {
      setPending(false)
    }
  }

  const confirmDialog = options ? (
    <ConfirmDialog {...options} pending={pending} onConfirm={() => void accept()} onCancel={() => settle(false)} />
  ) : null

  return { confirm, confirmDialog }
}
