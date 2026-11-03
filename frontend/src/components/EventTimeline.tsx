import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { validationError } from '../shared/api/fieldErrors'
import { useConfirm } from '../shared/ui/useConfirm'
import { Link } from 'react-router'
import { events as eventsApi } from '../api/hooks'
import type { ApplicationEvent, Contact, Id } from '../api/types'
import { choiceLabel, useLocalizedChoices } from '../i18n/choices'
import { formatDate } from '../lib/format'
import { useTodayDefault } from '../lib/useTodayDefault'
import { ErrorMessage, SelectField, TextAreaField, TextField } from './ui'

const EVENT_TONE: Record<string, string> = {
  cv_sent: 'bg-sky-600',
  data_shared: 'bg-fuchsia-600',
  interview: 'bg-violet-600',
  offer: 'bg-emerald-600',
  rejection: 'bg-red-600',
  response_received: 'bg-teal-600',
}

export function EventList({ events, showApplication = false }: { events: ApplicationEvent[]; showApplication?: boolean }) {
  const { t } = useTranslation()
  const { data: choices } = useLocalizedChoices()
  const remove = eventsApi.useDelete()
  const { confirm, confirmDialog } = useConfirm()
  return (
    <ol className="relative space-y-3 border-l border-slate-200 pl-4">
      {confirmDialog}
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span
            aria-hidden="true"
            className={`absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full ring-2 ring-white ${EVENT_TONE[e.event_type] ?? 'bg-slate-400'}`}
          />
          <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <time dateTime={e.date} className="text-xs text-slate-500">
              {formatDate(e.date)}
            </time>
            <span className="font-medium">{choiceLabel('event_type', e.event_type, choices?.event_type)}</span>
            {e.contact_name && (
              <span className="text-slate-600">
                {t('events.with')}{' '}
                <Link className="btn-link" to={`/contacts/${e.contact}`}>
                  {e.contact_name}
                </Link>
              </span>
            )}
            {showApplication && (
              <Link className="btn-link" to={`/applications/${e.application}`}>
                {e.application_title} · {e.company_name}
              </Link>
            )}
            {!showApplication && (
              <button
                type="button"
                className="ml-auto text-xs text-slate-400 hover:text-red-700"
                onClick={() =>
                  void confirm({
                    title: t('events.deleteConfirm'),
                    confirmLabel: t('confirm.delete'),
                    destructive: true,
                    onConfirm: () => remove.mutateAsync(e.id),
                  })
                }
                aria-label={t('events.deleteLabel', { date: formatDate(e.date) })}
              >
                {t('common.delete')}
              </button>
            )}
          </div>
          {e.description && <p className="mt-0.5 whitespace-pre-line text-slate-700">{e.description}</p>}
        </li>
      ))}
    </ol>
  )
}

export function AddEventForm({ applicationId, contacts }: { applicationId: Id; contacts: Pick<Contact, 'id' | 'full_name'>[] }) {
  const { t } = useTranslation()
  const { data: choices } = useLocalizedChoices()
  const save = eventsApi.useSave()
  const date = useTodayDefault()
  const [form, setForm] = useState({ event_type: 'email', contact: '', description: '' })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      {
        data: {
          application: applicationId,
          date: date.resolve(),
          event_type: form.event_type,
          contact: form.contact ? Number(form.contact) : null,
          description: form.description,
        },
      },
      {
        onSuccess: () => {
          setForm((f) => ({ ...f, description: '' }))
          date.reset()
        },
      },
    )
  }

  return (
    <form onSubmit={submit} className="grid gap-2 sm:grid-cols-3" aria-label={t('events.addForm')}>
      <TextField label={t('common.date')} type="date" required value={date.value} onChange={(e) => date.set(e.target.value)} />
      <SelectField
        label={t('common.type')}
        options={choices?.event_type ?? []}
        value={form.event_type}
        onChange={(e) => setForm({ ...form, event_type: e.target.value })}
      />
      <SelectField
        label={t('common.contact')}
        emptyLabel={t('common.none')}
        options={contacts.map((c) => ({ value: String(c.id), label: c.full_name }))}
        value={form.contact}
        onChange={(e) => setForm({ ...form, contact: e.target.value })}
      />
      <TextAreaField
        className="sm:col-span-3"
        label={t('common.description')}
        hint={t('events.descriptionHint')}
        value={form.description}
        onChange={(e) => setForm({ ...form, description: e.target.value })}
      />
      <div className="sm:col-span-3 flex items-center gap-3">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('events.add')}
        </button>
        <ErrorMessage error={validationError(save.error)} />
      </div>
    </form>
  )
}
