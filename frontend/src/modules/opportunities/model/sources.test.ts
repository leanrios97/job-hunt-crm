import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../../../shared/i18n'
import {
  outcomeText,
  parseKindParam,
  parseSourceParam,
  parseStoredRunSources,
  runRequestSources,
  serializeSourceParam,
  sourceLabel,
} from './sources'
import { KINDS, type SourceOutcome } from './types'

beforeAll(() => i18n.changeLanguage('en'))

describe('source labels', () => {
  it('names every stored source key', () => {
    expect(sourceLabel('getonboard', 'en')).toBe('Get on Board')
    expect(sourceLabel('linkedin', 'en')).toBe('LinkedIn Jobs')
    expect(sourceLabel('linkedin_post', 'en')).toBe('LinkedIn Posts')
  })
})

describe('source filter in the URL', () => {
  it('parses a comma-separated list in canonical order, dropping unknown and repeated keys', () => {
    expect(parseSourceParam('linkedin_post,getonboard')).toEqual(['getonboard', 'linkedin_post'])
    expect(parseSourceParam('linkedin,linkedin,bogus')).toEqual(['linkedin'])
  })

  it('falls back to no filter when nothing valid is left, or when every source is listed', () => {
    expect(parseSourceParam(null)).toEqual([])
    expect(parseSourceParam('')).toEqual([])
    expect(parseSourceParam('bogus,<script>')).toEqual([])
    expect(parseSourceParam('getonboard,linkedin,linkedin_post')).toEqual([])
  })

  it('serializes none or all as no param, a subset as a canonical list', () => {
    expect(serializeSourceParam([])).toBe('')
    expect(serializeSourceParam(['getonboard', 'linkedin', 'linkedin_post'])).toBe('')
    expect(serializeSourceParam(['linkedin_post', 'getonboard'])).toBe('getonboard,linkedin_post')
  })

  it('validates the kind, with no filter as the fallback', () => {
    expect(parseKindParam('job')).toBe('job')
    expect(parseKindParam('post')).toBe('post')
    expect(parseKindParam('all')).toBe('')
    expect(parseKindParam(null)).toBe('')
  })

  it('accepts exactly the kinds of the KINDS constant', () => {
    expect(KINDS).toEqual(['job', 'post'])
    for (const kind of KINDS) expect(parseKindParam(kind)).toBe(kind)
    expect(parseKindParam('JOB')).toBe('')
    expect(parseKindParam('')).toBe('')
  })
})

describe('run selection', () => {
  it('reads a stored selection, falling back to all three sources', () => {
    expect(parseStoredRunSources(['linkedin'])).toEqual(['linkedin'])
    expect(parseStoredRunSources(['linkedin_post', 'getonboard'])).toEqual(['getonboard', 'linkedin_post'])
    for (const bad of [null, undefined, [], 'linkedin', ['bogus'], [1], { a: 1 }]) {
      expect(parseStoredRunSources(bad)).toEqual(['getonboard', 'linkedin', 'linkedin_post'])
    }
  })

  it('sends sources only when not all three are selected', () => {
    expect(runRequestSources(['getonboard', 'linkedin', 'linkedin_post'])).toBeUndefined()
    expect(runRequestSources(['linkedin'])).toEqual(['linkedin'])
  })
})

describe('outcomeText', () => {
  const outcome = (extra: Partial<SourceOutcome>): SourceOutcome => ({
    source: 'linkedin',
    status: 'ran',
    reason: null,
    fetched_count: 0,
    new_count: 0,
    ...extra,
  })

  it('reports what ran, partial and failed runs found', () => {
    expect(outcomeText(outcome({ fetched_count: 30, new_count: 5 }), 'en')).toBe('LinkedIn Jobs: 30 found, 5 new')
    expect(outcomeText(outcome({ status: 'ran', fetched_count: 1, new_count: 1 }), 'en')).toBe('LinkedIn Jobs: 1 found, 1 new')
    expect(outcomeText(outcome({ source: 'linkedin_post', status: 'partial', reason: 'time', fetched_count: 8, new_count: 2 }), 'en')).toBe(
      'LinkedIn Posts: partial, 8 found, 2 new',
    )
    expect(outcomeText(outcome({ status: 'failed', reason: 'error' }), 'en')).toBe('LinkedIn Jobs: failed')
  })

  it('explains each reason a source was skipped', () => {
    const text = (extra: Partial<SourceOutcome>) => outcomeText(outcome({ status: 'skipped', ...extra }), 'en')
    expect(text({ reason: 'no_token' })).toBe('LinkedIn Jobs: not configured')
    expect(text({ reason: 'cooldown', retry_after_seconds: 1500 })).toBe('LinkedIn Jobs: try again in 25 min')
    expect(text({ reason: 'cooldown', retry_after_seconds: 20 })).toBe('LinkedIn Jobs: try again in 1 min')
    expect(text({ reason: 'cooldown' })).toBe('LinkedIn Jobs: try again later')
    expect(text({ reason: 'budget' })).toBe('LinkedIn Jobs: monthly budget reached')
    expect(text({ reason: 'time' })).toBe('LinkedIn Jobs: not enough time left in this search; run it on its own')
    expect(text({ reason: 'in_progress' })).toBe('LinkedIn Jobs: a search is already running')
    expect(text({ reason: 'error' })).toBe('LinkedIn Jobs: could not be searched')
    expect(text({ source: 'linkedin_post', reason: 'no_ai' })).toBe(
      'LinkedIn Posts: AI analysis unavailable today; not searching to avoid paying for posts that cannot be read',
    )
    expect(text({ source: 'linkedin_post', reason: 'no_queries' })).toBe(
      'LinkedIn Posts: No valid search phrases: check your post search phrases in the preferences',
    )
    expect(text({ reason: null })).toBe('LinkedIn Jobs: nothing to search or not due yet')
  })

  it('never shows raw backend text for an unknown status or reason', () => {
    const odd = { ...outcome({}), status: 'exploded <b>', reason: 'apify_api_SECRET' } as unknown as SourceOutcome
    expect(outcomeText(odd, 'en')).not.toMatch(/SECRET|exploded/)
    const skipped = { ...outcome({ status: 'skipped' }), reason: 'apify_api_SECRET' } as unknown as SourceOutcome
    expect(outcomeText(skipped, 'en')).not.toMatch(/SECRET/)
  })
})
