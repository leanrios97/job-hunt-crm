import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal, TextAreaField } from '../../../shared/ui'
import { useOpportunityStatus } from '../hooks'
import type { Opportunity } from '../model/types'

// The backend's max length of a dismiss reason.
const REASON_MAX_LENGTH = 300

/** Asks for an optional reason, then dismisses the posting for good. */
export function DismissDialog({ opportunity, onClose }: { opportunity: Opportunity; onClose: () => void }) {
  const { t } = useTranslation()
  const messageId = useId()
  const [reason, setReason] = useState('')
  const dismiss = useOpportunityStatus('dismiss')

  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      await dismiss.mutateAsync({ id: opportunity.id, reason: reason.trim() })
      onClose()
    } catch {
      // The mutation's error toast reports it; the dialog stays open to retry.
    }
  }

  return (
    <Modal title={t('opportunities.dismissDialog.title')} onClose={onClose} describedBy={messageId} busy={dismiss.isPending}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <p id={messageId} className="text-sm text-slate-700">
          {t('opportunities.dismissDialog.message', { title: opportunity.title })}
        </p>
        <TextAreaField
          label={t('opportunities.dismissDialog.reason')}
          hint={t('opportunities.dismissDialog.reasonHint')}
          value={reason}
          maxLength={REASON_MAX_LENGTH}
          rows={3}
          data-autofocus
          onChange={(e) => setReason(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose} disabled={dismiss.isPending}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-danger" disabled={dismiss.isPending}>
            {t('opportunities.dismissDialog.confirm')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
