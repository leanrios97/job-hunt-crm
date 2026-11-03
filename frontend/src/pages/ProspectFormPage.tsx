import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { validationError } from '../shared/api/fieldErrors'
import { useNavigate, useParams } from 'react-router'
import { fieldErrors } from '../api/client'
import { ALL, companies, contacts, prospects } from '../api/hooks'
import {
  PROSPECT_CHANNELS,
  PROSPECT_LANGUAGES,
  PROSPECT_SEGMENTS,
  type Prospect,
  type ProspectChannel,
  type ProspectLanguage,
  type ProspectSegment,
} from '../api/types'
import { Card, ErrorMessage, DetailSkeleton, PageHeader, SelectField, TextAreaField, TextField } from '../components/ui'
import { ProspectContactField } from '../features/prospects/ProspectContactField'

type FormState = {
  company: string
  contact: string
  segment: ProspectSegment
  channel: ProspectChannel
  language: ProspectLanguage
  hook: string
  message: string
  notes: string
  next_action: string
  next_action_due: string
}

const EMPTY: FormState = {
  company: '',
  contact: '',
  segment: 'startup',
  channel: 'email',
  language: 'es',
  hook: '',
  message: '',
  notes: '',
  next_action: '',
  next_action_due: '',
}

function fromProspect(p: Prospect): FormState {
  return {
    company: String(p.company),
    contact: p.contact ? String(p.contact) : '',
    segment: p.segment,
    channel: p.channel,
    language: p.language,
    hook: p.hook,
    message: p.message,
    notes: p.notes,
    next_action: p.next_action,
    next_action_due: p.next_action_due ?? '',
  }
}

export function ProspectFormPage() {
  const params = useParams()
  const id = params.id ? Number(params.id) : undefined
  const { data: existing, isLoading, error } = prospects.useDetail(id)

  if (id && isLoading) return <DetailSkeleton />
  if (id && !existing) return <ErrorMessage error={error} />
  // Keyed so the form state is re-initialized from props instead of synced in an effect.
  return <ProspectForm key={existing?.updated_at ?? 'new'} id={id} existing={existing} />
}

function ProspectForm({ id, existing }: { id?: number; existing?: Prospect }) {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { data: companyList } = companies.useList(ALL)
  const { data: contactList } = contacts.useList(ALL)
  const save = prospects.useSave()
  // The quick-add field shows every error inline, so it opts out of the error toast.
  const saveCompany = companies.useSave({ meta: { errorMessage: false } })
  const [form, setForm] = useState<FormState>(() => (existing ? fromProspect(existing) : EMPTY))
  const [newCompany, setNewCompany] = useState('')
  const errors = fieldErrors(save.error)
  // Same rules as the API: a converted prospect keeps its company (the application's), and
  // a closed one takes no next step (the transitions clear it).
  const companyLocked = existing?.application != null
  const closed = existing?.status === 'closed'

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const data = {
      ...form,
      company: Number(form.company),
      contact: form.contact ? Number(form.contact) : null,
      next_action: form.next_action.trim(),
      next_action_due: form.next_action_due || null,
    }
    save.mutate({ id, data }, { onSuccess: (saved) => navigate(`/prospects/${saved.id}`) })
  }

  const addCompany = () => {
    if (!newCompany.trim()) return
    saveCompany.mutate(
      { data: { name: newCompany.trim() } },
      {
        onSuccess: (c) => {
          set('company', String(c.id))
          setNewCompany('')
        },
      },
    )
  }

  const companyOptions = (companyList?.results ?? []).map((c) => ({ value: String(c.id), label: c.name }))
  // The current contact stays selectable even before the full list loads.
  const contactOptions = [
    ...(contactList?.results ?? []),
    ...(existing?.contact_detail ? [existing.contact_detail] : []),
  ]

  return (
    <>
      <PageHeader
        back={id ? { to: `/prospects/${id}`, label: t('prospects.backToProspect') } : { to: '/prospects', label: t('prospects.title') }}
        title={id ? t('prospects.editTitle') : t('prospects.newTitle')}
      />
      <form onSubmit={submit} className="space-y-4">
        <Card title={t('prospects.targetSection')}>
          <div className="grid gap-3 md:grid-cols-3">
            <SelectField
              label={t('common.company')}
              required
              emptyLabel={t('applications.selectCompany')}
              options={companyOptions}
              value={form.company}
              disabled={companyLocked}
              error={errors.company}
              onChange={(e) => set('company', e.target.value)}
            />
            {!companyLocked && (
            <div>
              <TextField
                label={t('applications.newCompany')}
                value={newCompany}
                error={saveCompany.error?.message}
                onChange={(e) => setNewCompany(e.target.value)}
              />
              <button type="button" className="btn mt-1" onClick={addCompany} disabled={!newCompany.trim() || saveCompany.isPending}>
                {t('applications.addCompany')}
              </button>
            </div>
            )}
            <ProspectContactField
              value={form.contact}
              onChange={(v) => set('contact', v)}
              contacts={contactOptions}
              companies={companyList?.results ?? []}
              companyId={form.company}
              error={errors.contact}
            />
          </div>
        </Card>

        <Card title={t('prospects.outreachSection')}>
          <div className="grid gap-3 md:grid-cols-3">
            <SelectField
              label={t('prospects.segment')}
              options={PROSPECT_SEGMENTS.map((s) => ({ value: s, label: t(`prospects.segments.${s}`) }))}
              value={form.segment}
              error={errors.segment}
              onChange={(e) => set('segment', e.target.value as ProspectSegment)}
            />
            <SelectField
              label={t('prospects.channel')}
              options={PROSPECT_CHANNELS.map((c) => ({ value: c, label: t(`prospects.channels.${c}`) }))}
              value={form.channel}
              error={errors.channel}
              onChange={(e) => set('channel', e.target.value as ProspectChannel)}
            />
            <SelectField
              label={t('prospects.language')}
              options={PROSPECT_LANGUAGES.map((l) => ({ value: l, label: t(`prospects.languages.${l}`) }))}
              value={form.language}
              error={errors.language}
              onChange={(e) => set('language', e.target.value as ProspectLanguage)}
            />
            <TextAreaField
              className="md:col-span-3"
              label={t('prospects.hook')}
              hint={t('prospects.hookHint')}
              value={form.hook}
              error={errors.hook}
              onChange={(e) => set('hook', e.target.value)}
            />
            <TextAreaField
              className="md:col-span-3"
              label={t('prospects.message')}
              rows={6}
              value={form.message}
              error={errors.message}
              onChange={(e) => set('message', e.target.value)}
            />
            <TextAreaField className="md:col-span-3" label={t('common.notes')} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </div>
        </Card>

        {!closed && (
        <Card title={t('nextAction.title')}>
          <div className="grid gap-3 md:grid-cols-3">
            <TextField
              className="md:col-span-2"
              label={t('nextAction.action')}
              maxLength={200}
              value={form.next_action}
              error={errors.next_action}
              onChange={(e) => set('next_action', e.target.value)}
            />
            <TextField
              label={t('nextAction.due')}
              type="date"
              hint={t('nextAction.hint')}
              value={form.next_action_due}
              error={errors.next_action_due}
              onChange={(e) => set('next_action_due', e.target.value)}
            />
          </div>
        </Card>
        )}

        <div className="flex items-center gap-3">
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('prospects.save')}
          </button>
          <button type="button" className="btn" onClick={() => navigate(-1)}>
            {t('common.cancel')}
          </button>
          <ErrorMessage error={validationError(save.error)} />
        </div>
      </form>
    </>
  )
}
