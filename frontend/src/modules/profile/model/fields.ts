import type { TFunction } from 'i18next'
import type { Option } from '../../../shared/lib'
import type { Experience } from './types'
import type { Id } from '../../../shared/api'
import { parseHighlights, serializeHighlights } from './highlights'

export interface FieldDef {
  name: string
  label: string
  /** `highlights` is a list editor stored as one achievement per line. */
  type?: 'text' | 'date' | 'url' | 'textarea' | 'highlights' | 'select'
  /** Choices of a `select`. */
  options?: Option[]
  /** Adds a blank first choice to a `select`, saved as null. */
  emptyLabel?: string
  /** A `select` whose values are ids, saved as numbers. */
  numeric?: boolean
  required?: boolean
  hint?: string
  /** Spans both columns of the drawer form. */
  wide?: boolean
}

export type FormValues = Record<string, string | string[]>

export interface SaveMutation {
  // Method syntax keeps parameters bivariant so typed resource mutations are assignable.
  mutate(vars: { id?: Id; data: Record<string, unknown> }, opts?: { onSuccess?: () => void }): void
  reset(): void
  isPending: boolean
  error: unknown
}

export function toForm(fields: FieldDef[], item?: object): FormValues {
  const source = (item ?? {}) as Record<string, unknown>
  return Object.fromEntries(
    fields.map((f) => {
      let value = source[f.name] == null ? '' : String(source[f.name])
      // A select only holds one of its choices: a value it does not offer (e.g. the id of a
      // deleted experience) becomes the blank choice, or the first option when there is none,
      // which is what the browser shows.
      if (f.type === 'select' && !(f.options ?? []).some((o) => o.value === value))
        value = f.emptyLabel !== undefined ? '' : (f.options?.[0]?.value ?? '')
      return [f.name, f.type === 'highlights' ? parseHighlights(value) : value]
    }),
  )
}

export function toPayload(fields: FieldDef[], form: FormValues): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((f) => {
      const value = form[f.name]
      if (f.type === 'highlights') return [f.name, serializeHighlights(Array.isArray(value) ? value : [])]
      if (f.type === 'date') return [f.name, value || null]
      if (f.type === 'select' && value === '' && (f.numeric || f.emptyLabel !== undefined)) return [f.name, null]
      if (f.type === 'select' && f.numeric) return [f.name, Number(value)]
      return [f.name, value]
    }),
  )
}

/** Drawer fields per profile section. Order is not a field: entries are reordered in the list. */
export function buildFields(t: TFunction, experiences: Pick<Experience, 'id' | 'company' | 'role'>[] = []) {
  return {
    experience: [
      { name: 'role', label: t('profile.fields.role'), required: true },
      { name: 'company', label: t('profile.fields.company'), required: true },
      { name: 'start_date', label: t('profile.fields.startDate'), type: 'date', required: true },
      { name: 'end_date', label: t('profile.fields.endDate'), type: 'date', hint: t('profile.fields.endDateHint') },
      { name: 'location', label: t('profile.fields.location') },
      {
        name: 'employment_type',
        label: t('profile.fields.employmentType'),
        type: 'select',
        options: [
          { value: 'employee', label: t('profile.employmentTypes.employee') },
          { value: 'freelance', label: t('profile.employmentTypes.freelance') },
        ],
      },
      { name: 'description', label: t('profile.fields.description'), type: 'textarea' },
      { name: 'highlights', label: t('profile.fields.highlights'), type: 'highlights', hint: t('profile.fields.highlightsHint') },
    ] satisfies FieldDef[],
    project: [
      { name: 'name', label: t('profile.fields.name'), required: true },
      { name: 'url', label: t('profile.fields.url'), type: 'url' },
      { name: 'tech', label: t('profile.fields.tech'), wide: true },
      {
        name: 'experience',
        label: t('profile.fields.experience'),
        type: 'select',
        hint: t('profile.fields.experienceHint'),
        emptyLabel: t('profile.noExperience'),
        numeric: true,
        options: experiences.map((e) => ({ value: String(e.id), label: `${e.company} — ${e.role}` })),
        wide: true,
      },
      { name: 'description', label: t('profile.fields.description'), type: 'textarea' },
    ] satisfies FieldDef[],
    education: [
      { name: 'degree', label: t('profile.fields.degree'), required: true, wide: true },
      { name: 'institution', label: t('profile.fields.institution'), required: true, wide: true },
      { name: 'start_date', label: t('profile.fields.startDate'), type: 'date' },
      { name: 'end_date', label: t('profile.fields.endDate'), type: 'date' },
    ] satisfies FieldDef[],
    skill: [
      { name: 'name', label: t('profile.fields.skill'), required: true, wide: true },
      { name: 'category', label: t('profile.fields.category'), hint: t('profile.fields.categoryHint') },
      { name: 'level', label: t('profile.fields.level') },
    ] satisfies FieldDef[],
  }
}

/** True when the form differs from what it was opened with (blank highlight rows ignored). */
export function isDirty(fields: FieldDef[], initial: FormValues, form: FormValues): boolean {
  return JSON.stringify(toPayload(fields, initial)) !== JSON.stringify(toPayload(fields, form))
}
