import { describe, expect, it } from 'vitest'
import {
  DISMISS_CATEGORIES,
  DISMISS_FILTERS,
  dismissCategoryLabel,
  dismissFilterLabel,
  failedFilterText,
  failedFiltersText,
  parseDateParam,
  sourceStacks,
  weeklySeries,
  type DismissFilter,
} from './dismissals'

describe('failed preference filters', () => {
  it('lists the filters in the backend priority order, each one a dismiss category too', () => {
    expect(DISMISS_FILTERS).toEqual(['location', 'work_mode', 'seniority', 'salary'])
    for (const name of DISMISS_FILTERS) expect(DISMISS_CATEGORIES).toContain(name)
  })

  it('names each filter in lowercase, for the middle of a sentence', () => {
    expect(dismissFilterLabel('work_mode', 'es')).toBe('modalidad')
    expect(dismissFilterLabel('location', 'es')).toBe('ubicación')
    expect(dismissFilterLabel('salary', 'en')).toBe('salary')
    expect(dismissFilterLabel('mystery', 'en')).toBe('mystery')
  })

  it('says what the posting had, translated', () => {
    expect(failedFilterText({ filter: 'work_mode', expected: ['remote'], found: 'onsite' }, 'es')).toBe('modalidad (presencial)')
    expect(failedFilterText({ filter: 'seniority', expected: ['senior'], found: 'semi_senior' }, 'es')).toBe('seniority (semi senior)')
    expect(failedFilterText({ filter: 'location', expected: ['argentina'], found: 'brazil, chile' }, 'es')).toBe('ubicación (Brasil, Chile)')
    expect(failedFilterText({ filter: 'salary', expected: [3000], found: 2500 }, 'en')).toBe('salary (2,500 USD/month)')
    expect(failedFilterText({ filter: 'location', expected: ['argentina'], found: '' }, 'es')).toBe('ubicación')
  })

  it('joins every failure into one sentence, or nothing when there is none', () => {
    const filters: DismissFilter[] = [
      { filter: 'work_mode', expected: ['remote'], found: 'onsite' },
      { filter: 'seniority', expected: ['senior'], found: 'junior' },
    ]
    expect(failedFiltersText(filters, 'es')).toBe('No cumple: modalidad (presencial), seniority (junior)')
    expect(failedFiltersText([], 'es')).toBeNull()
    expect(failedFiltersText(undefined, 'es')).toBeNull()
  })

  it('marks a failure under a past preference as such', () => {
    const historical: DismissFilter = { filter: 'work_mode', expected: ['remote'], found: 'hybrid', historical: true }
    expect(failedFilterText(historical, 'es')).toBe('modalidad (híbrido) (preferencia anterior)')
    expect(failedFilterText(historical, 'en')).toBe('work mode (hybrid) (past preference)')
    expect(failedFiltersText([historical, { filter: 'seniority', expected: ['senior'], found: 'junior' }], 'es')).toBe(
      'No cumple: modalidad (híbrido) (preferencia anterior), seniority (junior)',
    )
  })
})

describe('dismiss categories', () => {
  it('lists the closed taxonomy in the backend order', () => {
    expect(DISMISS_CATEGORIES).toEqual(['english', 'location', 'seniority', 'stack', 'work_mode', 'salary', 'low_match', 'not_hiring', 'removed', 'other'])
  })

  it('translates every category, and falls back to the raw value for an unknown one', () => {
    expect(dismissCategoryLabel('english', 'es')).toBe('Inglés')
    expect(dismissCategoryLabel('low_match', 'en')).toBe('Low match')
    expect(dismissCategoryLabel('mystery', 'en')).toBe('mystery')
    for (const category of DISMISS_CATEGORIES) expect(dismissCategoryLabel(category, 'es')).not.toBe(category)
  })
})

describe('weeklySeries', () => {
  const weekly = [
    { week_start: '2026-11-02', total: 6, by_category: { english: 3, location: 1, salary: 1, stack: 1 } },
    { week_start: '2026-11-09', total: 0, by_category: {} },
  ]

  it('keeps the top categories as series and folds the rest into one', () => {
    const series = weeklySeries(weekly, ['english', 'location', 'salary', 'stack'], 2)
    expect(series.keys).toEqual(['english', 'location', 'rest'])
    expect(series.weeks[0]).toEqual({ week_start: '2026-11-02', total: 6, values: { english: 3, location: 1, rest: 2 } })
    expect(series.weeks[1].values).toEqual({ english: 0, location: 0, rest: 0 })
  })

  it('has no "rest" series when nothing is left over', () => {
    expect(weeklySeries(weekly, ['english', 'location'], 3).keys).toEqual(['english', 'location'])
  })
})

describe('sourceStacks', () => {
  it('orders the categories like the ranking and the sources canonically', () => {
    const rows = sourceStacks(
      [
        { category: 'english', source: 'linkedin', count: 2 },
        { category: 'english', source: 'getonboard', count: 1 },
        { category: 'location', source: 'linkedin_post', count: 4 },
      ],
      ['location', 'english'],
    )
    expect(rows).toEqual([
      { category: 'location', total: 4, segments: [{ source: 'linkedin_post', count: 4 }] },
      { category: 'english', total: 3, segments: [{ source: 'getonboard', count: 1 }, { source: 'linkedin', count: 2 }] },
    ])
  })
})

describe('parseDateParam', () => {
  it('accepts a real YYYY-MM-DD date only', () => {
    expect(parseDateParam('2026-11-01')).toBe('2026-11-01')
    expect(parseDateParam('2026-13-01')).toBe('')
    expect(parseDateParam('ayer')).toBe('')
    expect(parseDateParam('')).toBe('')
  })
})
