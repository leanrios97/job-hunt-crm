import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { ALL, fieldErrors, validationError } from '../../../../shared/api'
import { NEXT_STEP_MAX_LENGTH } from '../../../../shared/lib'
import { Card, DetailSkeleton, ErrorMessage, PageHeader, SelectField, TextAreaField, TextField } from '../../../../shared/ui'
import { companies, QuickAddCompany } from '../../../companies'
import { useProspect, useSaveProspect } from '../../hooks'
import { contacts } from '../../../contacts'
import { formLocks, fromProspect, newProspectForm, toProspectPayload, type ProspectFormState } from '../../model/form'
import {
  PROSPECT_CHANNELS,
  PROSPECT_LANGUAGES,
  PROSPECT_SEGMENTS,
  type Prospect,
  type ProspectChannel,
  type ProspectLanguage,
  type ProspectSegment,
} from '../../model/types'
import { ProspectContactField } from './ProspectContactField'

export function ProspectFormPage() {
  const params = useParams()
  const id = params.id ? Number(params.id) : undefined
  const { data: existing, isLoading, error } = useProspect(id)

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
  const save = useSaveProspect()
  // A new prospect can start from a contact (`?company=&contact=`, e.g. from the contacts list).
  const [searchParams] = useSearchParams()
  const [form, setForm] = useState<ProspectFormState>(() => (existing ? fromProspect(existing) : newProspectForm(searchParams)))
  const errors = fieldErrors(save.error)
  const { companyLocked, closed } = formLocks(existing)

  const set = <K extends keyof ProspectFormState>(key: K, value: ProspectFormState[K]) => setForm((f) => ({ ...f, [key]: value }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate({ id, data: toProspectPayload(form) }, { onSuccess: (saved) => navigate(`/prospects/${saved.id}`) })
  }

  const companyOptions = (companyList?.results ?? []).map((c) => ({ value: String(c.id), label: c.name }))
  // The current contact stays selectable even before the full list loads.
  const contactOptions = [...(contactList?.results ?? []), ...(existing?.contact_detail ? [existing.contact_detail] : [])]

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
            {!companyLocked && <QuickAddCompany onAdded={(company) => set('company', String(company))} />}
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
                maxLength={NEXT_STEP_MAX_LENGTH}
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
