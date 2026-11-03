import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal } from './Modal'

export interface ConfirmDialogProps {
  title: ReactNode
  message?: ReactNode
  /** Defaults to "Confirm". */
  confirmLabel?: ReactNode
  /** Defaults to "Cancel". */
  cancelLabel?: ReactNode
  /** Danger styling, and Cancel takes the initial focus so Enter never destroys by accident. */
  destructive?: boolean
  /** The confirmed action is running: buttons are disabled and Escape is ignored. */
  pending?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** A confirmation built on Modal: focus trap, Escape/backdrop cancel, destructive styling, pending state. */
export function ConfirmDialog({ title, message, confirmLabel, cancelLabel, destructive, pending, onConfirm, onCancel }: ConfirmDialogProps) {
  const { t } = useTranslation()
  const messageId = useId()
  const cancel = () => {
    if (!pending) onCancel()
  }
  return (
    <Modal title={title} onClose={cancel} role="alertdialog" describedBy={message ? messageId : undefined} busy={pending}>
      {message && (
        <p id={messageId} className="text-sm text-slate-700">
          {message}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn" onClick={cancel} disabled={pending} data-autofocus={destructive || undefined}>
          {cancelLabel ?? t('confirm.cancel')}
        </button>
        <button
          type="button"
          className={`btn ${destructive ? 'btn-danger' : 'btn-primary'}`}
          onClick={onConfirm}
          disabled={pending}
          data-autofocus={destructive ? undefined : true}
        >
          {pending ? t('confirm.working') : (confirmLabel ?? t('confirm.confirm'))}
        </button>
      </div>
    </Modal>
  )
}
