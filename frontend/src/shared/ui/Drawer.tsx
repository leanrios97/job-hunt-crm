import { useId, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useDialogFocus, type DialogFocusOptions } from './useDialogFocus'

interface DrawerProps {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  /** Sticky action row at the bottom (save, cancel, delete). */
  footer?: ReactNode
  /** `wide` fits a document preview. */
  size?: 'default' | 'wide'
  /** Shown under the title, e.g. which record is being edited. */
  description?: ReactNode
  /** Focus target on close when the opener is gone (see useDialogFocus). */
  returnFocus?: DialogFocusOptions['returnFocus']
}

/**
 * Side panel for editing without leaving the page. A modal dialog: mount it to open,
 * unmount it to close. Focus is trapped while open and goes back to the opener on close;
 * Escape, the close button and a click on the backdrop call `onClose`. Full width on phones.
 */
export function Drawer({ title, onClose, children, footer, size = 'default', description, returnFocus }: DrawerProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const descriptionId = useId()
  const { panelRef, onKeyDown } = useDialogFocus(onClose, { returnFocus })

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`flex h-full w-full flex-col border-l border-slate-200 bg-white shadow-2xl focus:outline-none motion-safe:animate-[drawer-in_160ms_ease-out] ${
          size === 'wide' ? 'sm:max-w-3xl' : 'sm:max-w-xl'
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-slate-900">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-0.5 text-xs text-slate-500">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="-mr-2 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
