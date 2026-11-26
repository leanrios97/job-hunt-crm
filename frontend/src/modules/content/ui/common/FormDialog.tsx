import type { FormEvent, ReactNode } from 'react'
import { Modal } from '../../../../shared/ui'
import { useContentT } from '../../i18n'
import type { LocalizedErrors } from '../../model/errors'

interface FormDialogProps {
  title: string
  onClose: () => void
  onSubmit: () => void
  pending: boolean
  /** Errors from the failed save; per-field ones are rendered by the fields themselves. */
  errors?: LocalizedErrors
  submitLabel?: string
  /** Blocks submitting (e.g. a required choice has no options yet). */
  disabled?: boolean
  children: ReactNode
}

/** A modal form: general errors on top, Cancel and Save at the bottom. */
export function FormDialog({ title, onClose, onSubmit, pending, errors, submitLabel, disabled, children }: FormDialogProps) {
  const t = useContentT()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }
  return (
    <Modal title={title} onClose={onClose} busy={pending}>
      <form onSubmit={submit} className="space-y-3">
        {errors && errors.general.length > 0 && (
          <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
            {errors.general.map((message) => (
              <p key={message}>{message}</p>
            ))}
          </div>
        )}
        {children}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending || disabled}>
            {pending ? t('common.saving') : (submitLabel ?? t('common.save'))}
          </button>
        </div>
      </form>
    </Modal>
  )
}
