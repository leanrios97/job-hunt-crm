import type { UseQueryResult } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { fieldErrors, unmappedErrors } from '../../../shared/api'
import { LANGUAGES } from '../../../shared/i18n'
import { formatMonthRange, sortByOrder } from '../../../shared/lib'
import { Card, DetailSkeleton, ErrorMessage, OverflowMenu, PageHeader, QueryState, TextAreaField, TextField, useConfirm } from '../../../shared/ui'
import { describeExperience, describeProject, describeSkill } from '../model/describe'
import { EMPTY_SELECTION, resolveCv } from '../model/resolveCv'
import { cvVariants } from '../hooks'
import type { Profile } from '../../profile'
import type { CvVariant } from '../model/types'
import type { Id } from '../../../shared/api'
import { CvPreview } from './CvPreview'
import { SectionPicker, type PickerItem } from './SectionPicker'

type FormState = Pick<CvVariant, 'name' | 'target_role' | 'custom_summary' | 'language' | 'notes' | 'experiences' | 'skills' | 'projects'>
type SectionKey = 'experiences' | 'projects' | 'skills'

const FORM_KEYS = ['name', 'target_role', 'custom_summary', 'language', 'notes', 'experiences', 'skills', 'projects'] as const
const EMPTY: FormState = { ...EMPTY_SELECTION, notes: '' }

function fromVariant(v: CvVariant): FormState {
  return Object.fromEntries(FORM_KEYS.map((k) => [k, v[k]])) as FormState
}

const sameForm = (a: FormState, b: FormState) => FORM_KEYS.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]))

/**
 * /cv-variants/new and /cv-variants/:id. Waits for the variant and the profile (the pickers and
 * preview need it). The route page (pages/CvVariantEditorPage) supplies the profile read, so this
 * module does not depend on the profile module at runtime.
 */
export function CvVariantEditorPage({ profile }: { profile: UseQueryResult<Profile> }) {
  const params = useParams()
  const id = params.id ? Number(params.id) : undefined
  const variant = cvVariants.useDetail(id)

  return (
    <QueryState query={profile} loading={<DetailSkeleton />}>
      {(loadedProfile) =>
        id === undefined ? (
          <CvVariantEditor key="new" profile={loadedProfile} />
        ) : (
          <QueryState query={variant} loading={<DetailSkeleton />}>
            {/* Keyed by id only: a background refetch must not remount and wipe unsaved edits. */}
            {(loaded) => <CvVariantEditor key={id} id={id} variant={loaded} profile={loadedProfile} />}
          </QueryState>
        )
      }
    </QueryState>
  )
}

/**
 * Two panes: the variant's fields and per-section selection on the left, a live preview of
 * the CV it produces (unsaved changes included) on the right. On narrow screens a toggle
 * switches between them.
 */
function CvVariantEditor({ id, variant, profile }: { id?: Id; variant?: CvVariant; profile: Profile }) {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const save = cvVariants.useSave()
  const remove = cvVariants.useDelete()
  const { confirm, confirmDialog } = useConfirm()
  const [baseline, setBaseline] = useState<FormState>(() => (variant ? fromVariant(variant) : EMPTY))
  const [form, setForm] = useState<FormState>(baseline)
  const [syncedAt, setSyncedAt] = useState(variant?.updated_at)
  const [pane, setPane] = useState<'editor' | 'preview'>('editor')
  const langId = useId()
  const errors = fieldErrors(save.error)
  const dirty = !sameForm(form, baseline)

  const adopt = (v: CvVariant) => {
    const next = fromVariant(v)
    setBaseline(next)
    setForm(next)
    setSyncedAt(v.updated_at)
  }
  // A newer version arrived (refetch after a change elsewhere): take it when nothing is
  // unsaved here; otherwise keep the edits and warn (see the banner below).
  const stale = !!variant && variant.updated_at !== syncedAt
  if (stale && !dirty) adopt(variant)

  const setSelection = (key: SectionKey) => (ids: Id[]) => setForm((f) => ({ ...f, [key]: ids }))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      { id, data: form },
      {
        onSuccess: (saved) => {
          adopt(saved)
          if (!id) navigate(`/cv-variants/${saved.id}`, { replace: true })
        },
      },
    )
  }
  const askDelete = () => {
    if (!id) return
    void confirm({
      title: t('cv.deleteConfirm'),
      confirmLabel: t('confirm.delete'),
      destructive: true,
      onConfirm: () => remove.mutateAsync(id).then(() => navigate('/cv-variants')),
    })
  }

  const items = {
    experiences: sortByOrder(profile.experiences).map<PickerItem>((e) => ({ id: e.id, label: describeExperience(e), meta: formatMonthRange(e.start_date, e.end_date) })),
    projects: sortByOrder(profile.projects).map<PickerItem>((p) => ({ id: p.id, label: describeProject(p), meta: p.tech })),
    skills: sortByOrder(profile.skills).map<PickerItem>((s) => ({ id: s.id, label: describeSkill(s), meta: s.category })),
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
              <OverflowMenu label={t('common.moreActions')} items={[{ label: t('common.delete'), onSelect: askDelete, destructive: true }]} />
            </>
          )
        }
      />

      {stale && dirty && variant && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {t('cv.staleWarning')}
          <button type="button" className="btn" onClick={() => adopt(variant)}>
            {t('cv.loadLatest')}
          </button>
        </div>
      )}

      <div role="group" aria-label={t('cv.viewMode')} className="mb-3 inline-flex rounded-md border border-slate-300 bg-white p-0.5 lg:hidden">
        {(['editor', 'preview'] as const).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={pane === p}
            onClick={() => setPane(p)}
            className="min-h-8 rounded px-3 text-sm font-medium text-slate-600 aria-pressed:bg-sky-700 aria-pressed:text-white"
          >
            {t(p === 'editor' ? 'cv.editor' : 'cv.preview')}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
        <form onSubmit={submit} className={`space-y-4 ${pane === 'preview' ? 'max-lg:hidden' : ''}`}>
          <Card title={t('cv.target')}>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label={t('cv.variantName')} required value={form.name} error={errors.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <TextField label={t('cv.targetRole')} value={form.target_role} error={errors.target_role} onChange={(e) => setForm({ ...form, target_role: e.target.value })} />
              <fieldset className="sm:col-span-2">
                <legend id={langId} className="field-label">
                  {t('cv.titlesLanguage')}
                </legend>
                <div className="flex min-h-8 items-center gap-4" role="radiogroup" aria-labelledby={langId}>
                  {LANGUAGES.map((l) => (
                    <label key={l} className="inline-flex min-h-6 items-center gap-1.5">
                      <input type="radio" name="language" value={l} checked={form.language === l} onChange={() => setForm({ ...form, language: l })} />
                      {t(`common.languages.${l}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <TextAreaField
                className="sm:col-span-2"
                rows={4}
                label={t('cv.customSummary')}
                hint={t('cv.customSummaryHint')}
                placeholder={profile.summary}
                value={form.custom_summary}
                error={errors.custom_summary}
                onChange={(e) => setForm({ ...form, custom_summary: e.target.value })}
              />
              <TextAreaField className="sm:col-span-2" label={t('common.notes')} value={form.notes} error={errors.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
          </Card>

          <Card title={t('cv.sectionsTitle')}>
            {/* Remounted when a newer version is adopted, so each picker's mode follows it. */}
            <div key={syncedAt} className="divide-y divide-slate-100 [&>*]:py-4 [&>*:first-child]:pt-0">
              <SectionPicker title={t('cv.experience')} items={items.experiences} selected={form.experiences} onChange={setSelection('experiences')} />
              <SectionPicker title={t('cv.projects')} items={items.projects} selected={form.projects} onChange={setSelection('projects')} />
              <SectionPicker title={t('cv.skills')} items={items.skills} selected={form.skills} onChange={setSelection('skills')} columns />
              <p className="text-xs text-slate-500">{t('cv.educationAlways')}</p>
            </div>
          </Card>

          <div className="sticky bottom-0 z-10 -mx-4 flex items-center gap-3 border-t border-slate-200 bg-slate-50/95 px-4 py-3 backdrop-blur-sm sm:mx-0 sm:rounded-lg sm:border sm:bg-white/95">
            <button type="submit" className="btn btn-primary" disabled={save.isPending}>
              {save.isPending ? t('common.saving') : t('cv.save')}
            </button>
            <ErrorMessage error={unmappedErrors(save.error, ['name', 'target_role', 'custom_summary', 'notes'])} />
          </div>
        </form>

        <aside className={`lg:sticky lg:top-16 ${pane === 'editor' ? 'max-lg:hidden' : ''}`}>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-800">{t('cv.preview')}</h2>
            <p className="text-xs text-slate-500">{t('cv.previewLive')}</p>
          </div>
          <div className="lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
            <CvPreview cv={resolveCv(profile, form, id)} label={t('cv.previewLabel')} />
          </div>
        </aside>
      </div>
    </>
  )
}
