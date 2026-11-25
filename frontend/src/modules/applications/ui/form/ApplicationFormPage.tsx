import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { ALL, fieldErrors, validationError } from '../../../../shared/api'
import { addDaysIso, NEXT_STEP_MAX_LENGTH, todayIso } from '../../../../shared/lib'
import { Card, DetailSkeleton, ErrorMessage, PageHeader, SelectField, TextAreaField, TextField } from '../../../../shared/ui'
import { selectableOptions, useLocalizedChoices, type Choices } from '../../../catalogs'
import { companies, QuickAddCompany } from '../../../companies'
import { useApplication, useSaveApplication } from '../../hooks'
import { contacts, ContactsPicker } from '../../../contacts'
import { cvVariants } from '../../../cv'
import { emptyForm, fromApplication, toPayload, type ApplicationFormState } from '../../model/form'
import { nextActionErrors } from '../../model/nextAction'
import { postingErrors } from '../../model/posting'
import type { JobApplication } from '../../model/types'
import { PostingSection } from './PostingSection'

// Quick picks count from today in the user's zone (lib/format DISPLAY_TIME_ZONE), the same
// zone as the backend's TIME_ZONE default; due/overdue state itself always comes from the
// server's flags, never from this clock.
const QUICK_PICKS = [
  { key: 'nextAction.tomorrow', days: 1 },
  { key: 'nextAction.in3Days', days: 3 },
  { key: 'nextAction.nextWeek', days: 7 },
] as const

export function ApplicationFormPage() {
  const params = useParams()
  const id = params.id ? Number(params.id) : undefined
  const { data: existing, isLoading, error } = useApplication(id)
  // The catalogs give a new form its defaults, so wait for them too.
  const { data: choices, isLoading: choicesLoading, error: choicesError } = useLocalizedChoices()

  if ((id && isLoading) || choicesLoading) return <DetailSkeleton />
  if (id && !existing) return <ErrorMessage error={error} />
  if (!choices) return <ErrorMessage error={choicesError} />
  // Keyed so the form state is re-initialized from props instead of synced in an effect.
  return <ApplicationForm key={existing?.updated_at ?? 'new'} id={id} existing={existing} choices={choices} />
}

function ApplicationForm({ id, existing, choices }: { id?: number; existing?: JobApplication; choices: Choices }) {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { data: companyList } = companies.useList(ALL)
  const { data: contactList } = contacts.useList(ALL)
  const { data: variantList } = cvVariants.useList(ALL)
  const save = useSaveApplication()
  const [form, setForm] = useState<ApplicationFormState>(() => (existing ? fromApplication(existing) : emptyForm(choices, todayIso())))
  // Inactive catalog items are not offered, except the value this application already has.
  const options = {
    status: selectableOptions(choices.status, existing?.status),
    stage_reached: selectableOptions(choices.stage_reached, existing?.stage_reached),
    source: selectableOptions(choices.source, existing?.source),
  }

  const set = <K extends keyof ApplicationFormState>(key: K, value: ApplicationFormState[K]) => setForm((f) => ({ ...f, [key]: value }))
  // Client-side checks mirror the backend; shown after a submit attempt, cleared as fixed.
  const [submitted, setSubmitted] = useState(false)
  const localCheck = { ...nextActionErrors(form.next_action, form.next_action_due), ...postingErrors(form) }
  const localErrors = submitted ? Object.fromEntries(Object.entries(localCheck).map(([field, key]) => [field, t(key)])) : {}
  const errors = { ...fieldErrors(save.error), ...localErrors }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (Object.keys(localCheck).length) return
    save.mutate({ id, data: toPayload(form) }, { onSuccess: (saved) => navigate(`/applications/${saved.id}`) })
  }

  return (
    <>
      <PageHeader
        back={id ? { to: `/applications/${id}`, label: t('applications.backToApplication') } : { to: '/applications', label: t('applications.title') }}
        title={id ? t('applications.editTitle') : t('applications.newTitle')}
      />
      <form onSubmit={submit} className="space-y-4">
        <Card title={t('applications.positionSection')}>
          <div className="grid gap-3 md:grid-cols-3">
            <TextField
              className="md:col-span-2"
              label={t('applications.positionTitle')}
              required
              value={form.position_title}
              error={errors.position_title}
              onChange={(e) => set('position_title', e.target.value)}
            />
            <SelectField
              label={t('common.company')}
              required
              emptyLabel={t('applications.selectCompany')}
              options={(companyList?.results ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
              value={form.company}
              error={errors.company}
              onChange={(e) => set('company', e.target.value)}
            />
            <TextField
              className="md:col-span-2"
              label={t('applications.jobUrl')}
              type="url"
              value={form.job_url}
              error={errors.job_url}
              onChange={(e) => set('job_url', e.target.value)}
            />
            <QuickAddCompany onAdded={(company) => set('company', String(company))} />
            <ContactsPicker
              className="md:col-span-3"
              value={form.contacts}
              onChange={(v) => set('contacts', v)}
              contacts={[...(contactList?.results ?? []), ...(existing?.contacts_detail ?? [])]}
              companies={companyList?.results ?? []}
              companyId={form.company}
              error={errors.contacts}
            />
          </div>
        </Card>

        <PostingSection form={form} errors={errors} set={set} />

        <Card title={t('applications.process')}>
          <div className="grid gap-3 md:grid-cols-3">
            <SelectField label={t('common.status')} options={options.status} value={form.status} error={errors.status} onChange={(e) => set('status', e.target.value)} />
            <SelectField
              label={t('common.stageReached')}
              options={options.stage_reached}
              error={errors.stage_reached}
              value={form.stage_reached}
              onChange={(e) => set('stage_reached', e.target.value)}
            />
            <SelectField label={t('common.source')} options={options.source} value={form.source} error={errors.source} onChange={(e) => set('source', e.target.value)} />
            <TextField label={t('applications.appliedOn')} type="date" value={form.applied_at} error={errors.applied_at} onChange={(e) => set('applied_at', e.target.value)} />
            <TextField
              label={t('common.lastContact')}
              type="date"
              hint={t('applications.lastContactHint')}
              value={form.last_contact_at}
              onChange={(e) => set('last_contact_at', e.target.value)}
            />
            <TextField
              label={t('applications.salaryExpectation')}
              value={form.salary_expectation}
              error={errors.salary_expectation}
              onChange={(e) => set('salary_expectation', e.target.value)}
            />
            <SelectField
              label={t('applications.cvVariantSent')}
              emptyLabel={t('common.none')}
              options={(variantList?.results ?? []).map((v) => ({ value: String(v.id), label: v.name }))}
              value={form.cv_variant}
              onChange={(e) => set('cv_variant', e.target.value)}
            />
            <TextAreaField className="md:col-span-3" label={t('common.notes')} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </div>
        </Card>

        <Card
          title={t('nextAction.title')}
          actions={
            (form.next_action || form.next_action_due) && (
              <button
                type="button"
                className="btn-link text-xs"
                onClick={() => setForm((f) => ({ ...f, next_action: '', next_action_due: '' }))}
              >
                {t('nextAction.clear')}
              </button>
            )
          }
        >
          <div className="grid gap-3 md:grid-cols-3">
            <TextField
              className="md:col-span-2"
              label={t('nextAction.action')}
              placeholder={t('nextAction.actionPlaceholder')}
              maxLength={NEXT_STEP_MAX_LENGTH}
              value={form.next_action}
              error={errors.next_action}
              onChange={(e) => set('next_action', e.target.value)}
            />
            <div>
              <TextField
                label={t('nextAction.due')}
                type="date"
                hint={t('nextAction.hint')}
                value={form.next_action_due}
                error={errors.next_action_due}
                onChange={(e) => set('next_action_due', e.target.value)}
              />
              <div role="group" aria-label={t('nextAction.quickPick')} className="mt-1 flex flex-wrap gap-1">
                {QUICK_PICKS.map(({ key, days }) => (
                  <button key={key} type="button" className="btn text-xs" onClick={() => set('next_action_due', addDaysIso(days))}>
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <div className="flex items-center gap-3">
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('applications.save')}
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
