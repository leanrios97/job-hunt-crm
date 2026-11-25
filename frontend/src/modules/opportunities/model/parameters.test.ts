import { describe, expect, it } from 'vitest'
import { makePreferences } from '../../../test/opportunityFixtures'
import { buildInput, formFromPreferences, mergeSaved, rulesOf, signature } from './parameters'
import { TUNABLE_RANGES } from './rules'

describe('formFromPreferences / buildInput', () => {
  it('round-trips the saved preferences without the read-only options', () => {
    const prefs = makePreferences({ blocked_phrases: ['English B2'], min_salary_usd: 2500, max_age_days: 14 })
    const { input, valid } = buildInput(formFromPreferences(prefs), TUNABLE_RANGES)
    expect(valid).toBe(true)
    const { geography_options: _g, english_level_options: _e, ...expected } = prefs
    expect(input).toEqual(expected)
  })

  it('maps an empty override to null and a typed one to a number', () => {
    const form = formFromPreferences(makePreferences({ max_age_days: 10 }))
    expect(buildInput({ ...form, tunables: { ...form.tunables, max_age_days: '' } }, TUNABLE_RANGES).input.max_age_days).toBeNull()
    expect(buildInput({ ...form, tunables: { ...form.tunables, max_age_days: '12' } }, TUNABLE_RANGES).input.max_age_days).toBe(12)
  })

  it('is invalid for a tunable out of range, a bad salary or bad post queries', () => {
    const form = formFromPreferences(makePreferences())
    expect(buildInput({ ...form, tunables: { ...form.tunables, max_age_days: '99' } }, TUNABLE_RANGES).valid).toBe(false)
    expect(buildInput({ ...form, salary: '12.5' }, TUNABLE_RANGES).valid).toBe(false)
    expect(buildInput({ ...form, postText: Array.from({ length: 11 }, (_, i) => `p${i}`).join('\n') }, TUNABLE_RANGES).valid).toBe(false)
  })

  it('tolerates a response from before the rules existed', () => {
    const legacy = { ...makePreferences(), max_english_level: undefined, blocked_phrases: undefined } as never
    const form = formFromPreferences(legacy)
    expect(form.max_english_level).toBe('any')
    expect(form.blocked_phrases).toEqual([])
  })
})

describe('signature', () => {
  it('ignores formatting-only differences in the post queries text', () => {
    const form = formFromPreferences(makePreferences({ post_queries: ['a', 'b'] }))
    expect(signature({ ...form, postText: ' a \n\nb ' })).toBe(signature(form))
    expect(signature({ ...form, postText: 'a' })).not.toBe(signature(form))
  })
})

describe('rulesOf', () => {
  it('is exactly the four rule fields', () => {
    const form = formFromPreferences(makePreferences({ blocked_companies: ['Acme'] }))
    expect(rulesOf(form)).toEqual({ max_english_level: 'A2', english_unspecified: 'allow', blocked_phrases: [], blocked_companies: ['Acme'] })
  })
})

describe('mergeSaved', () => {
  const submitted = formFromPreferences(makePreferences({ max_english_level: 'B1', keywords: ['python'] }))
  const saved = formFromPreferences(makePreferences({ max_english_level: 'B1', keywords: ['python'], enabled: false }))

  it('takes the server reply for every field the user did not touch since submitting', () => {
    expect(mergeSaved(submitted, submitted, saved)).toEqual(saved)
  })

  it('keeps what the user edited while the request was in flight', () => {
    const edited = { ...submitted, max_english_level: 'C1' as const, keywords: ['python', 'react'] }
    const merged = mergeSaved(edited, submitted, saved)
    expect(merged.max_english_level).toBe('C1')
    expect(merged.keywords).toEqual(['python', 'react'])
    expect(merged.enabled).toBe(false)
    expect(signature(merged)).not.toBe(signature(saved))
  })

  it('compares the tunables one by one', () => {
    const edited = { ...submitted, tunables: { ...submitted.tunables, max_age_days: '9' } }
    const merged = mergeSaved(edited, submitted, saved)
    expect(merged.tunables.max_age_days).toBe('9')
    expect(merged.tunables.jobs_limit_per_keyword).toBe(saved.tunables.jobs_limit_per_keyword)
  })
})
