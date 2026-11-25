import { addKeywords } from './describe'
import { analyzePostQueries, type PostQueryLimits } from './postQueries'
import { addEntries, parseTunable, TUNABLE_NAMES, type EntryLimits } from './rules'
import type { EnglishUnspecified, MaxEnglishLevel, PreferencesInput, RulesFields, SearchPreferences, Seniority, TunableName, WorkMode } from './types'

const WHOLE_NUMBER = /^\d+$/

/** What the search-parameters form edits: text fields stay text until they are validated and sent. */
export interface ParametersForm {
  keywords: string[]
  /** One phrase per line. */
  postText: string
  work_modes: WorkMode[]
  countries: string[]
  seniorities: Seniority[]
  salary: string
  enabled: boolean
  max_english_level: MaxEnglishLevel
  english_unspecified: EnglishUnspecified
  blocked_phrases: string[]
  blocked_companies: string[]
  /** Empty means "use the default" (null). */
  tunables: Record<TunableName, string>
}

/** The form for the saved preferences. Missing fields (an older server) fall back to "no rule". */
export function formFromPreferences(prefs: SearchPreferences): ParametersForm {
  return {
    keywords: prefs.keywords,
    postText: (prefs.post_queries ?? []).join('\n'),
    work_modes: prefs.work_modes,
    countries: prefs.countries,
    seniorities: prefs.seniorities,
    salary: prefs.min_salary_usd === null ? '' : String(prefs.min_salary_usd),
    enabled: prefs.enabled,
    max_english_level: prefs.max_english_level ?? 'any',
    english_unspecified: prefs.english_unspecified ?? 'allow',
    blocked_phrases: prefs.blocked_phrases ?? [],
    blocked_companies: prefs.blocked_companies ?? [],
    tunables: Object.fromEntries(TUNABLE_NAMES.map((name) => [name, prefs[name] == null ? '' : String(prefs[name])])) as Record<TunableName, string>,
  }
}

export interface BuiltInput {
  input: PreferencesInput
  valid: boolean
  salaryValid: boolean
  /** The tunables whose text is not a whole number in range. */
  badTunables: TunableName[]
}

type Ranges = Record<TunableName, { min: number; max: number }>

/** Whether the minimum-salary text is empty or a whole number. */
export function salaryValid(text: string): boolean {
  const salary = text.trim()
  return salary === '' || WHOLE_NUMBER.test(salary)
}

/** The request body for the form, and whether it can be sent (the same limits as the API). */
export function buildInput(form: ParametersForm, ranges: Ranges, postLimits?: PostQueryLimits): BuiltInput {
  const posts = analyzePostQueries(form.postText, postLimits)
  const salary = form.salary.trim()
  const salaryOk = salaryValid(salary)
  const parsed = TUNABLE_NAMES.map((name) => [name, parseTunable(form.tunables[name], ranges[name].min, ranges[name].max)] as const)
  const badTunables = parsed.filter(([, p]) => !p.valid).map(([name]) => name)
  const input: PreferencesInput = {
    keywords: form.keywords,
    post_queries: posts.queries,
    work_modes: form.work_modes,
    countries: form.countries,
    min_salary_usd: salary === '' || !salaryOk ? null : Number(salary),
    seniorities: form.seniorities,
    enabled: form.enabled,
    ...rulesOf(form),
    ...(Object.fromEntries(parsed.map(([name, p]) => [name, p.value])) as Record<TunableName, number | null>),
  }
  const postsInvalid = posts.tooMany || posts.tooLong.length > 0
  return { input, valid: salaryOk && !postsInvalid && badTunables.length === 0, salaryValid: salaryOk, badTunables }
}

/** The four exclusion-rule fields: the candidate of a preview or an apply. */
export function rulesOf(form: Pick<ParametersForm, keyof RulesFields>): RulesFields {
  return {
    max_english_level: form.max_english_level,
    english_unspecified: form.english_unspecified,
    blocked_phrases: form.blocked_phrases,
    blocked_companies: form.blocked_companies,
  }
}

/** Comparable fingerprint of a form: equal when saving it would send the same thing. */
export function signature(form: ParametersForm): string {
  const posts = analyzePostQueries(form.postText).queries
  return JSON.stringify({ ...form, postText: posts, salary: form.salary.trim(), tunables: Object.fromEntries(TUNABLE_NAMES.map((n) => [n, form.tunables[n].trim()])) })
}

/**
 * The form after a Save succeeded: the server's reply for every field the user did not touch
 * since submitting, and what they typed meanwhile for the rest (a reply must never undo an edit).
 */
export function mergeSaved(current: ParametersForm, submitted: ParametersForm, saved: ParametersForm): ParametersForm {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const merged = { ...saved } as Record<string, unknown>
  for (const key of Object.keys(saved) as (keyof ParametersForm)[]) {
    if (key === 'tunables') continue
    if (!same(current[key], submitted[key])) merged[key] = current[key]
  }
  const tunables = { ...saved.tunables }
  for (const name of TUNABLE_NAMES) if (!same(current.tunables[name], submitted.tunables[name])) tunables[name] = current.tunables[name]
  return { ...(merged as unknown as ParametersForm), tunables }
}

/** The text typed in the list inputs (keywords, blocked phrases, blocked companies) and not added yet. */
export type TypedText = Record<'keywords' | 'blocked_phrases' | 'blocked_companies', string>

export const NO_TYPED_TEXT: TypedText = { keywords: '', blocked_phrases: '', blocked_companies: '' }

/** Whether any list input holds text that was not added: an edit as far as "unsaved changes" goes. */
export function hasTypedText(typed: TypedText): boolean {
  return Object.values(typed).some((text) => text.trim() !== '')
}

/**
 * The form with the typed-but-not-added text added to its lists, as Save does. `valid` is false when
 * some of it is not a valid entry (too short or long, too many): Save must not send then.
 */
export function commitTyped(form: ParametersForm, typed: TypedText, limits: { phrase: EntryLimits; company: EntryLimits }): { form: ParametersForm; valid: boolean } {
  const phrases = addEntries(form.blocked_phrases, typed.blocked_phrases, limits.phrase)
  const companies = addEntries(form.blocked_companies, typed.blocked_companies, limits.company)
  return {
    form: { ...form, keywords: addKeywords(form.keywords, typed.keywords), blocked_phrases: phrases.list, blocked_companies: companies.list },
    valid: phrases.error === null && companies.error === null,
  }
}
