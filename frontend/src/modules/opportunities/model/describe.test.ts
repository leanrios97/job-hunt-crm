import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../../shared/i18n'
import { addKeywords, buildFacts, linkedinStatus, postsPendingText, reasonText, relativeTime, runStatus } from './describe'
import type { FetchRun } from './types'

const NOW = new Date('2026-11-05T15:00:00Z')

const run = (extra: Partial<FetchRun> = {}): FetchRun => ({
  id: 1,
  source: 'getonboard',
  trigger: 'manual',
  started_at: '2026-11-05T12:00:00Z',
  finished_at: '2026-11-05T12:00:30Z',
  ok: true,
  fetched_count: 40,
  new_count: 12,
  filtered_count: 5,
  high_score_count: 3,
  error_code: '',
  error: '',
  retry_at: null,
  ...extra,
})

describe('opportunity descriptions', () => {
  beforeAll(() => i18n.changeLanguage('es'))

  it('translates reason codes with their parameters', () => {
    expect(reasonText({ code: 'keyword_in_title', params: { keywords: ['python', 'django'] } }, 'es')).toBe(
      'Título: python, django',
    )
    expect(reasonText({ code: 'cv_skills', params: { skills: ['Python', 'Django'], count: 4 } }, 'es')).toBe(
      'Tu CV: Python, Django (4 habilidades)',
    )
    expect(reasonText({ code: 'remote', params: {} }, 'es')).toBe('Remoto, como buscás')
    expect(reasonText({ code: 'seniority_match', params: { seniority: 'semi_senior' } }, 'es')).toBe('Seniority: Semi senior')
    expect(reasonText({ code: 'salary_meets_minimum', params: { minimum: 3000 } }, 'es')).toBe('Salario ≥ USD 3.000')
  })

  it('says when something happened relative to now', () => {
    expect(relativeTime('2026-11-05T12:00:00Z', NOW, 'es')).toBe('hace 3 horas')
    expect(relativeTime('2026-11-02T15:00:00Z', NOW, 'es')).toBe('hace 3 días')
    expect(relativeTime('2026-11-05T14:59:30Z', NOW, 'es')).toBe('hace instantes')
    expect(relativeTime('2026-11-05T12:00:00Z', NOW, 'en')).toBe('3 hours ago')
  })

  it('summarizes the last run', () => {
    expect(runStatus(run(), NOW, 'es')).toBe('Última búsqueda: hace 3 horas · 12 nuevas')
    expect(runStatus(run({ new_count: 1 }), NOW, 'es')).toBe('Última búsqueda: hace 3 horas · 1 nueva')
    expect(runStatus(run({ ok: false, error_code: 'source_error', error: 'python: HTTP 429' }), NOW, 'es')).toBe(
      'Última búsqueda: hace 3 horas · 12 nuevas · Get on Board falló en parte (python: HTTP 429)',
    )
    expect(runStatus(run({ ok: false, error_code: 'no_keywords', new_count: 0 }), NOW, 'es')).toBe(
      'Última búsqueda: hace 3 horas · Agregá al menos una palabra clave',
    )
    expect(runStatus(null, NOW, 'es')).toBe('Todavía no se buscó')
  })

  it('explains a run closed because its process died', () => {
    expect(runStatus(run({ ok: false, error_code: 'stale', new_count: 0 }), NOW, 'en')).toBe(
      'Last search: 3 hours ago · 0 new · Stopped before finishing; the next search starts over',
    )
  })

  it('explains a run the source rate limited', () => {
    expect(runStatus(run({ ok: false, error_code: 'rate_limited', error: 'python: HTTP 429', new_count: 0 }), NOW, 'en')).toBe(
      'Last search: 3 hours ago · 0 new · Get on Board asked to slow down (python: HTTP 429); the next search waits at least an hour',
    )
  })

  it('summarizes the LinkedIn run, and says nothing without one', () => {
    const linkedin = (extra: Partial<FetchRun> = {}) => run({ source: 'linkedin', ...extra })
    expect(linkedinStatus(null, NOW, 'es')).toBeNull()
    expect(linkedinStatus(undefined, NOW, 'es')).toBeNull()
    expect(linkedinStatus(linkedin(), NOW, 'es')).toBe('LinkedIn: hace 3 horas · 12 nuevas')
    expect(linkedinStatus(linkedin({ new_count: 1 }), NOW, 'en')).toBe('LinkedIn: 3 hours ago · 1 new')
    expect(linkedinStatus(linkedin({ finished_at: null, ok: false }), NOW, 'en')).toBe('LinkedIn: search in progress')
  })

  it.each([
    ['source_error', 'LinkedIn: 3 hours ago · could not be read'],
    ['rate_limited', 'LinkedIn: 3 hours ago · asked to slow down, it will retry later'],
    ['time_budget', 'LinkedIn: 3 hours ago · stopped for time, the rest comes next time'],
    ['unexpected', 'LinkedIn: 3 hours ago · unexpected error'],
  ] as const)('maps the %s failure to a short text', (code, expected) => {
    expect(linkedinStatus(run({ source: 'linkedin', ok: false, fetched_count: 0, error_code: code, error: 'x' }), NOW, 'en')).toBe(expected)
  })

  it('shows a run that fetched items but had an error as partial, not as a failure', () => {
    const partial = run({ source: 'linkedin', ok: false, error_code: 'source_error', fetched_count: 191, new_count: 133, error: 'ia: HTTP 401 SECRET' })
    expect(linkedinStatus(partial, NOW, 'en')).toBe('LinkedIn: 3 hours ago · partial, 133 new; some keywords were skipped')
    expect(linkedinStatus(partial, NOW, 'es')).toBe('LinkedIn: hace 3 horas · parcial, 133 nuevas; se omitieron algunas palabras clave')
    expect(linkedinStatus(run({ ...partial, new_count: 1 }), NOW, 'en')).toBe('LinkedIn: 3 hours ago · partial, 1 new; some keywords were skipped')
    expect(linkedinStatus(partial, NOW, 'en')).not.toMatch(/SECRET|HTTP/)
    expect(linkedinStatus({ ...partial, fetched_count: 0 }, NOW, 'en')).toBe('LinkedIn: 3 hours ago · could not be read')
  })

  it('never shows the raw backend error text of a LinkedIn failure', () => {
    const secret = 'python: HTTP 401 apify_api_SECRET'
    for (const code of ['source_error', 'rate_limited', 'time_budget', 'unexpected', 'stale'] as const) {
      expect(linkedinStatus(run({ ok: false, fetched_count: 0, error_code: code, error: secret }), NOW, 'en')).not.toMatch(/SECRET|HTTP/)
    }
  })

  it('summarizes the LinkedIn Posts run with its own label, and says nothing without one', () => {
    const posts = (extra: Partial<FetchRun> = {}) => run({ source: 'linkedin_post', ...extra })
    expect(linkedinStatus(null, NOW, 'en', 'posts')).toBeNull()
    expect(linkedinStatus(posts(), NOW, 'es', 'posts')).toBe('LinkedIn Posts: hace 3 horas · 12 nuevas')
    expect(linkedinStatus(posts({ new_count: 1 }), NOW, 'en', 'posts')).toBe('LinkedIn Posts: 3 hours ago · 1 new')
    expect(linkedinStatus(posts({ finished_at: null, ok: false }), NOW, 'en', 'posts')).toBe('LinkedIn Posts: search in progress')
    const partial = posts({ ok: false, error_code: 'source_error', fetched_count: 9, new_count: 4, error: 'SECRET' })
    expect(linkedinStatus(partial, NOW, 'en', 'posts')).toBe('LinkedIn Posts: 3 hours ago · partial, 4 new; some searches were skipped')
    const failed = posts({ ok: false, error_code: 'rate_limited', fetched_count: 0, error: 'apify_api_SECRET' })
    expect(linkedinStatus(failed, NOW, 'en', 'posts')).toBe('LinkedIn Posts: 3 hours ago · asked to slow down, it will retry later')
    expect(linkedinStatus(failed, NOW, 'en', 'posts')).not.toMatch(/SECRET/)
  })

  it('adds typed keywords once, split by commas', () => {
    expect(addKeywords(['python'], ' React, python ,, IA ')).toEqual(['python', 'React', 'IA'])
    expect(addKeywords(['Python'], 'python')).toEqual(['Python'])
  })
})

describe('postsPendingText', () => {
  it('says how many stored posts wait for their analysis, with plurals, and nothing for none', () => {
    expect(postsPendingText(0, 'en')).toBeNull()
    expect(postsPendingText(undefined, 'en')).toBeNull()
    expect(postsPendingText(1, 'en')).toBe('1 post waiting for analysis')
    expect(postsPendingText(7, 'en')).toBe('7 posts waiting for analysis')
    expect(postsPendingText(1, 'es')).toBe('1 post esperando análisis')
    expect(postsPendingText(7, 'es')).toBe('7 posts esperando análisis')
  })
})

describe('buildFacts', () => {
  const base = {
    work_mode: 'remote',
    location: '',
    seniority: 'senior',
    published_at: '2026-11-05T12:00:00Z',
    applications_count: 12,
  } as const

  it('lists work mode, place, seniority, publication and applicants', () => {
    expect(buildFacts({ ...base, location: 'Argentina' }, NOW, 'es')).toEqual([
      'Remoto',
      'Argentina',
      'Senior',
      'Publicado hace 3 horas',
      '12 postulantes',
    ])
  })

  it('says a remote posting without places is open anywhere, and skips what is missing', () => {
    expect(buildFacts({ ...base, seniority: '', published_at: null, applications_count: null }, NOW, 'en')).toEqual([
      'Remote',
      'From anywhere',
    ])
    expect(buildFacts({ ...base, work_mode: '', seniority: '', published_at: null, applications_count: null }, NOW, 'en')).toEqual([])
  })
})
