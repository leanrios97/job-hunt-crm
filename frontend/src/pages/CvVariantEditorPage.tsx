import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../shared/ui/useConfirm'
import { validationError } from '../shared/api/fieldErrors'
import { Link, useNavigate, useParams } from 'react-router'
import { cvVariants, useProfile } from '../api/hooks'
import type { CvVariant, Id } from '../api/types'
import { Card, ErrorMessage, DetailSkeleton, PageHeader, TextAreaField, TextField } from '../components/ui'
import { formatMonthRange } from '../lib/format'

type FormState = Pick<CvVariant, 'name' | 'target_role' | 'custom_summary' | 'language' | 'notes' | 'experiences' | 'skills' | 'projects'>

const EMPTY: FormState = {
  name: '',
  target_role: '',
  custom_summary: '',
  language: 'en',
  notes: '',
  experiences: [],
  skills: [],
  projects: [],
}

function fromVariant(v: CvVariant): FormState {
  const { name, target_role, custom_summary, language, notes, experiences, skills, projects } = v
  return { name, target_role, custom_summary, language, notes, experiences, skills, projects }
}

export function CvVariantEditorPage() {
  const params = useParams()
  const id = params.id ? Number(params.id) : undefined
  const { data: variant, isLoading, error } = cvVariants.useDetail(id)

  if (id && isLoading) return <DetailSkeleton />
  if (id && !variant) return <ErrorMessage error={error} />
  return <CvVariantEditor key={variant?.updated_at ?? 'new'} id={id} variant={variant} />
}

function CvVariantEditor({ id, variant }: { id?: Id; variant?: CvVariant }) {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { data: profile } = useProfile()
  const save = cvVariants.useSave()
  const remove = cvVariants.useDelete()
  const { confirm, confirmDialog } = useConfirm()
  const [form, setForm] = useState<FormState>(() => (variant ? fromVariant(variant) : EMPTY))
  const langId = useId()

  const toggle = (key: 'experiences' | 'skills' | 'projects', itemId: Id) =>
    setForm((f) => ({
      ...f,
      [key]: f[key].includes(itemId) ? f[key].filter((x) => x !== itemId) : [...f[key], itemId],
    }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate({ id, data: form }, { onSuccess: (saved) => navigate(`/cv-variants/${saved.id}`, { replace: true }) })
  }

  return (
    <>
      {confirmDialog}
      <PageHeader
        back={{ to: '/cv-variants', label: t('cv.title') }}
        title={id ? t('cv.editTitle', { name: variant?.name ?? '' }) : t('cv.newTitle')}
        actions={
          id && (
            <>
              <Link className="btn" to={`/cv/${id}/print`}>
                {t('common.printSavePdf')}
              </Link>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() =>
                void confirm({
                  title: t('cv.deleteConfirm'),
                  confirmLabel: t('confirm.delete'),
                  destructive: true,
                  onConfirm: () => remove.mutateAsync(id).then(() => navigate('/cv-variants')),
                })
              }
              >
                {t('common.delete')}
              </button>
            </>
          )
        }
      />
      <form onSubmit={submit} className="space-y-4">
        <Card title={t('cv.target')}>
          <div className="grid gap-3 md:grid-cols-3">
            <TextField label={t('cv.variantName')} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <TextField label={t('cv.targetRole')} value={form.target_role} onChange={(e) => setForm({ ...form, target_role: e.target.value })} />
            <fieldset>
              <legend id={langId} className="field-label">
                {t('cv.titlesLanguage')}
              </legend>
              <div className="flex min-h-8 items-center gap-4" role="radiogroup" aria-labelledby={langId}>
                {(['en', 'es'] as const).map((l) => (
                  <label key={l} className="inline-flex items-center gap-1.5">
                    <input type="radio" name="language" value={l} checked={form.language === l} onChange={() => setForm({ ...form, language: l })} />
                    {t(`common.languages.${l}`)}
                  </label>
                ))}
              </div>
            </fieldset>
            <TextAreaField
              className="md:col-span-3"
              rows={4}
              label={t('cv.customSummary')}
              hint={t('cv.customSummaryHint')}
              placeholder={profile?.summary}
              value={form.custom_summary}
              onChange={(e) => setForm({ ...form, custom_summary: e.target.value })}
            />
            <TextAreaField className="md:col-span-3" label={t('common.notes')} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </Card>

        <p className="text-xs text-slate-600">{t('cv.pickHint')}</p>
        <div className="grid gap-4 lg:grid-cols-3">
          <Picker
            title={t('cv.experience')}
            selected={form.experiences}
            onToggle={(i) => toggle('experiences', i)}
            onClear={() => setForm({ ...form, experiences: [] })}
            items={(profile?.experiences ?? []).map((e) => ({
              id: e.id,
              label: `${e.role} — ${e.company}`,
              meta: formatMonthRange(e.start_date, e.end_date),
            }))}
          />
          <Picker
            title={t('cv.projects')}
            selected={form.projects}
            onToggle={(i) => toggle('projects', i)}
            onClear={() => setForm({ ...form, projects: [] })}
            items={(profile?.projects ?? []).map((p) => ({ id: p.id, label: p.name, meta: p.tech }))}
          />
          <Picker
            title={t('cv.skills')}
            selected={form.skills}
            onToggle={(i) => toggle('skills', i)}
            onClear={() => setForm({ ...form, skills: [] })}
            items={(profile?.skills ?? []).map((s) => ({ id: s.id, label: s.name, meta: s.category }))}
          />
        </div>

        <div className="flex items-center gap-3">
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('cv.save')}
          </button>
          <ErrorMessage error={validationError(save.error)} />
        </div>
      </form>
    </>
  )
}

function Picker({
  title,
  items,
  selected,
  onToggle,
  onClear,
}: {
  title: string
  items: { id: Id; label: string; meta?: string }[]
  selected: Id[]
  onToggle: (id: Id) => void
  onClear: () => void
}) {
  const { t } = useTranslation()
  return (
    <Card
      title={`${title} (${selected.length ? t('cv.selectedCount', { count: selected.length }) : t('cv.pickerAll')})`}
      actions={
        selected.length > 0 && (
          <button type="button" className="btn-link text-xs" onClick={onClear}>
            {t('cv.includeAll')}
          </button>
        )
      }
    >
      <fieldset>
        <legend className="sr-only">{title}</legend>
        <ul className="max-h-96 space-y-1 overflow-auto">
          {items.map((it) => (
            <li key={it.id}>
              <label className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-slate-50">
                <input type="checkbox" className="mt-1" checked={selected.includes(it.id)} onChange={() => onToggle(it.id)} />
                <span className="min-w-0">
                  <span className="block">{it.label}</span>
                  {it.meta && <span className="block truncate text-xs text-slate-500">{it.meta}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
    </Card>
  )
}
