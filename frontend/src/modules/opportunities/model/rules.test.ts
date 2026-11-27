import { describe, expect, it } from 'vitest'
import { addEntries, dismissReasonLabel, entryLimits, parseTunable, ruleDismissDetail, ruleLabel, RULE_CODES, RULE_LIMITS, TUNABLE_NAMES, TUNABLE_RANGES } from './rules'

const COMPANY = entryLimits('company')
const PHRASE = entryLimits('phrase')

describe('addEntries', () => {
  it('adds trimmed entries, one per line, ignoring blanks', () => {
    expect(addEntries(['a b'], '  English B2 \n\n  Inglés fluido  ', PHRASE)).toEqual({ list: ['a b', 'English B2', 'Inglés fluido'], error: null })
  })

  it('does not split on commas: a phrase may contain them', () => {
    expect(addEntries([], 'fluent English, written and spoken', PHRASE).list).toEqual(['fluent English, written and spoken'])
  })

  it('removes duplicates ignoring case', () => {
    expect(addEntries(['English B2'], 'english b2\nEnglish C1\nENGLISH C1', PHRASE).list).toEqual(['English B2', 'English C1'])
  })

  it('skips companies outside 2..80 characters and reports why', () => {
    expect(addEntries([], 'x', COMPANY)).toEqual({ list: [], error: 'length' })
    expect(addEntries([], 'ok\n' + 'y'.repeat(81), COMPANY)).toEqual({ list: ['ok'], error: 'length' })
    expect(addEntries([], 'y'.repeat(80), COMPANY).error).toBeNull()
    expect(addEntries([], 'yy', COMPANY).error).toBeNull()
  })

  it('phrases need 3 characters, like the API', () => {
    expect(addEntries([], 'ab', PHRASE)).toEqual({ list: [], error: 'length' })
    expect(addEntries([], 'abc', PHRASE).list).toEqual(['abc'])
  })

  it('stops at 50 entries', () => {
    const full = Array.from({ length: RULE_LIMITS.maxEntries }, (_, i) => `entry ${i}`)
    expect(addEntries(full, 'one more', COMPANY)).toEqual({ list: full, error: 'tooMany' })
    expect(addEntries(full.slice(1), 'one more\nanother', COMPANY).list).toHaveLength(50)
  })
})

describe('dismissReasonLabel', () => {
  it('translates the rule codes and the automatic reasons', () => {
    expect(dismissReasonLabel('english_required', 'en')).toBe('Requires more English than you accept')
    expect(dismissReasonLabel('blocked_phrase', 'en')).toBe('Contains a blocked phrase')
    expect(dismissReasonLabel('blocked_company', 'en')).toBe('Blocked company')
    expect(dismissReasonLabel('no_hiring_signal', 'en')).toBe('No sign that it is hiring')
    expect(dismissReasonLabel('not_hiring', 'en')).toBe('Not a hiring post')
    expect(dismissReasonLabel('filtered_after_analysis', 'en')).toBe('Filtered out after reading it')
    expect(dismissReasonLabel('blocked_company', 'es')).toBe('Empresa bloqueada')
  })

  it('keeps free-text reasons as typed', () => {
    expect(dismissReasonLabel('Too far away', 'en')).toBe('Too far away')
    expect(dismissReasonLabel('constructor', 'en')).toBe('constructor')
  })
})

describe('ruleLabel', () => {
  it('labels the three rule codes', () => {
    expect(ruleLabel('english_required', 'en')).toBe('English level')
    expect(ruleLabel('blocked_phrase', 'en')).toBe('Blocked phrase')
    expect(ruleLabel('blocked_company', 'en')).toBe('Blocked company')
  })
})

describe('parseTunable', () => {
  it('empty means "use the default" (null)', () => {
    expect(parseTunable('', 1, 31)).toEqual({ value: null, valid: true })
    expect(parseTunable('  ', 1, 31)).toEqual({ value: null, valid: true })
  })

  it('accepts whole numbers inside the range', () => {
    expect(parseTunable('7', 1, 31)).toEqual({ value: 7, valid: true })
    expect(parseTunable('31', 1, 31).valid).toBe(true)
  })

  it('rejects out-of-range and non-integer input', () => {
    for (const raw of ['0', '32', '1.5', 'abc', '-3', '1e1']) expect(parseTunable(raw, 1, 31).valid).toBe(false)
  })

  it('mirrors the backend ranges', () => {
    expect(TUNABLE_NAMES).toEqual(['max_age_days', 'jobs_limit_per_keyword', 'max_keywords_per_run', 'posts_per_query', 'posts_max_queries'])
    expect(TUNABLE_RANGES).toEqual({
      max_age_days: { min: 1, max: 31 },
      jobs_limit_per_keyword: { min: 1, max: 100 },
      max_keywords_per_run: { min: 1, max: 8 },
      posts_per_query: { min: 1, max: 30 },
      posts_max_queries: { min: 1, max: 6 },
    })
  })
})

describe('entryLimits', () => {
  const server = { blocked_max_entries: 20, blocked_min_phrase_chars: 5, blocked_min_company_chars: 4, blocked_max_chars: 30, post_queries_max: 10, post_query_max_chars: 500 }

  it('falls back to the static limits that mirror the serializers', () => {
    expect(entryLimits('phrase')).toEqual({ maxEntries: 50, minLength: 3, maxLength: 80 })
    expect(entryLimits('company', undefined)).toEqual({ maxEntries: 50, minLength: 2, maxLength: 80 })
    expect(RULE_LIMITS.maxEntries).toBe(50)
  })

  it('uses what the server sends', () => {
    expect(entryLimits('phrase', server)).toEqual({ maxEntries: 20, minLength: 5, maxLength: 30 })
    expect(entryLimits('company', server)).toEqual({ maxEntries: 20, minLength: 4, maxLength: 30 })
  })
})

describe('RULE_CODES', () => {
  it('is the one list of exclusion rules, in the order the backend applies them', () => {
    expect(RULE_CODES).toEqual(['english_required', 'blocked_phrase', 'blocked_company'])
  })
})

describe('ruleDismissDetail', () => {
  const row = (extra: Record<string, string>) => ({ dismiss_reason: 'english_required', rule_evidence: 'Inglés B2+', english_level: 'B2', ...extra }) as never

  it('names the rule with the level and keeps the evidence as it is', () => {
    expect(ruleDismissDetail(row({}), 'en')).toEqual({ rule: 'English required (B2)', evidence: 'Inglés B2+' })
    expect(ruleDismissDetail(row({}), 'es')).toEqual({ rule: 'Inglés requerido (B2)', evidence: 'Inglés B2+' })
    expect(ruleDismissDetail(row({ english_level: 'unspecified' }), 'en')?.rule).toBe('English required (level not stated)')
    expect(ruleDismissDetail(row({ english_level: '' }), 'en')?.rule).toBe('English required')
  })

  it('covers the other rules', () => {
    expect(ruleDismissDetail(row({ dismiss_reason: 'blocked_phrase', rule_evidence: 'bootcamp' }), 'en')).toEqual({ rule: 'Blocked phrase', evidence: 'bootcamp' })
    expect(ruleDismissDetail(row({ dismiss_reason: 'blocked_company', rule_evidence: 'Northwind Labs' }), 'es')).toEqual({ rule: 'Empresa bloqueada', evidence: 'Northwind Labs' })
  })

  it('is null without evidence or for a reason that is not a rule', () => {
    expect(ruleDismissDetail(row({ rule_evidence: '' }), 'en')).toBeNull()
    expect(ruleDismissDetail(row({ rule_evidence: '   ' }), 'en')).toBeNull()
    expect(ruleDismissDetail(row({ dismiss_reason: 'not_hiring' }), 'en')).toBeNull()
    expect(ruleDismissDetail(row({ dismiss_reason: 'Too far away' }), 'en')).toBeNull()
    expect(ruleDismissDetail({ dismiss_reason: 'english_required' } as never, 'en')).toBeNull()
  })
})
