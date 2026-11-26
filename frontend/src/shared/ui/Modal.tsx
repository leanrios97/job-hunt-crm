import { useId, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useDialogFocus } from './useDialogFocus'

interface ModalProps {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  /** `alertdialog` for confirmations that interrupt the user. */
  role?: 'dialog' | 'alertdialog'
  /** Id of the element that describes the dialog (e.g. a confirmation message). */
  describedBy?: string
  busy?: boolean
}

/**
 * Accessible modal dialog. Mount it to open, unmount it to close.
 * Focus moves to the first `[data-autofocus]` (or focusable) element, is trapped inside
 * while open, and returns to the previously focused element on close. Escape and a click
 * on the backdrop call `onClose`.
 */
export function Modal({ title, onClose, children, role = 'dialog', describedBy, busy }: ModalProps) {
  const titleId = useId()
  const { panelRef, onKeyDown } = useDialogFocus(onClose)

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/45 p-4 sm:pt-16"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panelRef}
        role={role}
        aria-describedby={describedBy}
        aria-busy={busy || undefined}
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="w-full max-w-lg rounded-panel border border-line-strong bg-surface shadow-pop focus:outline-none"
      >
        <h2 id={titleId} className="card-title">
          {title}
        </h2>
        <div className="p-5">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
