import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { validationError, type Id } from '../../../../shared/api'
import { todayIso, useTodayDefault } from '../../../../shared/lib'
import { ErrorMessage, TextAreaField, TextField } from '../../../../shared/ui'
import { useAddProspectEvent } from '../../hooks'

export function AddNoteForm({ prospectId }: { prospectId: Id }) {
  const { t } = useTranslation()
  const add = useAddProspectEvent(prospectId)
  const date = useTodayDefault()
  const [description, setDescription] = useState('')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate(
      { date: date.resolve(), event_type: 'note', description },
      {
        onSuccess: () => {
          setDescription('')
          date.reset()
        },
      },
    )
  }

  return (
    <form onSubmit={submit} className="grid gap-2 sm:grid-cols-3" aria-label={t('prospects.noteForm')}>
      <TextField label={t('common.date')} type="date" required max={todayIso()} value={date.value} onChange={(e) => date.set(e.target.value)} />
      <TextAreaField
        className="sm:col-span-3"
        label={t('common.description')}
        required
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <div className="flex items-center gap-3 sm:col-span-3">
        <button type="submit" className="btn btn-primary" disabled={add.isPending}>
          {add.isPending ? t('common.saving') : t('prospects.addNote')}
        </button>
        <ErrorMessage error={validationError(add.error)} />
      </div>
    </form>
  )
}
