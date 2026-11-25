import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal, SelectField, TextAreaField } from '../../../shared/ui'
import { useOpportunityStatus } from '../hooks'
import { DISMISS_CATEGORIES, dismissCategoryLabel, type DismissCategory } from '../model/dismissals'
import type { Opportunity } from '../model/types'

// The backend's max length of a dismiss note.
const NOTE_MAX_LENGTH = 300

/** Asks why (a category from the closed list, plus an optional note), then dismisses the posting for good. */
export function DismissDialog({ opportunity, onClose }: { opportunity: Opportunity; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const messageId = useId()
  const [category, setCategory] = useState<DismissCategory | ''>('')
  const [note, setNote] = useState('')
  const dismiss = useOpportunityStatus('dismiss')
  const options = DISMISS_CATEGORIES.map((value) => ({ value, label: dismissCategoryLabel(value, i18n.resolvedLanguage) }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!category) return
    try {
      await dismiss.mutateAsync({ id: opportunity.id, category, note: note.trim() })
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
        <SelectField
          label={t('opportunities.dismissDialog.category')}
          emptyLabel={t('opportunities.dismissDialog.categoryPlaceholder')}
          options={options}
          value={category}
          required
          data-autofocus
          onChange={(e) => setCategory(e.target.value as DismissCategory | '')}
        />
        <TextAreaField
          label={t('opportunities.dismissDialog.note')}
          hint={t('opportunities.dismissDialog.noteHint')}
          value={note}
          maxLength={NOTE_MAX_LENGTH}
          rows={3}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose} disabled={dismiss.isPending}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-danger" disabled={dismiss.isPending || !category}>
            {t('opportunities.dismissDialog.confirm')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
