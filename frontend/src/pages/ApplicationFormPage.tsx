import { useState, type FormEvent } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { validationError } from '../shared/api/fieldErrors'
import { useNavigate, useParams } from 'react-router'
import { fieldErrors } from '../api/client'
import { ALL, applications, companies, contacts, cvVariants } from '../api/hooks'
import type { CatalogChoice, Choices, JobApplication } from '../api/types'
import { ContactsPicker } from '../features/contacts/ContactsPicker'
import { Card, ErrorMessage, DetailSkeleton, PageHeader, SelectField, TextAreaField, TextField } from '../components/ui'
import { selectableOptions, useLocalizedChoices } from '../i18n/choices'
import { addDaysIso, todayIso } from '../lib/format'

type FormState = {
  company: string
  position_title: string
  job_url: string
  source: string
  status: string
  stage_reached: string
  applied_at: string
  last_contact_at: string
  salary_expectation: string
  contacts: string[]
  cv_variant: string
  notes: string
  next_action: string
  next_action_due: string
}

// Quick picks count from today in the user's zone (lib/format DISPLAY_TIME_ZONE), the same
// zone as the backend's TIME_ZONE default; due/overdue state itself always comes from the
// server's flags, never from this clock.
const QUICK_PICKS = [
  { key: 'nextAction.tomorrow', days: 1 },
  { key: 'nextAction.in3Days', days: 3 },
  { key: 'nextAction.nextWeek', days: 7 },
] as const

/** A next step and its due date go together (same rule as the API); past dates are fine. */
function nextActionErrors(form: FormState, t: TFunction): Record<string, string> {
  const hasAction = form.next_action.trim() !== ''
  const hasDue = form.next_action_due !== ''
  if (hasDue && !hasAction) return { next_action: t('nextAction.actionRequired') }
  if (hasAction && !hasDue) return { next_action_due: t('nextAction.dueRequired') }
  return {}
}

const defaultKey =(items: CatalogChoice[] | undefined) => items?.find((c) => c.is_default)?.value ?? ''

/** A blank form preset with each catalog's default item. */
function emptyForm(choices: Choices | undefined): FormState {
  return {
    company: '',
    position_title: '',
    job_url: '',
    source: defaultKey(choices?.source),
    status: defaultKey(choices?.status),
    stage_reached: defaultKey(choices?.stage_reached),
    applied_at: todayIso(),
    last_contact_at: '',
    salary_expectation: '',
    contacts: [],
    cv_variant: '',
    notes: '',
    next_action: '',
    next_action_due: '',
  }
}

function fromApplication(a: JobApplication): FormState {
  return {
    company: String(a.company),
    position_title: a.position_title,
    job_url: a.job_url,
    source: a.source,
    status: a.status,
    stage_reached: a.stage_reached,
    applied_at: a.applied_at ?? '',
    last_contact_at: a.last_contact_at ?? '',
    salary_expectation: a.salary_expectation,
    contacts: a.contacts.map(String),
    cv_variant: a.cv_variant ? String(a.cv_variant) : '',
    notes: a.notes,
    next_action: a.next_action,
    next_action_due: a.next_action_due ?? '',
  }
}

export function ApplicationFormPage() {
  const params = useParams()
  const id = params.id ? Number(params.id) : undefined
  const { data: existing, isLoading, error } = applications.useDetail(id)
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
  const save = applications.useSave()
  // The quick-add field shows every error inline, so it opts out of the error toast.
  const saveCompany = companies.useSave({ meta: { errorMessage: false } })
  const [form, setForm] = useState<FormState>(() => (existing ? fromApplication(existing) : emptyForm(choices)))
  // Inactive catalog items are not offered, except the value this application already has.
  const options = {
    status: selectableOptions(choices.status, existing?.status),
    stage_reached: selectableOptions(choices.stage_reached, existing?.stage_reached),
    source: selectableOptions(choices.source, existing?.source),
  }
  const [newCompany, setNewCompany] = useState('')

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }))
  // Client-side checks mirror the backend; shown after a submit attempt, cleared as fixed.
  const [submitted, setSubmitted] = useState(false)
  const localErrors = submitted ? nextActionErrors(form, t) : {}
  const errors = { ...fieldErrors(save.error), ...localErrors }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (Object.keys(nextActionErrors(form, t)).length) return
    const data = {
      ...form,
      company: Number(form.company),
      applied_at: form.applied_at || null,
      last_contact_at: form.last_contact_at || null,
      next_action: form.next_action.trim(),
      next_action_due: form.next_action_due || null,
      contacts: form.contacts.map(Number),
      cv_variant: form.cv_variant ? Number(form.cv_variant) : null,
    } as Record<string, unknown>
    // A blank catalog key (empty catalog) is left out so the backend default applies.
    for (const key of ['status', 'stage_reached', 'source'] as const) if (!form[key]) delete data[key]
    save.mutate({ id, data: data as Partial<JobApplication> }, { onSuccess: (saved) => navigate(`/applications/${saved.id}`) })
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
            <TextField label={t('applications.salaryExpectation')} value={form.salary_expectation} onChange={(e) => set('salary_expectation', e.target.value)} />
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
              maxLength={200}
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
